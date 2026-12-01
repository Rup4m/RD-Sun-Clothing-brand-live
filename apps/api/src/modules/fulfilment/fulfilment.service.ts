import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser, hasPermission } from '../../common/decorators';
import { BadRequest, Conflict, Forbidden, NotFound } from '../../common/utils/errors';
import { nextNumber } from '../../common/utils/misc';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrdersService, actorOf } from '../orders/orders.service';

@Injectable()
export class FulfilmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Creates a pick list (with bin locations) and moves the order to PICKING. */
  async createPickList(orderId: string, assigneeId: string | null, actor: AuthUser) {
    const pick = await this.prisma.tx(async (tx) => {
      const o = await tx.order.findUnique({ where: { id: orderId }, include: { items: true, reservations: { where: { status: 'ACTIVE' } } } });
      if (!o) throw NotFound('Order');
      if (!['CONFIRMED', 'PROCESSING'].includes(o.status)) throw Conflict('Only confirmed / processing orders can be sent for picking', 'INVALID_STATE');
      if (!o.reservations.length) throw Conflict('Order has no active stock reservation', 'NO_RESERVATION');
      const warehouseId = o.warehouseId ?? o.reservations[0].warehouseId;
      const locs = await tx.stockLocation.findMany({ where: { warehouseId, variantId: { in: o.items.map((i) => i.variantId) } }, include: { bin: true }, orderBy: { isPrimary: 'desc' } });
      const pickNo = await nextNumber(tx, 'PCK', { pad: 6 });
      const pl = await tx.pickList.create({
        data: {
          pickNo,
          orderId,
          warehouseId,
          assignedToId: assigneeId,
          items: {
            create: o.items
              .map((i) => ({ orderItemId: i.id, variantId: i.variantId, sku: i.sku, quantity: i.quantity, binLabel: locs.find((l) => l.variantId === i.variantId)?.bin.label ?? null }))
              .sort((a, b) => (a.binLabel ?? 'ZZZ').localeCompare(b.binLabel ?? 'ZZZ')),
          },
        },
      });
      await this.orders.transition(orderId, 'PICKING', actorOf(actor), `Pick list ${pickNo} created`, { tx, workflow: true });
      return pl;
    });
    if (assigneeId) await this.notifications.notifyUser(assigneeId, { type: 'pick.assigned', title: `New picking task ${pick.pickNo}`, link: `/admin/warehouse/picking/${pick.id}` });
    return pick;
  }

  async bulkCreatePickLists(orderIds: string[], assigneeId: string | null, actor: AuthUser) {
    const results: Array<{ orderId: string; ok: boolean; pickNo?: string; message?: string }> = [];
    for (const id of orderIds) {
      try {
        const p = await this.createPickList(id, assigneeId, actor);
        results.push({ orderId: id, ok: true, pickNo: p.pickNo });
      } catch (e) {
        results.push({ orderId: id, ok: false, message: (e as Error).message });
      }
    }
    return { succeeded: results.filter((r) => r.ok).length, results };
  }

  async listPickLists(user: AuthUser, q: { status?: string; mine?: boolean }) {
    const canManage = hasPermission(user, 'fulfilment.manage');
    const statuses = q.status ? (q.status.split(',') as never[]) : (['OPEN', 'IN_PROGRESS'] as never[]);
    return this.prisma.pickList.findMany({
      where: {
        status: { in: statuses },
        ...(q.mine || !canManage ? { OR: [{ assignedToId: user.id }, { assignedToId: null }] } : {}),
      },
      orderBy: { createdAt: 'asc' },
      take: 200,
      include: { order: { select: { id: true, orderNumber: true, shippingName: true, status: true } }, warehouse: { select: { code: true } }, items: { select: { quantity: true, pickedQty: true } } },
    });
  }

  async getPickList(id: string) {
    const p = await this.prisma.pickList.findUnique({
      where: { id },
      include: {
        order: { select: { id: true, orderNumber: true, status: true, shippingName: true, customerNote: true } },
        warehouse: { select: { code: true, name: true } },
        items: { orderBy: { binLabel: 'asc' }, include: { variant: { select: { size: true, color: true, product: { select: { name: true, images: { take: 1, orderBy: { sortOrder: 'asc' } } } }, barcodes: { where: { isPrimary: true }, select: { code: true } } } } } },
      },
    });
    if (!p) throw NotFound('Pick list');
    return p;
  }

  private canWorkOn(p: { assignedToId: string | null }, user: AuthUser) {
    if (p.assignedToId && p.assignedToId !== user.id && !hasPermission(user, 'fulfilment.manage')) throw Forbidden('This pick list is assigned to another staff member');
  }

  /** Scan → verify the barcode belongs to an unpicked line → increment pickedQty atomically. */
  async scanPick(pickListId: string, code: string, quantity: number, user: AuthUser) {
    const p = await this.prisma.pickList.findUnique({ where: { id: pickListId }, include: { items: true } });
    if (!p) throw NotFound('Pick list');
    if (!['OPEN', 'IN_PROGRESS'].includes(p.status)) throw Conflict('This pick list is closed', 'INVALID_STATE');
    this.canWorkOn(p, user);

    const bc = await this.prisma.barcode.findUnique({ where: { code: code.trim() } });
    const variant = bc ? { id: bc.variantId } : await this.prisma.productVariant.findFirst({ where: { OR: [{ sku: code.trim().toUpperCase() }, { qrToken: code.trim().split('/').pop() }] }, select: { id: true } });
    if (!variant) return { ok: false, code: 'UNKNOWN_CODE', message: `Unknown barcode ${code}` };
    const line = p.items.find((i) => i.variantId === variant.id && i.pickedQty < i.quantity);
    if (!line) {
      const done = p.items.find((i) => i.variantId === variant.id);
      return done
        ? { ok: false, code: 'ALREADY_PICKED', message: `All ${done.quantity} unit(s) of ${done.sku} already picked` }
        : { ok: false, code: 'WRONG_ITEM', message: 'This item is not on the pick list — check size and colour' };
    }
    const qty = Math.min(quantity, line.quantity - line.pickedQty);
    const updated = await this.prisma.$executeRaw`UPDATE "pick_list_items" SET "pickedQty" = "pickedQty" + ${qty} WHERE "id" = ${line.id} AND "pickedQty" + ${qty} <= "quantity"`;
    if (!updated) return { ok: false, code: 'CONFLICT', message: 'Already updated by someone else — refresh' };
    if (p.status === 'OPEN') await this.prisma.pickList.update({ where: { id: p.id }, data: { status: 'IN_PROGRESS', startedAt: new Date(), assignedToId: p.assignedToId ?? user.id } });
    const fresh = await this.prisma.pickList.findUniqueOrThrow({ where: { id: p.id }, include: { items: true } });
    const complete = fresh.items.every((i) => i.pickedQty === i.quantity);
    return { ok: true, sku: line.sku, picked: line.pickedQty + qty, of: line.quantity, complete };
  }

  async setPickedQty(pickListId: string, itemId: string, pickedQty: number, user: AuthUser) {
    const p = await this.prisma.pickList.findUnique({ where: { id: pickListId }, include: { items: true } });
    if (!p || !['OPEN', 'IN_PROGRESS'].includes(p.status)) throw Conflict('This pick list is closed', 'INVALID_STATE');
    this.canWorkOn(p, user);
    const it = p.items.find((i) => i.id === itemId);
    if (!it) throw NotFound('Line');
    if (pickedQty < 0 || pickedQty > it.quantity) throw BadRequest(`Picked quantity must be between 0 and ${it.quantity}`);
    await this.prisma.pickListItem.update({ where: { id: itemId }, data: { pickedQty } });
    if (p.status === 'OPEN') await this.prisma.pickList.update({ where: { id: p.id }, data: { status: 'IN_PROGRESS', startedAt: new Date(), assignedToId: p.assignedToId ?? user.id } });
    return { ok: true };
  }

  /** Verifies picked = required and moves the order to PACKING. Idempotent via conditional status claim. */
  async completePick(pickListId: string, user: AuthUser) {
    return this.prisma.tx(async (tx) => {
      const p = await tx.pickList.findUnique({ where: { id: pickListId }, include: { items: true } });
      if (!p) throw NotFound('Pick list');
      this.canWorkOn(p, user);
      const short = p.items.filter((i) => i.pickedQty !== i.quantity);
      if (short.length) throw Conflict(`Not all items picked: ${short.map((s) => `${s.sku} ${s.pickedQty}/${s.quantity}`).join(', ')}`, 'PICK_INCOMPLETE');
      const claimed = await tx.pickList.updateMany({ where: { id: p.id, status: { in: ['OPEN', 'IN_PROGRESS'] } }, data: { status: 'COMPLETED', completedAt: new Date() } });
      if (!claimed.count) throw Conflict('Pick list already completed', 'ALREADY_DONE');
      await this.orders.transition(p.orderId, 'PACKING', actorOf(user), `Picked (${p.pickNo})`, { tx, workflow: true });
      return { ok: true, orderId: p.orderId };
    });
  }

  async reassign(pickListId: string, userId: string | null, actor: AuthUser) {
    await this.prisma.pickList.update({ where: { id: pickListId }, data: { assignedToId: userId } });
    if (userId) await this.notifications.notifyUser(userId, { type: 'pick.assigned', title: 'Picking task assigned to you', link: `/admin/warehouse/picking/${pickListId}` });
    await this.audit.log({ actorId: actor.id, action: 'picklist.assign', entityType: 'PickList', entityId: pickListId });
    return { ok: true };
  }

  // ───── packing ─────

  packingQueue() {
    return this.prisma.order.findMany({
      where: { status: 'PACKING' },
      orderBy: { updatedAt: 'asc' },
      take: 200,
      select: { id: true, orderNumber: true, shippingName: true, shippingDistrict: true, paymentMethod: true, grandTotal: true, updatedAt: true, items: { select: { quantity: true } } },
    });
  }

  async packingView(orderId: string) {
    const o = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        items: { include: { variant: { select: { barcodes: { where: { isPrimary: true }, select: { code: true } }, weightGrams: true, product: { select: { images: { take: 1, orderBy: { sortOrder: 'asc' } } } } } } } },
        pickLists: { where: { status: 'COMPLETED' }, include: { items: true }, orderBy: { completedAt: 'desc' }, take: 1 },
        packing: true,
        shipments: { where: { status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, include: { provider: true } },
      },
    });
    if (!o) throw NotFound('Order');
    const weight = o.items.reduce((a, i) => a + i.quantity * (i.variant.weightGrams ?? 300), 0);
    return { ...o, estimatedWeightGrams: weight + 100 };
  }

  /**
   * Confirms packing. `scanned` = barcodes scanned at the packing bench (one per unit) — when provided they
   * must exactly match the order. The conditional status claim prevents an order being packed twice.
   */
  async confirmPacking(orderId: string, input: { scanned?: string[]; weightGrams?: number; lengthCm?: number; widthCm?: number; heightCm?: number; packageCount?: number; note?: string }, user: AuthUser) {
    return this.prisma.tx(async (tx) => {
      const o = await tx.order.findUnique({ where: { id: orderId }, include: { items: true } });
      if (!o) throw NotFound('Order');
      if (o.status !== 'PACKING') throw Conflict(o.status === 'READY_FOR_PICKUP' ? 'Order is already packed' : 'Order is not in packing', 'INVALID_STATE');
      let verified = false;
      if (input.scanned?.length) {
        const codes = await tx.barcode.findMany({ where: { code: { in: input.scanned } } });
        const skus = await tx.productVariant.findMany({ where: { sku: { in: input.scanned.map((s) => s.toUpperCase()) } }, select: { id: true, sku: true } });
        const counts = new Map<string, number>();
        for (const s of input.scanned) {
          const vid = codes.find((c) => c.code === s)?.variantId ?? skus.find((v) => v.sku === s.toUpperCase())?.id;
          if (!vid) throw BadRequest(`Unknown code scanned: ${s}`, 'PACK_MISMATCH');
          counts.set(vid, (counts.get(vid) ?? 0) + 1);
        }
        for (const it of o.items) {
          const c = counts.get(it.variantId) ?? 0;
          if (c !== it.quantity) throw BadRequest(`Scanned ${c} of ${it.quantity} for ${it.sku}`, 'PACK_MISMATCH');
          counts.delete(it.variantId);
        }
        if (counts.size) throw BadRequest('Extra items scanned that are not in this order', 'PACK_MISMATCH');
        verified = true;
      }
      try {
        await tx.packingRecord.create({
          data: { orderId, packedById: user.id, packedByName: user.name, verified, weightGrams: input.weightGrams, lengthCm: input.lengthCm, widthCm: input.widthCm, heightCm: input.heightCm, packageCount: input.packageCount ?? 1, note: input.note },
        });
      } catch {
        throw Conflict('Order has already been packed', 'ALREADY_PACKED');
      }
      await this.orders.transition(orderId, 'READY_FOR_PICKUP', actorOf(user), verified ? 'Packed & scan-verified' : 'Packed', { tx, workflow: true });
      return { ok: true, verified };
    });
  }

  /** Re-open packing (e.g. wrong item) — only before the courier takes the parcel. */
  async reopenPacking(orderId: string, reason: string, user: AuthUser) {
    return this.prisma.tx(async (tx) => {
      const o = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
      if (o.status !== 'READY_FOR_PICKUP') throw Conflict('Only orders awaiting pickup can be re-opened', 'INVALID_STATE');
      await tx.packingRecord.deleteMany({ where: { orderId } });
      await this.orders.transition(orderId, 'PACKING', actorOf(user), `Packing reopened: ${reason}`, { tx, workflow: true });
      return { ok: true };
    });
  }
}
