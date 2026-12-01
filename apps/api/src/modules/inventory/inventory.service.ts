import { Injectable } from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators';
import { BadRequest, Conflict, NotFound } from '../../common/utils/errors';
import { nextNumber } from '../../common/utils/misc';
import { paged } from '../../common/utils/pagination';
import { AuditService } from '../audit/audit.service';
import { CacheService } from '../cache/cache.service';
import { NotificationsService } from '../notifications/notifications.service';
import { StockLedgerService } from './stock-ledger.service';
import { MessagingService } from '../notifications/messaging.service';
import { env } from '../../config/env';

export const StockOpInput = z.object({
  variantId: z.string(),
  warehouseId: z.string(),
  operation: z.enum(['STOCK_IN', 'STOCK_OUT', 'ADJUST_SET', 'DAMAGED', 'DAMAGED_WRITE_OFF', 'DAMAGED_RESTORE']),
  quantity: z.coerce.number().int().min(0).max(1_000_000),
  reason: z.string().trim().min(3, 'A reason is required').max(300),
  unitCost: z.coerce.number().min(0).optional(),
  binId: z.string().optional().nullable(),
});
export type StockOpInput = z.infer<typeof StockOpInput>;

export const BulkStockInput = z.object({
  mode: z.enum(['add', 'set']),
  reason: z.string().trim().min(3).max(300),
  items: z.array(z.object({ sku: z.string().trim().min(1), warehouseCode: z.string().trim().min(1), quantity: z.coerce.number().int().min(0).max(1_000_000) })).min(1).max(2000),
});

export const TransferInput = z.object({
  fromWarehouseId: z.string(),
  toWarehouseId: z.string(),
  note: z.string().max(500).optional().nullable(),
  items: z.array(z.object({ variantId: z.string(), quantity: z.coerce.number().int().min(1) })).min(1).max(500),
});

export const InventoryQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(120).optional(),
  warehouseId: z.string().optional(),
  categoryId: z.string().optional(),
  status: z.enum(['low', 'out', 'in', 'damaged']).optional(),
});

