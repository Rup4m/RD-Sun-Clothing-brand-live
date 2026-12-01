import { Injectable } from '@nestjs/common';
import { Prisma, ReturnStatus } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators';
import { BadRequest, Conflict, NotFound } from '../../common/utils/errors';
import { D, ZERO, r2 } from '../../common/utils/money';
import { paged } from '../../common/utils/pagination';
import { nextNumber } from '../../common/utils/misc';
import { AuditService } from '../audit/audit.service';
import { CacheService } from '../cache/cache.service';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { MessagingService } from '../notifications/messaging.service';
import { OrdersService, actorOf } from '../orders/orders.service';
import { PaymentsService } from '../payments/payments.service';
import { env } from '../../config/env';

export const InspectInput = z.object({
  warehouseId: z.string(),
  items: z.array(z.object({ id: z.string(), result: z.enum(['SELLABLE', 'DAMAGED', 'REJECTED']), note: z.string().max(300).optional() })).min(1),
});

export const ReturnQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  status: z.string().optional(),
  type: z.enum(['RETURN', 'EXCHANGE']).optional(),
  q: z.string().trim().max(60).optional(),
});

/**
 * Return lifecycle: REQUESTED → APPROVED → (PICKUP_SCHEDULED) → RECEIVED → INSPECTED → COMPLETED
 * Inventory rules (enforced here, at inspection):
 *   SELLABLE → RETURN_RESTOCK (+on-hand)       DAMAGED → RETURN_DAMAGED (+damaged bucket)
 *   REJECTED → no stock change (goes back to customer)
 */
