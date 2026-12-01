import { Injectable, Logger } from '@nestjs/common';
import { OrderStatus, PaymentMethod, Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators';
import { BadRequest, Conflict, DomainError, NotFound } from '../../common/utils/errors';
import { BdPhone, nextNumber, randomToken } from '../../common/utils/misc';
import { D, ZERO, r2 } from '../../common/utils/money';
import { paged } from '../../common/utils/pagination';
import { env } from '../../config/env';
import { AuditService } from '../audit/audit.service';
import { CacheService } from '../cache/cache.service';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { MessagingService } from '../notifications/messaging.service';
import { NotificationsService } from '../notifications/notifications.service';
import { QueueService } from '../jobs/queue.service';
import { SettingsService } from '../settings/settings.service';
import { PRE_SHIPMENT, STATUS_LABEL, WORKFLOW_ONLY, canTransition } from './order-workflow';
import { PricingService } from './pricing.service';

export const CreateOrderInput = z.object({
  items: z.array(z.object({ variantId: z.string().min(1), quantity: z.coerce.number().int().min(1).max(50) })).min(1, 'Your bag is empty').max(50),
  name: z.string().trim().min(2, 'Enter your name').max(80),
  phone: BdPhone,
  altPhone: z.union([BdPhone, z.literal('').transform(() => undefined)]).optional(),
  email: z.union([z.string().trim().email().max(120), z.literal('').transform(() => undefined)]).optional(),
  district: z.string().trim().min(2).max(40),
  area: z.string().trim().min(2, 'Enter your area / thana').max(80),
  address: z.string().trim().min(8, 'Enter your full address').max(400),
  instructions: z.string().trim().max(300).optional().nullable(),
  paymentMethod: z.enum(['COD', 'BKASH', 'NAGAD', 'CARD', 'BANK_TRANSFER', 'MANUAL']),
  couponCode: z.string().trim().max(30).optional().nullable(),
  note: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().min(8).max(80).optional(),
  // admin-only
  channel: z.enum(['WEB', 'ADMIN', 'PHONE', 'SOCIAL']).optional(),
  shippingOverride: z.coerce.number().min(0).max(5000).optional().nullable(),
  extraDiscount: z.coerce.number().min(0).max(1_000_000).optional().nullable(),
  warehouseId: z.string().optional().nullable(),
  saveAddress: z.boolean().optional(),
});
export type CreateOrderInput = z.infer<typeof CreateOrderInput>;

export const OrderListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(80).optional(),
  status: z.string().optional(), // comma separated
  paymentStatus: z.string().optional(),
  paymentMethod: z.string().optional(),
  channel: z.string().optional(),
  assignedToId: z.string().optional(),
  warehouseId: z.string().optional(),
  customerId: z.string().optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  sort: z.enum(['createdAt', 'grandTotal', 'orderNumber', 'updatedAt']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});
export type OrderListQuery = z.infer<typeof OrderListQuery>;

type Actor = { id: string | null; name: string };
export const SYSTEM: Actor = { id: null, name: 'System' };
export const actorOf = (u: AuthUser): Actor => ({ id: u.id, name: u.name });

const ONLINE: PaymentMethod[] = ['BKASH', 'NAGAD', 'CARD'];