export const MovementQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
  variantId: z.string().optional(),
  warehouseId: z.string().optional(),
  type: z.nativeEnum(MovementType).optional(),
  referenceId: z.string().optional(),
  q: z.string().trim().max(60).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
    private readonly audit: AuditService,
    private readonly cache: CacheService,
    private readonly notifications: NotificationsService,
    private readonly messaging: MessagingService,
  ) {}

  /** Variant-level stock grid. */
  async list(q: z.infer<typeof InventoryQuery>) {
    const filters: Prisma.Sql[] = [Prisma.sql`v."deletedAt" IS NULL`, Prisma.sql`p."deletedAt" IS NULL`];
    if (q.q) filters.push(Prisma.sql`(v."sku" ILIKE ${'%' + q.q + '%'} OR p."name" ILIKE ${'%' + q.q + '%'} OR EXISTS (SELECT 1 FROM "barcodes" b WHERE b."variantId" = v."id" AND b."code" = ${q.q}))`);
    if (q.categoryId) filters.push(Prisma.sql`p."categoryId" = ${q.categoryId}`);
    const whFilter = q.warehouseId ? Prisma.sql`AND i."warehouseId" = ${q.warehouseId}` : Prisma.empty;
    const having =
      q.status === 'out' ? Prisma.sql`HAVING COALESCE(SUM(i."onHand" - i."reserved"),0) <= 0`
      : q.status === 'low' ? Prisma.sql`HAVING COALESCE(SUM(i."onHand" - i."reserved"),0) BETWEEN 1 AND v."reorderLevel"`
      : q.status === 'in' ? Prisma.sql`HAVING COALESCE(SUM(i."onHand" - i."reserved"),0) > 0`
      : q.status === 'damaged' ? Prisma.sql`HAVING COALESCE(SUM(i."damaged"),0) > 0`
      : Prisma.empty;
    const where = Prisma.join(filters, ' AND ');
    const base = Prisma.sql`
      FROM "product_variants" v
      JOIN "products" p ON p."id" = v."productId"
      LEFT JOIN "inventory" i ON i."variantId" = v."id" ${whFilter}
      WHERE ${where}
      GROUP BY v."id", p."id"
      ${having}`;
    const rows = await this.prisma.$queryRaw<Array<{ id: string; sku: string; size: string; color: string; reorderLevel: number; costPrice: Prisma.Decimal; sellingPrice: Prisma.Decimal; productId: string; productName: string; onHand: number; reserved: number; damaged: number }>>`
      SELECT v."id", v."sku", v."size", v."color", v."reorderLevel", v."costPrice", v."sellingPrice", p."id" AS "productId", p."name" AS "productName",
             COALESCE(SUM(i."onHand"),0)::int AS "onHand", COALESCE(SUM(i."reserved"),0)::int AS "reserved", COALESCE(SUM(i."damaged"),0)::int AS "damaged"
      ${base}
      ORDER BY p."name" ASC, v."color" ASC, v."size" ASC
      LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`;
    const count = await this.prisma.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*)::bigint AS n FROM (SELECT v."id" ${base}) t`;
    const ids = rows.map((r) => r.id);
    const [barcodes, perWh, images] = await Promise.all([
      this.prisma.barcode.findMany({ where: { variantId: { in: ids }, isPrimary: true } }),
      this.prisma.inventory.findMany({ where: { variantId: { in: ids } }, include: { warehouse: { select: { code: true } } } }),
      this.prisma.productImage.findMany({ where: { productId: { in: rows.map((r) => r.productId) } }, orderBy: { sortOrder: 'asc' }, distinct: ['productId'] }),
    ]);
    return paged(
      rows.map((r) => ({
        ...r,
        available: r.onHand - r.reserved,
        barcode: barcodes.find((b) => b.variantId === r.id)?.code ?? null,
        image: images.find((i) => i.productId === r.productId)?.url ?? null,
        status: r.onHand - r.reserved <= 0 ? 'out' : r.onHand - r.reserved <= r.reorderLevel ? 'low' : 'in',
        warehouses: perWh.filter((w) => w.variantId === r.id).map((w) => ({ warehouseId: w.warehouseId, code: w.warehouse.code, onHand: w.onHand, reserved: w.reserved, damaged: w.damaged, available: w.onHand - w.reserved })),
      })),
      Number(count[0]?.n ?? 0),
      q,
    );
  }

  async variantDetail(variantId: string) {
    const v = await this.prisma.productVariant.findUnique({
      where: { id: variantId },
      include: {
        product: { select: { id: true, name: true, slug: true, images: { take: 1, orderBy: { sortOrder: 'asc' } } } },
        barcodes: true,
        inventory: { include: { warehouse: true } },
        locations: { include: { bin: true, warehouse: { select: { code: true } } } },
        reservations: { where: { status: 'ACTIVE' }, include: { order: { select: { orderNumber: true, status: true } } } },
      },
    });
    if (!v) throw NotFound('Variant');
    const movements = await this.prisma.stockMovement.findMany({ where: { variantId }, orderBy: { createdAt: 'desc' }, take: 50, include: { warehouse: { select: { code: true } } } });
    return { ...v, movements };
  }

  async movements(q: z.infer<typeof MovementQuery>) {
    const where: Prisma.StockMovementWhereInput = {
      variantId: q.variantId,
      warehouseId: q.warehouseId,
      type: q.type,
      referenceId: q.referenceId,
      ...(q.q ? { variant: { sku: { contains: q.q, mode: 'insensitive' } } } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to ? new Date(new Date(q.to).setHours(23, 59, 59, 999)) : undefined } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.stockMovement.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { variant: { select: { sku: true, size: true, color: true, product: { select: { name: true } } } }, warehouse: { select: { code: true } } },
      }),
      this.prisma.stockMovement.count({ where }),
    ]);
    const actorIds = [...new Set(items.map((i) => i.actorId).filter(Boolean))] as string[];
    const actors = await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, name: true } });
    return paged(items.map((m) => ({ ...m, actorName: actors.find((a) => a.id === m.actorId)?.name ?? null })), total, q);
  }

  /** Manual stock operation. Every path writes to the ledger with a reason. */
  async operate(input: StockOpInput, user: AuthUser) {
    const variant = await this.prisma.productVariant.findUnique({ where: { id: input.variantId }, select: { id: true, sku: true, costPrice: true } });
    if (!variant) throw NotFound('Variant');
    const wh = await this.prisma.warehouse.findUnique({ where: { id: input.warehouseId } });
    if (!wh || !wh.isActive) throw BadRequest('Warehouse is not active');
    if (input.operation !== 'ADJUST_SET' && input.quantity === 0) throw BadRequest('Quantity must be greater than zero');

    const base = { variantId: input.variantId, warehouseId: input.warehouseId, reason: input.reason, actorId: user.id, referenceType: 'MANUAL' };
    const result = await this.prisma.tx(async (tx) => {
      let after;
      switch (input.operation) {
        case 'STOCK_IN':
          after = await this.ledger.stockIn(tx, { ...base, quantity: input.quantity, unitCost: input.unitCost ?? variant.costPrice });
          break;
        case 'STOCK_OUT':
          after = await this.ledger.stockOut(tx, { ...base, quantity: input.quantity });
          break;
        case 'DAMAGED':
          after = await this.ledger.markDamaged(tx, { ...base, quantity: input.quantity, unitCost: variant.costPrice });
          break;
        case 'DAMAGED_WRITE_OFF':
          after = await this.ledger.writeOffDamaged(tx, { ...base, quantity: input.quantity, unitCost: variant.costPrice });
          break;
        case 'DAMAGED_RESTORE':
          after = await this.ledger.apply(tx, { ...base, type: 'ADJUSTMENT_IN', onHand: input.quantity, damaged: -input.quantity });
          break;
        case 'ADJUST_SET': {
          await this.ledger.ensureRow(tx, input.variantId, input.warehouseId);
          // Lock the row so the delta we compute is exact.
          const cur = await tx.$queryRaw<{ onHand: number; reserved: number }[]>`SELECT "onHand", "reserved" FROM "inventory" WHERE "variantId" = ${input.variantId} AND "warehouseId" = ${input.warehouseId} FOR UPDATE`;
          const delta = input.quantity - cur[0].onHand;
          if (delta === 0) throw BadRequest('Stock already equals the requested quantity');
          if (input.quantity < cur[0].reserved) throw Conflict(`Cannot set stock below reserved quantity (${cur[0].reserved} reserved for open orders)`, 'BELOW_RESERVED');
          after = await this.ledger.apply(tx, { ...base, type: delta > 0 ? 'ADJUSTMENT_IN' : 'ADJUSTMENT_OUT', onHand: delta, unitCost: variant.costPrice });
          break;
        }
      }
      if (input.binId) await this.assignLocation(tx, input.variantId, input.warehouseId, input.binId);
      return after;
    });
    await this.audit.log({ actorId: user.id, action: `inventory.${input.operation.toLowerCase()}`, entityType: 'ProductVariant', entityId: variant.id, summary: `${variant.sku} @ ${wh.code}: ${input.operation} ${input.quantity} — ${input.reason}` });
    await this.cache.bump('catalog');
    if (input.operation === 'STOCK_IN' || input.operation === 'ADJUST_SET') await this.notifyBackInStock(variant.id);
    return result;
  }

  async bulkUpdate(input: z.infer<typeof BulkStockInput>, user: AuthUser) {
    const results: Array<{ sku: string; ok: boolean; message?: string }> = [];
    const whs = await this.prisma.warehouse.findMany();
    for (const it of input.items) {
      const v = await this.prisma.productVariant.findUnique({ where: { sku: it.sku.toUpperCase() } });
      const wh = whs.find((w) => w.code.toLowerCase() === it.warehouseCode.toLowerCase());
      if (!v || !wh) {
        results.push({ sku: it.sku, ok: false, message: !v ? 'Unknown SKU' : 'Unknown warehouse' });
        continue;
      }
      try {
        if (input.mode === 'add' && it.quantity === 0) throw new Error('Quantity must be > 0');
        await this.operate({ variantId: v.id, warehouseId: wh.id, operation: input.mode === 'add' ? 'STOCK_IN' : 'ADJUST_SET', quantity: it.quantity, reason: input.reason }, user);
        results.push({ sku: it.sku, ok: true });
      } catch (e) {
        results.push({ sku: it.sku, ok: false, message: (e as Error).message });
      }
    }
    return { processed: results.length, failed: results.filter((r) => !r.ok).length, results };
  }

  async assignLocation(tx: Prisma.TransactionClient, variantId: string, warehouseId: string, binId: string) {
    const bin = await tx.warehouseBin.findUnique({ where: { id: binId } });
    if (!bin || bin.warehouseId !== warehouseId) throw BadRequest('Bin does not belong to this warehouse');
    await tx.stockLocation.updateMany({ where: { variantId, warehouseId }, data: { isPrimary: false } });
    await tx.stockLocation.upsert({ where: { variantId_binId: { variantId, binId } }, create: { variantId, warehouseId, binId, isPrimary: true }, update: { isPrimary: true } });
  }

  async setLocation(variantId: string, warehouseId: string, binId: string, user: AuthUser) {
    await this.prisma.tx((tx) => this.assignLocation(tx, variantId, warehouseId, binId));
    await this.audit.log({ actorId: user.id, action: 'inventory.location', entityType: 'ProductVariant', entityId: variantId, summary: `bin ${binId}` });
    return { ok: true };
  }

  async removeLocation(id: string) {
    await this.prisma.stockLocation.delete({ where: { id } });
    return { ok: true };
  }

  // ───── transfers ─────

  async listTransfers(q: { page: number; pageSize: number; status?: string }) {
    const where: Prisma.StockTransferWhereInput = q.status ? { status: q.status as never } : {};
    const [items, total] = await Promise.all([
      this.prisma.stockTransfer.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { fromWarehouse: { select: { code: true, name: true } }, toWarehouse: { select: { code: true, name: true } }, _count: { select: { items: true } }, items: { select: { quantity: true } } } }),
      this.prisma.stockTransfer.count({ where }),
    ]);
    return paged(items.map(({ items: it, ...t }) => ({ ...t, units: it.reduce((a, i) => a + i.quantity, 0) })), total, q);
  }

  getTransfer(id: string) {
    return this.prisma.stockTransfer.findUniqueOrThrow({ where: { id }, include: { fromWarehouse: true, toWarehouse: true, items: { include: { variant: { select: { sku: true, size: true, color: true, product: { select: { name: true } } } } } } } });
  }

  async createTransfer(input: z.infer<typeof TransferInput>, user: AuthUser) {
    if (input.fromWarehouseId === input.toWarehouseId) throw BadRequest('Source and destination must differ');
    const ids = input.items.map((i) => i.variantId);
    if (new Set(ids).size !== ids.length) throw BadRequest('Each variant can only appear once');
    return this.prisma.tx(async (tx) => {
      const transferNo = await nextNumber(tx, 'TRF', { pad: 5 });
      return tx.stockTransfer.create({ data: { transferNo, fromWarehouseId: input.fromWarehouseId, toWarehouseId: input.toWarehouseId, note: input.note, createdById: user.id, items: { create: input.items } } });
    });
  }

  /** Dispatch: stock leaves the source warehouse (TRANSFER_OUT). */
  async dispatchTransfer(id: string, user: AuthUser) {
    return this.prisma.tx(async (tx) => {
      const claimed = await tx.stockTransfer.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'IN_TRANSIT', dispatchedAt: new Date() } });
      if (!claimed.count) throw Conflict('Transfer is not in DRAFT state', 'INVALID_STATE');
      const t = await tx.stockTransfer.findUniqueOrThrow({ where: { id }, include: { items: true } });
      for (const it of t.items) {
        await this.ledger.stockOut(tx, { variantId: it.variantId, warehouseId: t.fromWarehouseId, quantity: it.quantity, type: 'TRANSFER_OUT', reason: `Transfer ${t.transferNo} dispatched`, referenceType: 'TRANSFER', referenceId: t.id, actorId: user.id });
      }
      await this.audit.log({ actorId: user.id, action: 'transfer.dispatch', entityType: 'StockTransfer', entityId: id, summary: t.transferNo }, tx);
      return t;
    });
  }

  /** Receive: stock enters the destination warehouse (TRANSFER_IN). Short-received units are written off via adjustment note. */
  async receiveTransfer(id: string, items: Array<{ itemId: string; receivedQty: number }> | undefined, user: AuthUser) {
    const r = await this.prisma.tx(async (tx) => {
      const claimed = await tx.stockTransfer.updateMany({ where: { id, status: 'IN_TRANSIT' }, data: { status: 'RECEIVED', receivedAt: new Date() } });
      if (!claimed.count) throw Conflict('Transfer is not in transit', 'INVALID_STATE');
      const t = await tx.stockTransfer.findUniqueOrThrow({ where: { id }, include: { items: true } });
      for (const it of t.items) {
        const rq = items?.find((x) => x.itemId === it.id)?.receivedQty ?? it.quantity;
        if (rq < 0 || rq > it.quantity) throw BadRequest('Received quantity out of range');
        await tx.stockTransferItem.update({ where: { id: it.id }, data: { receivedQty: rq } });
        if (rq > 0) await this.ledger.stockIn(tx, { variantId: it.variantId, warehouseId: t.toWarehouseId, quantity: rq, type: 'TRANSFER_IN', reason: `Transfer ${t.transferNo} received${rq < it.quantity ? ` (short ${it.quantity - rq})` : ''}`, referenceType: 'TRANSFER', referenceId: t.id, actorId: user.id });
      }
      await this.audit.log({ actorId: user.id, action: 'transfer.receive', entityType: 'StockTransfer', entityId: id, summary: t.transferNo }, tx);
      return t;
    });
    await this.cache.bump('catalog');
    return r;
  }

  async cancelTransfer(id: string, user: AuthUser) {
    const r = await this.prisma.stockTransfer.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'CANCELLED' } });
    if (!r.count) throw Conflict('Only draft transfers can be cancelled', 'INVALID_STATE');
    await this.audit.log({ actorId: user.id, action: 'transfer.cancel', entityType: 'StockTransfer', entityId: id });
    return { ok: true };
  }

  // ───── physical counts / audits ─────

  async listAudits(q: { page: number; pageSize: number }) {
    const [items, total] = await Promise.all([
      this.prisma.inventoryAudit.findMany({ orderBy: { startedAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { warehouse: { select: { code: true, name: true } }, _count: { select: { items: true } } } }),
      this.prisma.inventoryAudit.count(),
    ]);
    return paged(items, total, q);
  }

  startAudit(warehouseId: string, note: string | undefined, user: AuthUser) {
    return this.prisma.tx(async (tx) => {
      const auditNo = await nextNumber(tx, 'AUD', { pad: 4 });
      return tx.inventoryAudit.create({ data: { auditNo, warehouseId, note, startedById: user.id } });
    });
  }

  async getAudit(id: string) {
    const a = await this.prisma.inventoryAudit.findUnique({
      where: { id },
      include: { warehouse: true, items: { orderBy: { countedAt: 'desc' }, include: { variant: { select: { sku: true, size: true, color: true, costPrice: true, product: { select: { name: true } } } } } } },
    });
    if (!a) throw NotFound('Audit');
    // Live system quantity for discrepancy preview
    const inv = await this.prisma.inventory.findMany({ where: { warehouseId: a.warehouseId, variantId: { in: a.items.map((i) => i.variantId) } } });
    const items = a.items.map((i) => {
      const live = inv.find((x) => x.variantId === i.variantId)?.onHand ?? 0;
      return { ...i, liveQty: live, variance: i.countedQty - live, varianceValue: (i.countedQty - live) * Number(i.variant.costPrice) };
    });
    return { ...a, items, totals: { counted: items.length, discrepancies: items.filter((i) => i.variance !== 0).length, varianceValue: items.reduce((s, i) => s + i.varianceValue, 0) } };
  }

  /** Record a count. `mode=add` increments (scan-per-unit), `mode=set` overwrites. */
  async countItem(auditId: string, input: { code?: string; variantId?: string; quantity: number; mode: 'add' | 'set' }) {
    const a = await this.prisma.inventoryAudit.findUnique({ where: { id: auditId } });
    if (!a || a.status !== 'IN_PROGRESS') throw Conflict('Audit is not in progress', 'INVALID_STATE');
    let variantId = input.variantId;
    if (!variantId && input.code) {
      const bc = await this.prisma.barcode.findUnique({ where: { code: input.code } });
      const v = bc ? { id: bc.variantId } : await this.prisma.productVariant.findFirst({ where: { OR: [{ sku: input.code.toUpperCase() }, { qrToken: input.code }] }, select: { id: true } });
      if (!v) throw NotFound(`Code ${input.code}`);
      variantId = v.id;
    }
    if (!variantId) throw BadRequest('Provide a barcode or variant');
    const inv = await this.prisma.inventory.findUnique({ where: { variantId_warehouseId: { variantId, warehouseId: a.warehouseId } } });
    const existing = await this.prisma.inventoryAuditItem.findUnique({ where: { auditId_variantId: { auditId, variantId } } });
    const countedQty = input.mode === 'add' ? (existing?.countedQty ?? 0) + input.quantity : input.quantity;
    if (countedQty < 0) throw BadRequest('Count cannot be negative');
    return this.prisma.inventoryAuditItem.upsert({
      where: { auditId_variantId: { auditId, variantId } },
      create: { auditId, variantId, systemQty: inv?.onHand ?? 0, countedQty },
      update: { countedQty, countedAt: new Date() },
      include: { variant: { select: { sku: true, size: true, color: true, product: { select: { name: true } } } } },
    });
  }

  /** Apply the count: discrepancies become AUDIT_ADJUSTMENT movements (based on live on-hand at apply time). */
  async applyAudit(id: string, user: AuthUser) {
    const r = await this.prisma.tx(async (tx) => {
      const claimed = await tx.inventoryAudit.updateMany({ where: { id, status: 'IN_PROGRESS' }, data: { status: 'APPLIED', appliedAt: new Date(), appliedById: user.id } });
      if (!claimed.count) throw Conflict('Audit already applied or cancelled', 'INVALID_STATE');
      const a = await tx.inventoryAudit.findUniqueOrThrow({ where: { id }, include: { items: true } });
      let adjusted = 0;
      for (const it of a.items) {
        await this.ledger.ensureRow(tx, it.variantId, a.warehouseId);
        const cur = await tx.$queryRaw<{ onHand: number; reserved: number }[]>`SELECT "onHand", "reserved" FROM "inventory" WHERE "variantId" = ${it.variantId} AND "warehouseId" = ${a.warehouseId} FOR UPDATE`;
        const delta = it.countedQty - cur[0].onHand;
        if (delta === 0) continue;
        if (it.countedQty < cur[0].reserved) throw Conflict(`Counted quantity for a variant is below its reserved quantity (${cur[0].reserved}). Resolve open orders first.`, 'BELOW_RESERVED', { variantId: it.variantId });
        await this.ledger.apply(tx, { variantId: it.variantId, warehouseId: a.warehouseId, type: 'AUDIT_ADJUSTMENT', onHand: delta, reason: `Stock count ${a.auditNo}`, referenceType: 'AUDIT', referenceId: a.id, actorId: user.id });
        adjusted++;
      }
      await this.audit.log({ actorId: user.id, action: 'inventory_audit.apply', entityType: 'InventoryAudit', entityId: id, summary: `${a.auditNo}: ${adjusted} adjustments` }, tx);
      return { adjusted };
    }, { timeout: 60_000 });
    await this.cache.bump('catalog');
    return r;
  }

  async cancelAudit(id: string) {
    const r = await this.prisma.inventoryAudit.updateMany({ where: { id, status: 'IN_PROGRESS' }, data: { status: 'CANCELLED' } });
    if (!r.count) throw Conflict('Audit is not in progress', 'INVALID_STATE');
    return { ok: true };
  }

  // ───── valuation & alerts ─────

  async valuation(warehouseId?: string) {
    const rows = await this.prisma.$queryRaw<Array<{ warehouseId: string; code: string; name: string; units: number; damaged: number; reserved: number; costValue: Prisma.Decimal; retailValue: Prisma.Decimal }>>`
      SELECT w."id" AS "warehouseId", w."code", w."name",
             COALESCE(SUM(i."onHand"),0)::int AS units,
             COALESCE(SUM(i."damaged"),0)::int AS damaged,
             COALESCE(SUM(i."reserved"),0)::int AS reserved,
             COALESCE(SUM(i."onHand" * v."costPrice"),0) AS "costValue",
             COALESCE(SUM(i."onHand" * v."sellingPrice"),0) AS "retailValue"
        FROM "warehouses" w
        LEFT JOIN "inventory" i ON i."warehouseId" = w."id"
        LEFT JOIN "product_variants" v ON v."id" = i."variantId"
       WHERE (${warehouseId ?? null}::text IS NULL OR w."id" = ${warehouseId ?? null})
       GROUP BY w."id"
       ORDER BY w."priority"`;
    const total = rows.reduce((a, r) => ({ units: a.units + r.units, damaged: a.damaged + r.damaged, reserved: a.reserved + r.reserved, costValue: a.costValue + Number(r.costValue), retailValue: a.retailValue + Number(r.retailValue) }), { units: 0, damaged: 0, reserved: 0, costValue: 0, retailValue: 0 });
    return { warehouses: rows.map((r) => ({ ...r, costValue: Number(r.costValue), retailValue: Number(r.retailValue) })), total };
  }

  async lowStock(limit = 100) {
    return this.prisma.$queryRaw<Array<{ variantId: string; sku: string; productName: string; size: string; color: string; available: number; reorderLevel: number }>>`
      SELECT v."id" AS "variantId", v."sku", p."name" AS "productName", v."size", v."color", v."reorderLevel",
             COALESCE(SUM(i."onHand" - i."reserved"),0)::int AS available
        FROM "product_variants" v
        JOIN "products" p ON p."id" = v."productId" AND p."status" = 'ACTIVE' AND p."deletedAt" IS NULL
        LEFT JOIN "inventory" i ON i."variantId" = v."id"
       WHERE v."deletedAt" IS NULL AND v."isActive"
       GROUP BY v."id", p."name"
      HAVING COALESCE(SUM(i."onHand" - i."reserved"),0) <= v."reorderLevel"
       ORDER BY available ASC
       LIMIT ${limit}`;
  }

  /** Called by the scheduler: raise low-stock / out-of-stock notifications at most once per 24h per variant. */
  async raiseStockAlerts() {
    const rows = await this.lowStock(500);
    const since = new Date(Date.now() - 24 * 3600_000);
    for (const r of rows) {
      const type = r.available <= 0 ? 'stock.out' : 'stock.low';
      const already = await this.prisma.notification.findFirst({ where: { type, createdAt: { gt: since }, data: { path: ['variantId'], equals: r.variantId } } });
      if (already) continue;
      await this.notifications.notifyPermission('inventory.read', {
        type,
        title: r.available <= 0 ? `Out of stock: ${r.sku}` : `Low stock: ${r.sku}`,
        body: `${r.productName} (${r.color} / ${r.size}) — ${r.available} available, reorder level ${r.reorderLevel}`,
        link: `/admin/inventory?q=${encodeURIComponent(r.sku)}`,
        data: { variantId: r.variantId },
      });
    }
    return rows.length;
  }

  /** Queue "back in stock" messages for subscribers. */
  async notifyBackInStock(variantId: string) {
    const inv = await this.prisma.inventory.aggregate({ where: { variantId }, _sum: { onHand: true, reserved: true } });
    if ((inv._sum.onHand ?? 0) - (inv._sum.reserved ?? 0) <= 0) return;
    const subs = await this.prisma.stockSubscription.findMany({ where: { variantId, notifiedAt: null }, take: 500 });
    if (!subs.length) return;
    await this.prisma.stockSubscription.updateMany({ where: { id: { in: subs.map((s) => s.id) } }, data: { notifiedAt: new Date() } });
    const v = await this.prisma.productVariant.findUnique({ where: { id: variantId }, include: { product: { select: { name: true, slug: true } } } });
    if (!v) return;
    const url = `${env().APP_URL}/products/${v.product.slug}`;
    const body = `${env().BRAND_NAME}: ${v.product.name} (${v.color} / ${v.size}) is back in stock. Shop now: ${url}`;
    for (const s of subs) {
      if (s.phone) await this.messaging.send({ channel: 'SMS', to: s.phone, template: 'stock.back', body });
      if (s.email) await this.messaging.send({ channel: 'EMAIL', to: s.email, template: 'stock.back', subject: `${v.product.name} is back in stock`, body });
    }
  }
}