@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
    private readonly messaging: MessagingService,
    private readonly cache: CacheService,
  ) {}

  async list(q: z.infer<typeof ReturnQuery>) {
    const where: Prisma.ReturnRequestWhereInput = {
      ...(q.status ? { status: { in: q.status.split(',') as ReturnStatus[] } } : {}),
      ...(q.type ? { type: q.type } : {}),
      ...(q.q ? { OR: [{ returnNo: { contains: q.q.toUpperCase() } }, { order: { orderNumber: { contains: q.q.toUpperCase() } } }, { customer: { phone: { contains: q.q } } }] } : {}),
    };
    const [items, total, counts] = await Promise.all([
      this.prisma.returnRequest.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { order: { select: { id: true, orderNumber: true } }, customer: { select: { name: true, phone: true } }, items: { select: { quantity: true } } } }),
      this.prisma.returnRequest.count({ where }),
      this.prisma.returnRequest.groupBy({ by: ['status'], _count: true }),
    ]);
    return { ...paged(items, total, q), statusCounts: Object.fromEntries(counts.map((c) => [c.status, c._count])) };
  }

  async get(id: string) {
    const r = await this.prisma.returnRequest.findUnique({
      where: { id },
      include: {
        order: { select: { id: true, orderNumber: true, status: true, paymentMethod: true, paidAmount: true, refundedAmount: true, deliveredAt: true, warehouseId: true } },
        customer: true,
        items: { include: { orderItem: true, exchangeVariant: { select: { id: true, sku: true, size: true, color: true } } } },
        refunds: true,
      },
    });
    if (!r) throw NotFound('Return');
    return r;
  }

  private async move(id: string, from: ReturnStatus[], to: ReturnStatus, data: Prisma.ReturnRequestUpdateManyMutationInput = {}) {
    const c = await this.prisma.returnRequest.updateMany({ where: { id, status: { in: from } }, data: { status: to, ...data } });
    if (!c.count) throw Conflict(`Return must be ${from.join(' / ')} to do this`, 'INVALID_STATE');
  }

  async approve(id: string, note: string | undefined, user: AuthUser) {
    await this.move(id, ['REQUESTED'], 'APPROVED', { approvedAt: new Date(), adminNote: note });
    const r = await this.get(id);
    await this.messaging.send({ channel: 'SMS', to: r.customer.phone, template: 'return.approved', body: `${env().BRAND_NAME}: Your ${r.type.toLowerCase()} request ${r.returnNo} is approved. We will arrange pickup shortly.` });
    await this.audit.log({ actorId: user.id, action: 'return.approve', entityType: 'ReturnRequest', entityId: id });
    return r;
  }

  async reject(id: string, reason: string, user: AuthUser) {
    await this.move(id, ['REQUESTED', 'APPROVED'], 'REJECTED', { adminNote: reason, completedAt: new Date() });
    const r = await this.get(id);
    await this.messaging.send({ channel: 'SMS', to: r.customer.phone, template: 'return.rejected', body: `${env().BRAND_NAME}: Your request ${r.returnNo} could not be accepted: ${reason}` });
    await this.audit.log({ actorId: user.id, action: 'return.reject', entityType: 'ReturnRequest', entityId: id, summary: reason });
    return r;
  }

  async schedulePickup(id: string, trackingCode: string | undefined, user: AuthUser) {
    await this.move(id, ['APPROVED'], 'PICKUP_SCHEDULED', { pickupTrackingCode: trackingCode });
    await this.audit.log({ actorId: user.id, action: 'return.pickup', entityType: 'ReturnRequest', entityId: id, summary: trackingCode });
    return this.get(id);
  }

  async receive(id: string, user: AuthUser) {
    await this.move(id, ['APPROVED', 'PICKUP_SCHEDULED'], 'RECEIVED', { receivedAt: new Date() });
    await this.audit.log({ actorId: user.id, action: 'return.receive', entityType: 'ReturnRequest', entityId: id });
    return this.get(id);
  }

  /** Quality inspection — the only place returned goods re-enter inventory. */
  async inspect(id: string, input: z.infer<typeof InspectInput>, user: AuthUser) {
    const res = await this.prisma.tx(async (tx) => {
      const claimed = await tx.returnRequest.updateMany({ where: { id, status: 'RECEIVED' }, data: { status: 'INSPECTED', inspectedAt: new Date(), inspectedById: user.id } });
      if (!claimed.count) throw Conflict('Return must be RECEIVED before inspection', 'INVALID_STATE');
      const r = await tx.returnRequest.findUniqueOrThrow({ where: { id }, include: { items: { include: { orderItem: true } }, order: true } });
      if (input.items.length !== r.items.length) throw BadRequest('Inspect every returned line');
      const wh = await tx.warehouse.findUnique({ where: { id: input.warehouseId } });
      if (!wh?.isActive) throw BadRequest('Choose an active warehouse');
      let refund = ZERO;
      for (const it of r.items) {
        const decision = input.items.find((x) => x.id === it.id);
        if (!decision) throw BadRequest('Inspect every returned line');
        await tx.returnItem.update({ where: { id: it.id }, data: { inspectionResult: decision.result, inspectionNote: decision.note, warehouseId: wh.id } });
        if (decision.result === 'REJECTED') continue;
        const base = { variantId: it.variantId, warehouseId: wh.id, referenceType: 'RETURN', referenceId: r.id, actorId: user.id, unitCost: it.orderItem.unitCost };
        if (decision.result === 'SELLABLE') await this.ledger.apply(tx, { ...base, type: 'RETURN_RESTOCK', onHand: it.quantity, reason: `Return ${r.returnNo} restocked (${r.order.orderNumber})` });
        else await this.ledger.apply(tx, { ...base, type: 'RETURN_DAMAGED', damaged: it.quantity, reason: `Return ${r.returnNo} damaged (${r.order.orderNumber})${decision.note ? `: ${decision.note}` : ''}` });
        const bumped = await tx.$executeRaw`UPDATE "order_items" SET "returnedQty" = "returnedQty" + ${it.quantity} WHERE "id" = ${it.orderItemId} AND "returnedQty" + ${it.quantity} <= "quantity"`;
        if (!bumped) throw Conflict(`More units returned than were sold for ${it.orderItem.sku}`, 'OVER_RETURN');
        refund = refund.plus(D(it.orderItem.lineTotal).dividedBy(it.orderItem.quantity).times(it.quantity));
      }
      // Prorate order-level coupon discount across the refunded value.
      const itemsTotal = D(r.order.subtotal).minus(r.order.discountTotal);
      if (D(r.order.couponDiscount).gt(0) && itemsTotal.gt(0)) refund = refund.minus(D(r.order.couponDiscount).times(refund).dividedBy(itemsTotal));
      await tx.returnRequest.update({ where: { id }, data: { refundAmount: r2(refund.isNegative() ? ZERO : refund) } });
      await this.audit.log({ actorId: user.id, action: 'return.inspect', entityType: 'ReturnRequest', entityId: id, summary: input.items.map((i) => i.result).join(',') }, tx);
      return r;
    });
    await this.cache.bump('catalog');
    return this.get(res.id);
  }

  /**
   * Completes a return. RETURN → creates a pending refund (if the order was paid) and updates order status.
   * EXCHANGE → creates a replacement order for the chosen variants (reserving stock) at no charge.
   */
  async complete(id: string, user: AuthUser, opts: { refundMethod?: 'BKASH' | 'NAGAD' | 'CARD' | 'BANK_TRANSFER' | 'MANUAL' | 'COD' } = {}) {
    const r = await this.get(id);
    if (r.status !== 'INSPECTED') throw Conflict('Inspect the return first', 'INVALID_STATE');
    const accepted = r.items.filter((i) => i.inspectionResult === 'SELLABLE' || i.inspectionResult === 'DAMAGED');
    let exchangeOrderNumber: string | null = null;

    if (r.type === 'EXCHANGE' && accepted.length) {
      const full = await this.prisma.order.findUniqueOrThrow({ where: { id: r.order.id } });
      const items = accepted.filter((i) => i.exchangeVariantId).map((i) => ({ variantId: i.exchangeVariantId!, quantity: i.quantity }));
      if (!items.length) throw BadRequest('No replacement variants chosen');
      const { order } = await this.orders.create(
        {
          items,
          name: full.shippingName,
          phone: full.shippingPhone,
          altPhone: full.shippingAltPhone ?? undefined,
          district: full.shippingDistrict,
          area: full.shippingArea,
          address: full.shippingAddress,
          instructions: full.deliveryInstructions,
          paymentMethod: 'MANUAL',
          note: `Exchange for ${r.returnNo} (${full.orderNumber})`,
          shippingOverride: 0,
          extraDiscount: 1_000_000, // replacement is free of charge; price differences are handled manually
          idempotencyKey: `exchange-${r.id}`,
        },
        { staff: user, channel: 'ADMIN' },
      );
      exchangeOrderNumber = order.orderNumber;
      await this.prisma.returnRequest.update({ where: { id }, data: { exchangeOrderId: order.id } });
    } else if (r.type === 'RETURN' && D(r.refundAmount).gt(0)) {
      const refundable = D(r.order.paidAmount).minus(r.order.refundedAmount);
      const amount = D(r.refundAmount).gt(refundable) ? refundable : D(r.refundAmount);
      if (amount.gt(0)) await this.payments.createRefund(r.order.id, { amount: Number(amount.toFixed(2)), reason: `Return ${r.returnNo}`, returnId: r.id, method: opts.refundMethod }, user);
    }

    await this.move(id, ['INSPECTED'], 'COMPLETED', { completedAt: new Date() });
    if (accepted.length) {
      const o = await this.prisma.order.findUniqueOrThrow({ where: { id: r.order.id }, include: { items: true } });
      const allBack = o.items.every((i) => i.returnedQty >= i.quantity);
      const target = allBack ? 'RETURNED' : 'PARTIALLY_RETURNED';
      if (o.status !== target && ['DELIVERED', 'PARTIALLY_RETURNED'].includes(o.status)) await this.orders.transition(o.id, target, actorOf(user), `Return ${r.returnNo}`, { workflow: true }).catch(() => undefined);
    }
    await this.audit.log({ actorId: user.id, action: 'return.complete', entityType: 'ReturnRequest', entityId: id, summary: exchangeOrderNumber ? `exchange order ${exchangeOrderNumber}` : `refund ${r.refundAmount}` });
    return { ...(await this.get(id)), exchangeOrderNumber };
  }

  /** Staff-initiated return (e.g. customer phoned in). */
  async createForOrder(orderId: string, input: { type: 'RETURN' | 'EXCHANGE'; reason: string; items: Array<{ orderItemId: string; quantity: number; exchangeVariantId?: string }> }, user: AuthUser) {
    const o = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
    if (!['DELIVERED', 'PARTIALLY_RETURNED'].includes(o.status)) throw Conflict('Only delivered orders can be returned', 'NOT_RETURNABLE');
    for (const it of input.items) {
      const oi = o.items.find((x) => x.id === it.orderItemId);
      if (!oi || it.quantity > oi.quantity - oi.returnedQty) throw BadRequest('Invalid return quantity');
    }

    const r = await this.prisma.tx(async (tx) => {
      const returnNo = await nextNumber(tx, 'RET', { pad: 5 });
      return tx.returnRequest.create({
        data: { returnNo, orderId, customerId: o.customerId, type: input.type, status: 'APPROVED', approvedAt: new Date(), reason: input.reason, adminNote: `Created by ${user.name}`, items: { create: input.items.map((i) => ({ orderItemId: i.orderItemId, variantId: o.items.find((x) => x.id === i.orderItemId)!.variantId, quantity: i.quantity, exchangeVariantId: i.exchangeVariantId })) } },
      });
    });
    await this.audit.log({ actorId: user.id, action: 'return.create', entityType: 'ReturnRequest', entityId: r.id });
    return r;
  }
}
