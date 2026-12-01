import { Injectable } from '@nestjs/common';
import { Prisma, PurchaseOrderStatus } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators';
import { BadRequest, Conflict, NotFound } from '../../common/utils/errors';
import { nextNumber } from '../../common/utils/misc';
import { D, r2, sum } from '../../common/utils/money';
import { paged } from '../../common/utils/pagination';
import { AuditService } from '../audit/audit.service';
import { CacheService } from '../cache/cache.service';
import { InventoryService } from '../inventory/inventory.service';
import { StockLedgerService } from '../inventory/stock-ledger.service';

export const SupplierInput = z.object({
  name: z.string().trim().min(2).max(100),
  company: z.string().max(120).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().email().max(120).optional().nullable().or(z.literal('').transform(() => null)),
  address: z.string().max(300).optional().nullable(),
  businessInfo: z.string().max(500).optional().nullable(),
  paymentTerms: z.string().max(120).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const POInput = z.object({
  supplierId: z.string(),
  warehouseId: z.string(),
  expectedDate: z.coerce.date().optional().nullable(),
  shippingCost: z.coerce.number().min(0).default(0),
  otherCost: z.coerce.number().min(0).default(0),
  note: z.string().max(1000).optional().nullable(),
  items: z.array(z.object({ variantId: z.string(), quantity: z.coerce.number().int().min(1).max(1_000_000), unitCost: z.coerce.number().min(0).max(10_000_000) })).min(1).max(500),
});

export const ReceiveInput = z.object({
  note: z.string().max(500).optional(),
  updateCost: z.boolean().default(true),
  items: z.array(z.object({ poItemId: z.string(), quantity: z.coerce.number().int().min(0), binId: z.string().optional().nullable() })).min(1),
});

@Injectable()
export class PurchasingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: StockLedgerService,
    private readonly inventory: InventoryService,
    private readonly audit: AuditService,
    private readonly cache: CacheService,
  ) {}

  // ─── suppliers ───
  async suppliers(q: { page: number; pageSize: number; q?: string }) {
    const where: Prisma.SupplierWhereInput = q.q ? { OR: [{ name: { contains: q.q, mode: 'insensitive' } }, { company: { contains: q.q, mode: 'insensitive' } }, { phone: { contains: q.q } }] } : {};
    const [items, total] = await Promise.all([this.prisma.supplier.findMany({ where, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }), this.prisma.supplier.count({ where })]);
    const ids = items.map((s) => s.id);
    const [po, paid] = await Promise.all([
      this.prisma.purchaseOrder.groupBy({ by: ['supplierId'], where: { supplierId: { in: ids }, status: { not: 'CANCELLED' } }, _sum: { total: true }, _count: true }),
      this.prisma.supplierPayment.groupBy({ by: ['supplierId'], where: { supplierId: { in: ids } }, _sum: { amount: true } }),
    ]);
    return paged(items.map((s) => {
      const purchased = Number(po.find((p) => p.supplierId === s.id)?._sum.total ?? 0);
      const payments = Number(paid.find((p) => p.supplierId === s.id)?._sum.amount ?? 0);
      return { ...s, orders: po.find((p) => p.supplierId === s.id)?._count ?? 0, purchased, paid: payments, balance: purchased - payments };
    }), total, q);
  }

  async supplier(id: string) {
    const s = await this.prisma.supplier.findUnique({ where: { id }, include: { orders: { orderBy: { createdAt: 'desc' }, take: 50 }, payments: { orderBy: { paidAt: 'desc' }, take: 50 } } });
    if (!s) throw NotFound('Supplier');
    return s;
  }

  createSupplier(b: z.infer<typeof SupplierInput>) {
    return this.prisma.supplier.create({ data: b });
  }

  updateSupplier(id: string, b: z.infer<typeof SupplierInput>) {
    return this.prisma.supplier.update({ where: { id }, data: b });
  }

  // ─── purchase orders ───
  async list(q: { page: number; pageSize: number; q?: string; status?: string; supplierId?: string }) {
    const where: Prisma.PurchaseOrderWhereInput = {
      ...(q.status ? { status: { in: q.status.split(',') as PurchaseOrderStatus[] } } : {}),
      ...(q.supplierId ? { supplierId: q.supplierId } : {}),
      ...(q.q ? { OR: [{ poNumber: { contains: q.q.toUpperCase() } }, { supplier: { name: { contains: q.q, mode: 'insensitive' } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.purchaseOrder.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { supplier: { select: { name: true } }, warehouse: { select: { code: true } }, items: { select: { quantity: true, receivedQty: true } } } }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return paged(items.map(({ items: it, ...p }) => ({ ...p, units: it.reduce((a, i) => a + i.quantity, 0), received: it.reduce((a, i) => a + i.receivedQty, 0) })), total, q);
  }

  async get(id: string) {
    const po = await this.prisma.purchaseOrder.findUnique({
      where: { id },
      include: {
        supplier: true,
        warehouse: true,
        items: { include: { variant: { select: { sku: true, size: true, color: true, costPrice: true, product: { select: { name: true } } } } } },
        receipts: { orderBy: { receivedAt: 'desc' }, include: { items: true } },
        payments: { orderBy: { paidAt: 'desc' } },
        returns: { include: { items: true } },
      },
    });
    if (!po) throw NotFound('Purchase order');
    return po;
  }

  private totals(items: Array<{ quantity: number; unitCost: number }>, shipping: number, other: number) {
    const subtotal = sum(items.map((i) => D(i.unitCost).times(i.quantity)));
    return { subtotal: r2(subtotal), total: r2(subtotal.plus(shipping).plus(other)) };
  }

  async create(b: z.infer<typeof POInput>, user: AuthUser) {
    if (new Set(b.items.map((i) => i.variantId)).size !== b.items.length) throw BadRequest('Each variant can appear once');
    const t = this.totals(b.items, b.shippingCost, b.otherCost);
    return this.prisma.tx(async (tx) => {
      const poNumber = await nextNumber(tx, 'PO', { pad: 5 });
      return tx.purchaseOrder.create({
        data: { poNumber, supplierId: b.supplierId, warehouseId: b.warehouseId, expectedDate: b.expectedDate, shippingCost: b.shippingCost, otherCost: b.otherCost, note: b.note, subtotal: t.subtotal, total: t.total, createdById: user.id, items: { create: b.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity, unitCost: i.unitCost, lineTotal: r2(D(i.unitCost).times(i.quantity)) })) } },
      });
    });
  }

  async update(id: string, b: z.infer<typeof POInput>) {
    const po = await this.prisma.purchaseOrder.findUniqueOrThrow({ where: { id } });
    if (po.status !== 'DRAFT') throw Conflict('Only draft purchase orders can be edited', 'INVALID_STATE');
    const t = this.totals(b.items, b.shippingCost, b.otherCost);
    return this.prisma.tx(async (tx) => {
      await tx.purchaseOrderItem.deleteMany({ where: { poId: id } });
      return tx.purchaseOrder.update({ where: { id }, data: { supplierId: b.supplierId, warehouseId: b.warehouseId, expectedDate: b.expectedDate, shippingCost: b.shippingCost, otherCost: b.otherCost, note: b.note, subtotal: t.subtotal, total: t.total, items: { create: b.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity, unitCost: i.unitCost, lineTotal: r2(D(i.unitCost).times(i.quantity)) })) } } });
    });
  }

  async setStatus(id: string, to: 'ORDERED' | 'CANCELLED' | 'CLOSED', user: AuthUser) {
    const allowed: Record<string, PurchaseOrderStatus[]> = { ORDERED: ['DRAFT'], CANCELLED: ['DRAFT', 'ORDERED'], CLOSED: ['PARTIALLY_RECEIVED', 'RECEIVED'] };
    const r = await this.prisma.purchaseOrder.updateMany({ where: { id, status: { in: allowed[to] } }, data: { status: to } });
    if (!r.count) throw Conflict(`Cannot mark as ${to} from the current state`, 'INVALID_STATE');
    await this.audit.log({ actorId: user.id, action: `po.${to.toLowerCase()}`, entityType: 'PurchaseOrder', entityId: id });
    return this.get(id);
  }

  /**
   * Goods receiving (partial allowed). Stock enters via PURCHASE_RECEIVE ledger movements; landed cost
   * (incl. pro-rated shipping/other cost) updates the variant's weighted-average cost.
   */
  async receive(id: string, b: z.infer<typeof ReceiveInput>, user: AuthUser) {
    const r = await this.prisma.tx(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "purchase_orders" WHERE "id" = ${id} FOR UPDATE`;
      const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { items: true } });
      if (!['ORDERED', 'PARTIALLY_RECEIVED'].includes(po.status)) throw Conflict('Mark the PO as ordered before receiving', 'INVALID_STATE');
      const lines = b.items.filter((i) => i.quantity > 0);
      if (!lines.length) throw BadRequest('Enter received quantities');
      const receiptNo = await nextNumber(tx, 'GRN', { pad: 5 });
      const receipt = await tx.goodsReceipt.create({ data: { receiptNo, poId: id, receivedById: user.id, note: b.note } });
      const extra = D(po.shippingCost).plus(po.otherCost);
      const unitsTotal = po.items.reduce((a, i) => a + i.quantity, 0);
      for (const l of lines) {
        const it = po.items.find((x) => x.id === l.poItemId);
        if (!it) throw BadRequest('Line does not belong to this PO');
        if (it.receivedQty + l.quantity > it.quantity) throw BadRequest(`Receiving more than ordered for a line (${it.quantity - it.receivedQty} remaining)`);
        await tx.purchaseOrderItem.update({ where: { id: it.id }, data: { receivedQty: { increment: l.quantity } } });
        await tx.goodsReceiptItem.create({ data: { receiptId: receipt.id, poItemId: it.id, quantity: l.quantity, binId: l.binId } });
        const landed = r2(D(it.unitCost).plus(unitsTotal ? extra.dividedBy(unitsTotal) : 0));
        if (b.updateCost) {
          const v = await tx.productVariant.findUniqueOrThrow({ where: { id: it.variantId } });
          const onHand = (await tx.inventory.aggregate({ where: { variantId: it.variantId }, _sum: { onHand: true } }))._sum.onHand ?? 0;
          const avg = onHand + l.quantity > 0 ? D(v.costPrice).times(onHand).plus(landed.times(l.quantity)).dividedBy(onHand + l.quantity) : landed;
          await tx.productVariant.update({ where: { id: v.id }, data: { costPrice: r2(avg) } });
        }
        await this.ledger.stockIn(tx, { variantId: it.variantId, warehouseId: po.warehouseId, quantity: l.quantity, type: 'PURCHASE_RECEIVE', unitCost: landed, reason: `${po.poNumber} received (${receiptNo})`, referenceType: 'PURCHASE_ORDER', referenceId: po.id, actorId: user.id });
        if (l.binId) await this.inventory.assignLocation(tx, it.variantId, po.warehouseId, l.binId);
      }
      const fresh = await tx.purchaseOrderItem.findMany({ where: { poId: id } });
      const done = fresh.every((i) => i.receivedQty >= i.quantity);
      await tx.purchaseOrder.update({ where: { id }, data: { status: done ? 'RECEIVED' : 'PARTIALLY_RECEIVED' } });
      await this.audit.log({ actorId: user.id, action: 'po.receive', entityType: 'PurchaseOrder', entityId: id, summary: `${receiptNo}: ${lines.reduce((a, l) => a + l.quantity, 0)} units` }, tx);
      return receipt;
    }, { timeout: 60_000 });
    await this.cache.bump('catalog');
    for (const l of b.items) {
      const it = await this.prisma.purchaseOrderItem.findUnique({ where: { id: l.poItemId } });
      if (it) await this.inventory.notifyBackInStock(it.variantId).catch(() => undefined);
    }
    return r;
  }

  async returnToSupplier(id: string, b: { note?: string; items: Array<{ poItemId: string; quantity: number }> }, user: AuthUser) {
    return this.prisma.tx(async (tx) => {
      const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { items: true } });
      const returnNo = await nextNumber(tx, 'PRT', { pad: 5 });
      const pr = await tx.purchaseReturn.create({ data: { returnNo, poId: id, supplierId: po.supplierId, note: b.note, createdById: user.id } });
      for (const l of b.items.filter((i) => i.quantity > 0)) {
        const it = po.items.find((x) => x.id === l.poItemId);
        if (!it) throw BadRequest('Line not on PO');
        if (it.returnedQty + l.quantity > it.receivedQty) throw BadRequest('Cannot return more than received');
        await tx.purchaseOrderItem.update({ where: { id: it.id }, data: { returnedQty: { increment: l.quantity } } });
        await tx.purchaseReturnItem.create({ data: { returnId: pr.id, variantId: it.variantId, quantity: l.quantity, unitCost: it.unitCost } });
        await this.ledger.stockOut(tx, { variantId: it.variantId, warehouseId: po.warehouseId, quantity: l.quantity, type: 'PURCHASE_RETURN', unitCost: it.unitCost, reason: `${returnNo} returned to supplier (${po.poNumber})`, referenceType: 'PURCHASE_ORDER', referenceId: po.id, actorId: user.id });
      }
      await this.audit.log({ actorId: user.id, action: 'po.return', entityType: 'PurchaseOrder', entityId: id, summary: returnNo }, tx);
      return pr;
    });
  }

  async pay(b: { supplierId: string; poId?: string | null; amount: number; method: string; reference?: string; note?: string; paidAt?: Date }, user: AuthUser) {
    return this.prisma.tx(async (tx) => {
      if (b.poId) {
        const po = await tx.purchaseOrder.findUniqueOrThrow({ where: { id: b.poId } });
        if (po.supplierId !== b.supplierId) throw BadRequest('PO belongs to another supplier');
        if (D(po.paidAmount).plus(b.amount).gt(po.total)) throw BadRequest(`Payment exceeds PO balance (Tk ${D(po.total).minus(po.paidAmount).toFixed(2)})`);
        await tx.purchaseOrder.update({ where: { id: po.id }, data: { paidAmount: { increment: b.amount } } });
      }
      const p = await tx.supplierPayment.create({ data: { supplierId: b.supplierId, poId: b.poId, amount: b.amount, method: b.method, reference: b.reference, note: b.note, paidAt: b.paidAt ?? new Date(), createdById: user.id } });
      await this.audit.log({ actorId: user.id, action: 'supplier.payment', entityType: 'Supplier', entityId: b.supplierId, summary: `Tk ${b.amount} ${b.method}` }, tx);
      return p;
    });
  }
}