@Injectable()
export class OrdersService {
  private readonly log = new Logger('Orders');

  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly ledger: StockLedgerService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly messaging: MessagingService,
    private readonly settings: SettingsService,
    private readonly cache: CacheService,
    private readonly queue: QueueService,
  ) {}

  // ───────────────────────── creation ─────────────────────────

  async create(input: CreateOrderInput, ctx: { customerUserId?: string | null; staff?: AuthUser | null; channel: 'WEB' | 'ADMIN' | 'PHONE' | 'SOCIAL' }) {
    if (input.idempotencyKey) {
      const existing = await this.prisma.order.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { items: true } });
      if (existing) {
        if (existing.shippingPhone !== input.phone) throw Conflict('Duplicate request key', 'IDEMPOTENCY_MISMATCH');
        return { order: existing, replay: true };
      }
    }
    const store = await this.settings.get('store');
    const payCfg = await this.settings.get('payments');
    const isStaff = !!ctx.staff;
    if (!isStaff) {
      if (!['COD', 'BKASH', 'NAGAD', 'CARD'].includes(input.paymentMethod)) throw BadRequest('Unsupported payment method');
      if (!ctx.customerUserId && !store.guestCheckout) throw new DomainError('Please sign in to checkout', 'LOGIN_REQUIRED', 401);
      const enabled = { COD: payCfg.cod, BKASH: payCfg.bkash, NAGAD: payCfg.nagad, CARD: payCfg.card } as Record<string, boolean>;
      if (!enabled[input.paymentMethod]) throw BadRequest('This payment method is currently unavailable');
      if (input.items.some((i) => i.quantity > store.maxQtyPerItem)) throw BadRequest(`Maximum ${store.maxQtyPerItem} units per item`);
    }

    const result = await this.prisma.tx(async (tx) => {
      // ── customer
      let customer = ctx.customerUserId ? await tx.customer.findUnique({ where: { userId: ctx.customerUserId } }) : null;
      if (!customer) customer = await tx.customer.findUnique({ where: { phone: input.phone } });
      if (customer?.isBlocked) throw new DomainError('We are unable to accept orders from this account. Please contact support.', 'CUSTOMER_BLOCKED', 403);
      if (!customer) {
        customer = await tx.customer.create({ data: { name: input.name, phone: input.phone, altPhone: input.altPhone, email: input.email } });
      } else if (!customer.email && input.email) {
        customer = await tx.customer.update({ where: { id: customer.id }, data: { email: input.email } });
      }
      if (input.saveAddress && ctx.customerUserId) {
        const count = await tx.customerAddress.count({ where: { customerId: customer.id } });
        await tx.customerAddress.create({ data: { customerId: customer.id, name: input.name, phone: input.phone, altPhone: input.altPhone, district: input.district, area: input.area, address: input.address, instructions: input.instructions, isDefault: count === 0 } });
      }

      // ── pricing (authoritative)
      const priced = await this.pricing.price(input.items, {
        couponCode: input.couponCode,
        district: input.district,
        customerId: customer.id,
        shippingOverride: isStaff ? input.shippingOverride : null,
        extraDiscount: isStaff ? input.extraDiscount : null,
      }, tx);
      const bad = priced.lines.find((l) => !l.purchasable && l.issue !== `Only ${l.available} left` && l.issue !== 'Out of stock');
      if (bad) throw BadRequest(`${bad.productName} (${bad.color} / ${bad.size}) is no longer available`, 'UNAVAILABLE');
      if (input.couponCode && priced.couponError) throw BadRequest(priced.couponError, 'COUPON_INVALID');
      const afterItems = priced.subtotal.minus(priced.itemDiscount);
      if (!isStaff && afterItems.lt(store.minOrderAmount)) throw BadRequest(`Minimum order amount is Tk ${store.minOrderAmount}`);
      if (input.paymentMethod === 'COD' && !isStaff && priced.grandTotal.gt(payCfg.codMaxAmount)) throw BadRequest(`Cash on delivery is available for orders up to Tk ${payCfg.codMaxAmount}. Please pay online.`, 'COD_LIMIT');

      // ── order
      const orderNumber = await nextNumber(tx, env().ORDER_PREFIX);
      const online = ONLINE.includes(input.paymentMethod);
      const order = await tx.order.create({
        data: {
          orderNumber,
          customerId: customer.id,
          channel: ctx.channel,
          status: 'PENDING',
          paymentStatus: online ? 'PENDING' : 'UNPAID',
          paymentMethod: input.paymentMethod,
          shippingName: input.name,
          shippingPhone: input.phone,
          shippingAltPhone: input.altPhone,
          shippingDistrict: input.district,
          shippingArea: input.area,
          shippingAddress: input.address,
          deliveryInstructions: input.instructions,
          subtotal: priced.subtotal,
          discountTotal: priced.itemDiscount,
          couponCode: priced.coupon?.code,
          couponDiscount: priced.coupon?.discount ?? 0,
          shippingCharge: priced.shippingCharge,
          taxTotal: priced.taxTotal,
          grandTotal: priced.grandTotal,
          customerNote: input.note,
          idempotencyKey: input.idempotencyKey,
          trackingToken: randomToken(18),
          assignedToId: null,
          items: {
            create: priced.lines.map((l) => ({
              productId: l.productId,
              variantId: l.variantId,
              productName: l.productName,
              variantLabel: `${l.color} / ${l.size}`,
              sku: l.sku,
              size: l.size,
              color: l.color,
              imageUrl: l.imageUrl,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              unitCost: l.unitCost,
              discount: l.lineDiscount,
              taxAmount: l.taxAmount,
              lineTotal: l.lineTotal,
            })),
          },
        },
        include: { items: true },
      });

      // ── coupon (atomic usage limit)
      if (priced.coupon) {
        const c = await tx.coupon.findUniqueOrThrow({ where: { code: priced.coupon.code } });
        const bumped = await tx.$executeRaw`UPDATE "coupons" SET "usedCount" = "usedCount" + 1 WHERE "id" = ${c.id} AND ("usageLimit" IS NULL OR "usedCount" < "usageLimit")`;
        if (!bumped) throw BadRequest('This coupon has reached its usage limit', 'COUPON_EXHAUSTED');
        await tx.couponRedemption.create({ data: { couponId: c.id, orderId: order.id, customerId: customer.id, amount: priced.coupon.discount } });
      }

      // ── stock reservation (atomic, all-or-nothing)
      const expiresAt = online ? new Date(Date.now() + store.reservationTtlMinutes * 60_000) : null;
      const warehouseId = await this.reserve(tx, order.id, order.items, { preferredWarehouseId: input.warehouseId ?? null, expiresAt, actorId: ctx.staff?.id ?? null, orderNumber });
      await tx.order.update({ where: { id: order.id }, data: { warehouseId } });

      // ── payment record
      if (priced.grandTotal.gt(0)) {
        await tx.payment.create({
          data: { orderId: order.id, method: input.paymentMethod, amount: priced.grandTotal, status: online ? 'INITIATED' : 'PENDING', expiresAt, createdById: ctx.staff?.id },
        });
      } else {
        // Fully discounted order (e.g. exchange replacement) — nothing to collect.
        await tx.order.update({ where: { id: order.id }, data: { paymentStatus: 'PAID' } });
        await tx.stockReservation.updateMany({ where: { orderId: order.id }, data: { expiresAt: null } });
      }
      await tx.orderStatusHistory.create({ data: { orderId: order.id, toStatus: 'PENDING', actorId: ctx.staff?.id ?? ctx.customerUserId ?? null, actorName: ctx.staff?.name ?? 'Customer', note: `Order placed via ${ctx.channel}` } });
      await tx.customer.update({ where: { id: customer.id }, data: { orderCount: { increment: 1 }, lastOrderAt: new Date() } });

      // ── empty the cart
      if (ctx.customerUserId) {
        const cart = await tx.cart.findUnique({ where: { customerId: customer.id } });
        if (cart) await tx.cartItem.deleteMany({ where: { cartId: cart.id, variantId: { in: order.items.map((i) => i.variantId) } } });
      }
      return { ...order, warehouseId };
    }, { timeout: 30_000 });

    await this.cache.bump('catalog');
    void this.afterCreate(result.id).catch((e) => this.log.error(`afterCreate ${result.orderNumber}: ${e.message}`));
    return { order: result, replay: false };
  }

  /**
   * Reserve all lines from ONE warehouse (single-warehouse fulfilment keeps picking simple).
   * Picks the first warehouse (preferred → priority) that can cover every line, then reserves with
   * conditional updates. Any failure aborts the whole transaction.
   */
  async reserve(tx: Tx, orderId: string, items: Array<{ id: string; variantId: string; quantity: number; sku: string }>, o: { preferredWarehouseId: string | null; expiresAt: Date | null; actorId: string | null; orderNumber: string }) {
    const warehouses = await tx.warehouse.findMany({ where: { isActive: true }, orderBy: [{ priority: 'asc' }] });
    if (o.preferredWarehouseId) warehouses.sort((a, b) => (a.id === o.preferredWarehouseId ? -1 : b.id === o.preferredWarehouseId ? 1 : 0));
    const inv = await tx.inventory.findMany({ where: { variantId: { in: items.map((i) => i.variantId) } } });
    const fits = (whId: string) => items.every((it) => {
      const row = inv.find((r) => r.variantId === it.variantId && r.warehouseId === whId);
      return !!row && row.onHand - row.reserved >= it.quantity;
    });
    const wh = warehouses.find((w) => fits(w.id));
    if (!wh) {
      const short = items.find((it) => !warehouses.some((w) => { const r = inv.find((x) => x.variantId === it.variantId && x.warehouseId === w.id); return r && r.onHand - r.reserved >= it.quantity; }));
      const best = short ? Math.max(0, ...inv.filter((r) => r.variantId === short.variantId).map((r) => r.onHand - r.reserved)) : 0;
      throw new DomainError(short ? `Sorry, only ${best} unit(s) of ${short.sku} are available` : 'Items are not available together from a single warehouse', 'INSUFFICIENT_STOCK', 409, { sku: short?.sku, available: best });
    }
    for (const it of items) {
      await this.ledger.reserve(tx, { variantId: it.variantId, warehouseId: wh.id, quantity: it.quantity, reason: `Reserved for order ${o.orderNumber}`, referenceType: 'ORDER', referenceId: orderId, actorId: o.actorId });
      await tx.stockReservation.create({ data: { orderId, orderItemId: it.id, variantId: it.variantId, warehouseId: wh.id, quantity: it.quantity, expiresAt: o.expiresAt } });
    }
    return wh.id;
  }

  private async releaseReservations(tx: Tx, orderId: string, orderNumber: string, reason: string, actorId: string | null, status: 'RELEASED' | 'EXPIRED' = 'RELEASED') {
    const res = await tx.stockReservation.findMany({ where: { orderId, status: 'ACTIVE' } });
    for (const r of res) {
      const claimed = await tx.stockReservation.updateMany({ where: { id: r.id, status: 'ACTIVE' }, data: { status, closedAt: new Date() } });
      if (!claimed.count) continue;
      await this.ledger.release(tx, { variantId: r.variantId, warehouseId: r.warehouseId, quantity: r.quantity, reason: `${reason} (${orderNumber})`, referenceType: 'ORDER', referenceId: orderId, actorId });
    }
    return res.length;
  }

  private async consumeReservations(tx: Tx, orderId: string, orderNumber: string, actorId: string | null) {
    const res = await tx.stockReservation.findMany({ where: { orderId, status: 'ACTIVE' } });
    for (const r of res) {
      const claimed = await tx.stockReservation.updateMany({ where: { id: r.id, status: 'ACTIVE' }, data: { status: 'CONSUMED', closedAt: new Date() } });
      if (!claimed.count) continue;
      await this.ledger.consume(tx, { variantId: r.variantId, warehouseId: r.warehouseId, quantity: r.quantity, reason: `Shipped ${orderNumber}`, referenceType: 'ORDER', referenceId: orderId, actorId });
    }
  }

  private async afterCreate(orderId: string) {
    const o = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { customer: true } });
    await this.notifications.notifyPermission('orders.read', {
      type: 'order.new',
      title: `New order ${o.orderNumber}`,
      body: `${o.shippingName} · Tk ${Number(o.grandTotal).toLocaleString('en-IN')} · ${o.paymentMethod}`,
      link: `/admin/orders/${o.id}`,
      data: { orderId: o.id },
    });
    // Online orders are confirmed to the customer after payment verification.
    if (!ONLINE.includes(o.paymentMethod)) await this.sendOrderPlacedMessages(o.id);
  }

  async sendOrderPlacedMessages(orderId: string) {
    const o = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { customer: true } });
    const n = await this.settings.get('notifications');
    const brand = env().BRAND_NAME;
    const trackUrl = `${env().APP_URL}/track?order=${o.orderNumber}`;
    if (n.smsOnOrderPlaced) await this.messaging.send({ channel: 'SMS', to: o.shippingPhone, template: 'order.placed', body: `${brand}: Thank you! Order ${o.orderNumber} (Tk ${Number(o.grandTotal).toLocaleString('en-IN')}) received. Track: ${trackUrl}` });
    if (n.emailOnOrderPlaced && o.customer.email) await this.messaging.send({ channel: 'EMAIL', to: o.customer.email, template: 'order.placed', subject: `${brand} order ${o.orderNumber} received`, body: `Hi ${o.shippingName},\n\nWe've received your order ${o.orderNumber} for Tk ${Number(o.grandTotal).toLocaleString('en-IN')}.\nTrack it any time: ${trackUrl}\n\n— ${brand}` });
  }

  // ───────────────────────── status workflow ─────────────────────────

  /**
   * The single entry point for order status changes. Serialises on the order row (SELECT … FOR UPDATE),
   * validates against the state machine, applies inventory / payment side-effects and writes history.
   */
  async transition(orderId: string, to: OrderStatus, actor: Actor, note?: string | null, opts: { workflow?: boolean; tx?: Tx; force?: boolean } = {}) {
    const run = async (tx: Tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "orders" WHERE "id" = ${orderId} FOR UPDATE`;
      if (!locked.length) throw NotFound('Order');
      const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, payments: true } });
      if (o.status === to) return o;
      const forcedShip = !!opts.force && to === 'SHIPPED' && PRE_SHIPMENT.includes(o.status) && o.status !== 'PENDING';
      if (!canTransition(o.status, to) && !forcedShip) throw Conflict(`Cannot move order from ${STATUS_LABEL[o.status]} to ${STATUS_LABEL[to]}`, 'INVALID_TRANSITION');
      if (WORKFLOW_ONLY[to] && !opts.workflow) throw BadRequest(WORKFLOW_ONLY[to]!, 'WORKFLOW_ONLY');

      const data: Prisma.OrderUpdateInput = { status: to };
      const now = new Date();
      switch (to) {
        case 'CONFIRMED': {
          if (ONLINE.includes(o.paymentMethod) && o.paymentStatus !== 'PAID' && !opts.force) throw Conflict('Online payment has not been verified yet', 'AWAITING_PAYMENT');
          data.confirmedAt = o.confirmedAt ?? now;
          await tx.stockReservation.updateMany({ where: { orderId, status: 'ACTIVE' }, data: { expiresAt: null } });
          break;
        }
        case 'CANCELLED': {
          data.cancelledAt = now;
          data.cancelReason = note ?? 'Cancelled';
          await this.releaseReservations(tx, orderId, o.orderNumber, 'Order cancelled', actor.id);
          await tx.payment.updateMany({ where: { orderId, status: { in: ['INITIATED', 'PENDING'] } }, data: { status: 'CANCELLED' } });
          if (D(o.paidAmount).minus(o.refundedAmount).gt(0)) {
            const refundNo = await nextNumber(tx, 'RFD', { pad: 5 });
            const paid = o.payments.find((p) => p.status === 'SUCCEEDED');
            await tx.refund.create({ data: { refundNo, orderId, paymentId: paid?.id, amount: D(o.paidAmount).minus(o.refundedAmount), method: paid?.method ?? o.paymentMethod, reason: `Order cancelled: ${note ?? ''}`.trim(), status: 'PENDING' } });
            void this.notifications.notifyPermission('refunds.manage', { type: 'refund.pending', title: `Refund needed for ${o.orderNumber}`, body: `Prepaid order was cancelled`, link: `/admin/finance/refunds` });
          }
          const red = await tx.couponRedemption.findUnique({ where: { orderId } });
          if (red) {
            await tx.couponRedemption.delete({ where: { id: red.id } });
            await tx.$executeRaw`UPDATE "coupons" SET "usedCount" = GREATEST("usedCount" - 1, 0) WHERE "id" = ${red.couponId}`;
          }
          await tx.pickList.updateMany({ where: { orderId, status: { in: ['OPEN', 'IN_PROGRESS'] } }, data: { status: 'CANCELLED' } });
          const activeShipment = await tx.shipment.findFirst({ where: { orderId, status: { in: ['DRAFT', 'BOOKING', 'BOOKED'] } } });
          if (activeShipment) {
            await tx.shipment.update({ where: { id: activeShipment.id }, data: { status: 'CANCELLED', events: { create: { status: 'CANCELLED', source: 'SYSTEM', message: 'Order cancelled' } } } });
            if (!activeShipment.isManual && activeShipment.consignmentId) await this.queue.add('courier.cancel', { shipmentId: activeShipment.id }, { attempts: 3 });
          }
          await tx.customer.update({ where: { id: o.customerId }, data: { cancelledCount: { increment: 1 } } });
          break;
        }
        case 'SHIPPED': {
          if (!PRE_SHIPMENT.includes(o.status)) break;
          const shipment = await tx.shipment.findFirst({ where: { orderId, status: { notIn: ['CANCELLED', 'BOOKING_FAILED', 'RETURNED'] } } });
          if (!shipment && !opts.force) throw Conflict('Book a courier shipment before marking as shipped', 'NO_SHIPMENT');
          await this.consumeReservations(tx, orderId, o.orderNumber, actor.id);
          data.shippedAt = now;
          break;
        }
        case 'DELIVERED': {
          data.deliveredAt = now;
          if (o.paymentMethod === 'COD' && o.paymentStatus !== 'PAID') {
            const due = D(o.grandTotal).minus(o.paidAmount);
            const pay = o.payments.find((p) => p.method === 'COD' && p.status === 'PENDING');
            if (pay) await tx.payment.update({ where: { id: pay.id }, data: { status: 'SUCCEEDED', verifiedAt: now } });
            if (due.gt(0)) await tx.paymentTransaction.create({ data: { orderId, paymentId: pay?.id, type: 'COD_COLLECTION', method: 'COD', amount: due, note: 'Collected by courier on delivery', actorId: actor.id } });
            data.paidAmount = o.grandTotal;
            data.paymentStatus = 'PAID';
            await tx.shipment.updateMany({ where: { orderId, status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] }, codStatus: 'PENDING' }, data: { codStatus: 'COLLECTED', codCollectedAmount: due } });
          }
          const points = Math.floor((Number(o.grandTotal) / 100) * (await this.settings.get('store')).loyaltyPointsPer100);
          await tx.customer.update({ where: { id: o.customerId }, data: { deliveredCount: { increment: 1 }, totalSpent: { increment: o.grandTotal }, ...(points > 0 ? { loyaltyPoints: { increment: points } } : {}) } });
          if (points > 0) await tx.loyaltyTransaction.upsert({ where: { orderId_reason: { orderId, reason: 'order.delivered' } }, create: { customerId: o.customerId, orderId, points, reason: 'order.delivered' }, update: {} });
          for (const it of o.items) await tx.product.update({ where: { id: it.productId }, data: { soldCount: { increment: it.quantity } } });
          break;
        }
        case 'RETURNED': {
          // Return-to-origin of an undelivered parcel: goods come back through the Returns flow for inspection.
          if (['SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED'].includes(o.status)) {
            await tx.payment.updateMany({ where: { orderId, method: 'COD', status: 'PENDING' }, data: { status: 'FAILED' } });
            await tx.shipment.updateMany({ where: { orderId, codStatus: 'PENDING' }, data: { codStatus: 'NOT_APPLICABLE' } });
            const exists = await tx.returnRequest.findFirst({ where: { orderId, reason: { startsWith: 'Undelivered' } } });
            if (!exists) {
              const returnNo = await nextNumber(tx, 'RET', { pad: 5 });
              await tx.returnRequest.create({
                data: {
                  returnNo, orderId, customerId: o.customerId, type: 'RETURN', status: 'APPROVED', approvedAt: now,
                  reason: `Undelivered — returned to sender${note ? `: ${note}` : ''}`,
                  items: { create: o.items.map((i) => ({ orderItemId: i.id, variantId: i.variantId, quantity: i.quantity, reason: 'RTO' })) },
                },
              });
            }
            if (o.paymentStatus === 'UNPAID') data.paymentStatus = 'FAILED';
          }
          await tx.customer.update({ where: { id: o.customerId }, data: { returnedCount: { increment: 1 } } });
          data.closedAt = now;
          break;
        }
        case 'DELIVERY_FAILED': {
          void this.notifications.notifyPermission('shipments.manage', { type: 'delivery.failed', title: `Delivery failed: ${o.orderNumber}`, body: note ?? undefined, link: `/admin/orders/${o.id}` });
          break;
        }
      }

      const updated = await tx.order.update({ where: { id: orderId }, data });
      await tx.orderStatusHistory.create({ data: { orderId, fromStatus: o.status, toStatus: to, actorId: actor.id, actorName: actor.name, note: note ?? null } });
      return updated;
    };

    const result = opts.tx ? await run(opts.tx) : await this.prisma.tx(run, { timeout: 30_000 });
    if (!opts.tx) void this.afterTransition(orderId, to).catch((e) => this.log.warn(e.message));
    if (to === 'CANCELLED' || to === 'SHIPPED') await this.cache.bump('catalog');
    return result;
  }

  async afterTransition(orderId: string, to: OrderStatus) {
    const n = await this.settings.get('notifications');
    const o = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { shipments: { where: { status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, include: { provider: true } } } });
    const brand = env().BRAND_NAME;
    if (to === 'CONFIRMED') await this.messaging.send({ channel: 'SMS', to: o.shippingPhone, template: 'order.confirmed', body: `${brand}: Your order ${o.orderNumber} is confirmed and being prepared.` });
    if (to === 'SHIPPED' && n.smsOnShipped) {
      const s = o.shipments[0];
      await this.messaging.send({ channel: 'SMS', to: o.shippingPhone, template: 'order.shipped', body: `${brand}: Order ${o.orderNumber} has been handed to ${s?.provider.name ?? 'our courier'}${s?.trackingCode ? ` (tracking ${s.trackingCode})` : ''}. Track: ${env().APP_URL}/track?order=${o.orderNumber}` });
    }
    if (to === 'DELIVERED' && n.smsOnDelivered) await this.messaging.send({ channel: 'SMS', to: o.shippingPhone, template: 'order.delivered', body: `${brand}: Order ${o.orderNumber} delivered. Thank you for shopping with us!` });
    if (to === 'CANCELLED') await this.messaging.send({ channel: 'SMS', to: o.shippingPhone, template: 'order.cancelled', body: `${brand}: Order ${o.orderNumber} has been cancelled. Contact us if you have questions.` });
  }

  /**
   * Walks an order forward to a courier-reported status, inserting the intermediate SHIPPED step
   * (which deducts stock) when a courier jumps straight from pickup to e.g. DELIVERED.
   */
  async advanceFromCourier(orderId: string, target: OrderStatus, note: string) {
    const o = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!o || o.status === target || ['CANCELLED', 'REFUNDED', 'RETURNED', 'PARTIALLY_RETURNED'].includes(o.status)) return;
    if (o.status === 'DELIVERED' && target !== 'RETURNED') return;
    if (PRE_SHIPMENT.includes(o.status)) {
      if (o.status === 'PENDING') {
        this.log.warn(`Courier update for unconfirmed order ${o.orderNumber} ignored`);
        return;
      }
      await this.transition(orderId, 'SHIPPED', SYSTEM, `Courier: ${note}`, { workflow: true, force: true });
      if (target === 'SHIPPED') return;
    }
    const cur = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    if (cur.status !== target && canTransition(cur.status, target)) await this.transition(orderId, target, SYSTEM, note, { workflow: true, force: true });
  }

  // ───────────────────────── queries ─────────────────────────

  where(q: OrderListQuery): Prisma.OrderWhereInput {
    const csv = (s?: string) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : undefined);
    const w: Prisma.OrderWhereInput = {};
    const st = csv(q.status);
    if (st?.length) w.status = { in: st as OrderStatus[] };
    const ps = csv(q.paymentStatus);
    if (ps?.length) w.paymentStatus = { in: ps as never };
    const pm = csv(q.paymentMethod);
    if (pm?.length) w.paymentMethod = { in: pm as never };
    const ch = csv(q.channel);
    if (ch?.length) w.channel = { in: ch as never };
    if (q.assignedToId) w.assignedToId = q.assignedToId === 'unassigned' ? null : q.assignedToId;
    if (q.warehouseId) w.warehouseId = q.warehouseId;
    if (q.customerId) w.customerId = q.customerId;
    if (q.from || q.to) w.createdAt = { gte: q.from, lte: q.to ? new Date(new Date(q.to).setHours(23, 59, 59, 999)) : undefined };
    if (q.q) {
      const digits = q.q.replace(/\D/g, '');
      w.OR = [
        { orderNumber: { contains: q.q.toUpperCase() } },
        { shippingName: { contains: q.q, mode: 'insensitive' } },
        ...(digits.length >= 4 ? [{ shippingPhone: { contains: digits.replace(/^880?/, '0').replace(/^00/, '0') } }] : []),
        { shipments: { some: { OR: [{ trackingCode: q.q }, { consignmentId: q.q }] } } },
      ];
    }
    return w;
  }

  async list(q: OrderListQuery) {
    const where = this.where(q);
    const [items, total, counts] = await Promise.all([
      this.prisma.order.findMany({
        where,
        orderBy: { [q.sort]: q.order },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: { _count: { select: { items: true } }, shipments: { where: { status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, select: { status: true, trackingCode: true, provider: { select: { name: true } } }, take: 1 } },
      }),
      this.prisma.order.count({ where }),
      this.prisma.order.groupBy({ by: ['status'], _count: true, where: { ...where, status: undefined } }),
    ]);
    const staffIds = [...new Set(items.map((i) => i.assignedToId).filter(Boolean))] as string[];
    const staff = await this.prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } });
    return {
      ...paged(items.map((o) => ({ ...o, assignedTo: staff.find((s) => s.id === o.assignedToId) ?? null })), total, q),
      statusCounts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
    };
  }

  async detail(id: string) {
    const o = await this.prisma.order.findFirst({
      where: { OR: [{ id }, { orderNumber: id.toUpperCase() }] },
      include: {
        customer: true,
        items: { include: { variant: { select: { id: true, sku: true, locations: { where: { isPrimary: true }, include: { bin: { select: { label: true } } } } } } } },
        history: { orderBy: { createdAt: 'asc' } },
        notes: { orderBy: { createdAt: 'desc' } },
        payments: { orderBy: { createdAt: 'desc' } },
        transactions: { orderBy: { createdAt: 'desc' } },
        shipments: { orderBy: { createdAt: 'desc' }, include: { provider: { select: { code: true, name: true, trackingUrl: true } }, events: { orderBy: { occurredAt: 'desc' } } } },
        pickLists: { orderBy: { createdAt: 'desc' }, include: { items: true } },
        packing: true,
        refunds: { orderBy: { createdAt: 'desc' } },
        returns: { orderBy: { createdAt: 'desc' }, select: { id: true, returnNo: true, status: true, type: true } },
        reservations: { include: { warehouse: { select: { code: true } } } },
        warehouse: { select: { id: true, code: true, name: true } },
      },
    });
    if (!o) throw NotFound('Order');
    const assignedTo = o.assignedToId ? await this.prisma.user.findUnique({ where: { id: o.assignedToId }, select: { id: true, name: true } }) : null;
    const customerStats = await this.prisma.order.groupBy({ by: ['status'], where: { customerId: o.customerId }, _count: true });
    return { ...o, assignedTo, customerStats: Object.fromEntries(customerStats.map((c) => [c.status, c._count])) };
  }

  async assign(orderIds: string[], staffUserId: string | null, actor: AuthUser) {
    if (staffUserId) {
      const u = await this.prisma.user.findFirst({ where: { id: staffUserId, type: 'STAFF', status: 'ACTIVE' } });
      if (!u) throw BadRequest('Staff member not found');
    }
    const r = await this.prisma.order.updateMany({ where: { id: { in: orderIds } }, data: { assignedToId: staffUserId } });
    for (const id of orderIds) await this.prisma.orderNote.create({ data: { orderId: id, type: 'INTERNAL', body: staffUserId ? `Assigned to staff` : 'Unassigned', authorId: actor.id, authorName: actor.name } });
    if (staffUserId) await this.notifications.notifyUser(staffUserId, { type: 'order.assigned', title: `${orderIds.length} order(s) assigned to you`, link: orderIds.length === 1 ? `/admin/orders/${orderIds[0]}` : '/admin/orders?assignedToId=' + staffUserId });
    return { updated: r.count };
  }

  addNote(orderId: string, type: 'INTERNAL' | 'CUSTOMER', body: string, actor: AuthUser) {
    return this.prisma.orderNote.create({ data: { orderId, type, body, authorId: actor.id, authorName: actor.name } });
  }

  async updateShipping(orderId: string, input: { name: string; phone: string; altPhone?: string | null; district: string; area: string; address: string; instructions?: string | null }, actor: AuthUser) {
    const o = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    if (!PRE_SHIPMENT.includes(o.status)) throw Conflict('Address can only be changed before shipping', 'INVALID_STATE');
    const active = await this.prisma.shipment.count({ where: { orderId, status: { in: ['BOOKING', 'BOOKED'] } } });
    if (active) throw Conflict('Cancel the courier booking before changing the address', 'SHIPMENT_BOOKED');
    const updated = await this.prisma.order.update({ where: { id: orderId }, data: { shippingName: input.name, shippingPhone: input.phone, shippingAltPhone: input.altPhone, shippingDistrict: input.district, shippingArea: input.area, shippingAddress: input.address, deliveryInstructions: input.instructions } });
    await this.audit.log({ actorId: actor.id, action: 'order.address_update', entityType: 'Order', entityId: orderId, before: { phone: o.shippingPhone, address: o.shippingAddress }, after: { phone: input.phone, address: input.address } });
    return updated;
  }

  async bulkTransition(ids: string[], to: OrderStatus, actor: AuthUser, note?: string) {
    const results: Array<{ id: string; ok: boolean; message?: string }> = [];
    for (const id of ids) {
      try {
        await this.transition(id, to, actorOf(actor), note);
        results.push({ id, ok: true });
      } catch (e) {
        results.push({ id, ok: false, message: (e as Error).message });
      }
    }
    return { succeeded: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  /** Expire unpaid online orders whose reservation window passed. Called by the scheduler. */
  async expireUnpaid() {
    const due = await this.prisma.stockReservation.findMany({ where: { status: 'ACTIVE', expiresAt: { lt: new Date() } }, select: { orderId: true }, distinct: ['orderId'], take: 200 });
    let n = 0;
    for (const { orderId } of due) {
      try {
        const o = await this.prisma.order.findUnique({ where: { id: orderId } });
        if (!o || o.paymentStatus === 'PAID') {
          await this.prisma.stockReservation.updateMany({ where: { orderId, status: 'ACTIVE' }, data: { expiresAt: null } });
          continue;
        }
        await this.prisma.tx(async (tx) => {
          await tx.payment.updateMany({ where: { orderId, status: { in: ['INITIATED', 'PENDING'] } }, data: { status: 'EXPIRED' } });
          await tx.order.update({ where: { id: orderId }, data: { paymentStatus: 'FAILED' } });
          await this.transition(orderId, 'CANCELLED', SYSTEM, 'Payment not completed in time — reservation released', { tx });
        });
        await this.cache.bump('catalog');
        n++;
      } catch (e) {
        this.log.warn(`expire ${orderId}: ${(e as Error).message}`);
      }
    }
    return n;
  }

  static money(v: Prisma.Decimal.Value) {
    return r2(D(v));
  }

  static zero = ZERO;
}
