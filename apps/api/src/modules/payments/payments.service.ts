import { Injectable, Logger } from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators';
import { BadRequest, Conflict, DomainError, NotFound } from '../../common/utils/errors';
import { nextNumber } from '../../common/utils/misc';
import { D, ZERO } from '../../common/utils/money';
import { paged } from '../../common/utils/pagination';
import { env } from '../../config/env';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrdersService, SYSTEM, actorOf } from '../orders/orders.service';
import { SettingsService } from '../settings/settings.service';
import { BkashGateway, NagadGateway, SslCommerzGateway, VerifyResult } from './gateways';

export const ManualPaymentInput = z.object({
  method: z.enum(['BKASH', 'NAGAD', 'CARD', 'BANK_TRANSFER', 'MANUAL', 'COD']),
  amount: z.coerce.number().positive().max(10_000_000),
  reference: z.string().trim().min(3, 'Enter the transaction / reference id').max(80),
  note: z.string().max(300).optional(),
});

export const RefundInput = z.object({
  amount: z.coerce.number().positive(),
  reason: z.string().trim().min(3).max(300),
  method: z.enum(['BKASH', 'NAGAD', 'CARD', 'BANK_TRANSFER', 'MANUAL', 'COD']).optional(),
  returnId: z.string().optional(),
});

export const ProcessRefundInput = z.object({
  mode: z.enum(['gateway', 'manual']),
  reference: z.string().trim().max(80).optional(),
});

/**
 * Payment rules:
 *  - An online payment is marked SUCCEEDED only after server-to-server verification with the gateway
 *    (bKash execute/query, Nagad verify, SSLCommerz validation API) AND the verified amount equals the expected amount.
 *  - Browser redirects carry no authority on their own; they only trigger verification.
 *  - gatewayPaymentId / gatewayTrxId are UNIQUE, so the same gateway transaction can never be applied twice.
 */
@Injectable()
export class PaymentsService {
  private readonly log = new Logger('Payments');
  readonly bkash = new BkashGateway();
  readonly nagad = new NagadGateway();
  readonly ssl = new SslCommerzGateway();

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly settings: SettingsService,
  ) {}

  async enabledMethods() {
    const s = await this.settings.get('payments');
    return [
      { code: 'COD', label: 'Cash on Delivery', enabled: s.cod, maxAmount: s.codMaxAmount },
      { code: 'BKASH', label: 'bKash', enabled: s.bkash && this.bkash.configured() },
      { code: 'NAGAD', label: 'Nagad', enabled: s.nagad && this.nagad.configured() },
      { code: 'CARD', label: 'Card / Net banking (SSLCommerz)', enabled: s.card && this.ssl.configured() },
    ];
  }

  gatewayStatus() {
    return { bkash: this.bkash.configured(), nagad: this.nagad.configured(), card: this.ssl.configured() };
  }

  /** Start (or restart) an online payment for an order. Returns the gateway redirect URL. */
  async initiate(orderId: string, ip: string) {
    const o = await this.prisma.order.findUnique({ where: { id: orderId }, include: { customer: true, items: true } });
    if (!o) throw NotFound('Order');
    if (!['BKASH', 'NAGAD', 'CARD'].includes(o.paymentMethod)) throw BadRequest('This order does not use online payment');
    if (o.paymentStatus === 'PAID') throw Conflict('Order is already paid', 'ALREADY_PAID');
    if (o.status === 'CANCELLED') throw Conflict('Order was cancelled (payment window expired). Please place a new order.', 'ORDER_CANCELLED');
    const amount = D(o.grandTotal).minus(o.paidAmount).toFixed(2);
    const api = env().API_PUBLIC_URL.replace(/\/$/, '');

    // Expire earlier unfinished attempts so only one is live.
    await this.prisma.payment.updateMany({ where: { orderId, status: { in: ['INITIATED', 'PENDING'] }, gatewayPaymentId: { not: null } }, data: { status: 'CANCELLED' } });
    const attempt = await this.prisma.payment.findFirst({ where: { orderId, status: 'INITIATED', gatewayPaymentId: null } }) ?? (await this.prisma.payment.create({ data: { orderId, method: o.paymentMethod, amount, status: 'INITIATED' } }));

    try {
      let r;
      if (o.paymentMethod === 'BKASH') {
        if (!this.bkash.configured()) throw new DomainError('bKash is not configured', 'GATEWAY_NOT_CONFIGURED', 503);
        r = await this.bkash.create({ amount, invoice: o.orderNumber, payerReference: o.shippingPhone, callbackURL: `${api}/v1/payments/bkash/callback?p=${attempt.id}` });
      } else if (o.paymentMethod === 'NAGAD') {
        if (!this.nagad.configured()) throw new DomainError('Nagad is not configured', 'GATEWAY_NOT_CONFIGURED', 503);
        // Nagad requires a unique alphanumeric order id per attempt.
        r = await this.nagad.create({ amount, orderId: `${o.orderNumber.replace(/[^A-Z0-9]/gi, '')}${attempt.id.slice(-6)}`, callbackURL: `${api}/v1/payments/nagad/callback?p=${attempt.id}`, ip });
      } else {
        if (!this.ssl.configured()) throw new DomainError('Card payments are not configured', 'GATEWAY_NOT_CONFIGURED', 503);
        r = await this.ssl.create({
          amount,
          tranId: attempt.id,
          successUrl: `${api}/v1/payments/sslcommerz/return?p=${attempt.id}`,
          failUrl: `${api}/v1/payments/sslcommerz/return?p=${attempt.id}`,
          cancelUrl: `${api}/v1/payments/sslcommerz/return?p=${attempt.id}`,
          ipnUrl: `${api}/v1/payments/sslcommerz/ipn`,
          customer: { name: o.shippingName, email: o.customer.email, phone: o.shippingPhone, address: o.shippingAddress, city: o.shippingDistrict },
          productName: o.items.map((i) => i.productName).join(', '),
          items: o.items.reduce((a, i) => a + i.quantity, 0),
        });
      }
      await this.prisma.payment.update({ where: { id: attempt.id }, data: { status: 'PENDING', gatewayPaymentId: r.gatewayPaymentId ?? null, amount, rawResponse: r.raw as Prisma.InputJsonValue } });
      return { redirectUrl: r.redirectUrl, paymentId: attempt.id };
    } catch (e) {
      await this.prisma.payment.update({ where: { id: attempt.id }, data: { status: 'FAILED', rawResponse: { error: (e as Error).message } } });
      this.log.error(`Payment init failed for ${o.orderNumber}: ${(e as Error).message}`);
      throw e instanceof DomainError ? e : new DomainError('Could not start the payment. Please try again or choose another method.', 'GATEWAY_ERROR', 502);
    }
  }

  /** Records a verified gateway result exactly once. */
  async settleVerified(paymentId: string, v: VerifyResult) {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
    if (!p) throw NotFound('Payment');
    if (p.status === 'SUCCEEDED') return { order: p.order, status: 'already' as const };
    const expected = D(p.amount);
    if (!v.success) {
      await this.prisma.payment.update({ where: { id: p.id }, data: { status: 'FAILED', rawResponse: v.raw as Prisma.InputJsonValue } });
      await this.notifications.notifyPermission('payments.read', { type: 'payment.failed', title: `Payment failed: ${p.order.orderNumber}`, body: `${p.method} · ${v.status}`, link: `/admin/orders/${p.orderId}` });
      return { order: p.order, status: 'failed' as const };
    }
    if (!D(v.amount).equals(expected)) {
      await this.prisma.payment.update({ where: { id: p.id }, data: { status: 'FAILED', rawResponse: { mismatch: true, verified: v.raw } as Prisma.InputJsonValue } });
      await this.notifications.notifyPermission('payments.manage', { type: 'payment.mismatch', title: `Payment amount mismatch: ${p.order.orderNumber}`, body: `Expected ${expected.toFixed(2)}, gateway reported ${v.amount}`, link: `/admin/orders/${p.orderId}` });
      return { order: p.order, status: 'failed' as const };
    }
    const order = await this.prisma.tx(async (tx) => {
      const claimed = await tx.payment.updateMany({ where: { id: p.id, status: { not: 'SUCCEEDED' } }, data: { status: 'SUCCEEDED', verifiedAt: new Date(), gatewayTrxId: v.trxId, gatewayFee: v.fee ?? 0, rawResponse: v.raw as Prisma.InputJsonValue } });
      if (!claimed.count) return tx.order.findUniqueOrThrow({ where: { id: p.orderId } });
      await tx.paymentTransaction.create({ data: { orderId: p.orderId, paymentId: p.id, type: 'CHARGE', method: p.method, amount: expected, reference: v.trxId } });
      if (v.fee) await tx.paymentTransaction.create({ data: { orderId: p.orderId, paymentId: p.id, type: 'GATEWAY_FEE', method: p.method, amount: D(v.fee).negated(), reference: v.trxId } });
      const paid = D(p.order.paidAmount).plus(expected);
      const o = await tx.order.update({ where: { id: p.orderId }, data: { paidAmount: paid, paymentStatus: paid.gte(p.order.grandTotal) ? 'PAID' : 'PARTIALLY_PAID' } });
      await tx.stockReservation.updateMany({ where: { orderId: p.orderId, status: 'ACTIVE' }, data: { expiresAt: null } });
      return o;
    });
    // Late success after the order was auto-cancelled: the money is real, so flag it for refund.
    if (order.status === 'CANCELLED') {
      await this.createRefund(order.id, { amount: Number(expected), reason: 'Payment received after order was cancelled (timeout)', method: p.method }, null);
      return { order, status: 'late' as const };
    }
    await this.notifications.notifyPermission('payments.read', { type: 'payment.success', title: `Payment received: ${order.orderNumber}`, body: `${p.method} · Tk ${expected.toFixed(2)} · ${v.trxId ?? ''}`, link: `/admin/orders/${order.id}` });
    const store = await this.settings.get('store');
    if (store.autoConfirmPrepaid && order.status === 'PENDING' && order.paymentStatus === 'PAID') {
      await this.orders.transition(order.id, 'CONFIRMED', SYSTEM, 'Auto-confirmed after verified online payment').catch((e) => this.log.warn(e.message));
    }
    await this.orders.sendOrderPlacedMessages(order.id).catch(() => undefined);
    return { order, status: 'paid' as const };
  }

  async handleBkashCallback(paymentId: string, paymentID: string, status: string) {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
    if (!p || p.gatewayPaymentId !== paymentID) throw NotFound('Payment');
    if (status !== 'success') {
      await this.prisma.payment.updateMany({ where: { id: p.id, status: { in: ['INITIATED', 'PENDING'] } }, data: { status: status === 'cancel' ? 'CANCELLED' : 'FAILED' } });
      return { order: p.order, status: 'failed' as const };
    }
    return this.settleVerified(p.id, await this.bkash.execute(paymentID));
  }

  async handleNagadCallback(paymentId: string, paymentRefId: string) {
    const p = await this.prisma.payment.findUnique({ where: { id: paymentId }, include: { order: true } });
    if (!p || p.gatewayPaymentId !== paymentRefId) throw NotFound('Payment');
    return this.settleVerified(p.id, await this.nagad.verify(paymentRefId));
  }

  async handleSslcommerz(valId: string | undefined, tranId: string | undefined) {
    const p = tranId ? await this.prisma.payment.findUnique({ where: { id: tranId }, include: { order: true } }) : null;
    if (!p) throw NotFound('Payment');
    if (!valId) {
      await this.prisma.payment.updateMany({ where: { id: p.id, status: { in: ['INITIATED', 'PENDING'] } }, data: { status: 'FAILED' } });
      return { order: p.order, status: 'failed' as const };
    }
    const v = await this.ssl.validate(valId);
    if (v.tranId !== p.id) return { order: p.order, status: 'failed' as const };
    return this.settleVerified(p.id, v);
  }

  /** Re-check a pending gateway payment (e.g. customer closed the tab before the redirect). */
  async reverify(paymentId: string) {
    const p = await this.prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    if (!p.gatewayPaymentId) throw BadRequest('No gateway reference for this attempt');
    if (p.method === 'BKASH') {
      const q = await this.bkash.query(p.gatewayPaymentId);
      return this.settleVerified(p.id, { success: q.transactionStatus === 'Completed', amount: Number(q.amount ?? 0), trxId: q.trxID, status: q.transactionStatus ?? 'unknown', raw: q });
    }
    if (p.method === 'NAGAD') return this.settleVerified(p.id, await this.nagad.verify(p.gatewayPaymentId));
    throw BadRequest('Re-verification for card payments happens through the SSLCommerz IPN');
  }

  // ───── manual payments (bank transfer, bKash personal, etc.) ─────

  async recordManual(orderId: string, input: z.infer<typeof ManualPaymentInput>, user: AuthUser) {
    const o = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const due = D(o.grandTotal).minus(o.paidAmount);
    if (due.lte(0)) throw Conflict('Order is already fully paid', 'ALREADY_PAID');
    if (D(input.amount).gt(due)) throw BadRequest(`Amount exceeds the outstanding balance (Tk ${due.toFixed(2)})`);
    const dup = await this.prisma.payment.findFirst({ where: { reference: input.reference, method: input.method as PaymentMethod, status: 'SUCCEEDED' } });
    if (dup) throw Conflict('This reference has already been recorded', 'DUPLICATE_PAYMENT');
    const r = await this.prisma.tx(async (tx) => {
      const pay = await tx.payment.create({ data: { orderId, method: input.method as PaymentMethod, amount: input.amount, status: 'SUCCEEDED', reference: input.reference, verifiedAt: new Date(), createdById: user.id, rawResponse: { manual: true, note: input.note ?? null } } });
      await tx.paymentTransaction.create({ data: { orderId, paymentId: pay.id, type: 'CHARGE', method: input.method as PaymentMethod, amount: input.amount, reference: input.reference, note: input.note, actorId: user.id } });
      const paid = D(o.paidAmount).plus(input.amount);
      await tx.order.update({ where: { id: orderId }, data: { paidAmount: paid, paymentStatus: paid.gte(o.grandTotal) ? 'PAID' : 'PARTIALLY_PAID' } });
      if (paid.gte(o.grandTotal)) await tx.stockReservation.updateMany({ where: { orderId, status: 'ACTIVE' }, data: { expiresAt: null } });
      await this.audit.log({ actorId: user.id, action: 'payment.manual', entityType: 'Order', entityId: orderId, summary: `${input.method} ${input.amount} ref ${input.reference}` }, tx);
      return pay;
    });
    return r;
  }

  // ───── refunds ─────

  async createRefund(orderId: string, input: z.infer<typeof RefundInput>, user: AuthUser | null) {
    return this.prisma.tx(async (tx) => {
      const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { payments: { where: { status: 'SUCCEEDED' }, orderBy: { createdAt: 'desc' } } } });
      const pending = await tx.refund.aggregate({ where: { orderId, status: 'PENDING' }, _sum: { amount: true } });
      const refundable = D(o.paidAmount).minus(o.refundedAmount).minus(pending._sum.amount ?? ZERO);
      if (D(input.amount).gt(refundable)) throw BadRequest(`Refund exceeds refundable amount (Tk ${refundable.toFixed(2)})`, 'REFUND_TOO_LARGE');
      const pay = o.payments[0];
      const refundNo = await nextNumber(tx, 'RFD', { pad: 5 });
      const r = await tx.refund.create({ data: { refundNo, orderId, returnId: input.returnId, paymentId: pay?.id, amount: input.amount, method: input.method ?? pay?.method ?? o.paymentMethod, reason: input.reason } });
      if (user) await this.audit.log({ actorId: user.id, action: 'refund.create', entityType: 'Refund', entityId: r.id, summary: `${o.orderNumber} Tk ${input.amount}` }, tx);
      return r;
    });
  }

  /**
   * Process a pending refund. `gateway` mode calls the bKash / SSLCommerz refund API for the original payment;
   * `manual` mode records a refund made outside the system (bank transfer, bKash send-money, cash) with a reference.
   */
  async processRefund(refundId: string, input: z.infer<typeof ProcessRefundInput>, user: AuthUser) {
    const r = await this.prisma.refund.findUnique({ where: { id: refundId }, include: { payment: true, order: true } });
    if (!r) throw NotFound('Refund');
    if (r.status !== 'PENDING') throw Conflict('Refund already processed', 'INVALID_STATE');
    let reference = input.reference;
    if (input.mode === 'gateway') {
      const p = r.payment;
      if (!p?.gatewayTrxId) throw BadRequest('Original payment has no gateway transaction — use manual refund');
      try {
        if (p.method === 'BKASH') reference = await this.bkash.refund({ paymentID: p.gatewayPaymentId!, trxID: p.gatewayTrxId, amount: D(r.amount).toFixed(2), reason: r.reason, sku: r.order.orderNumber });
        else if (p.method === 'CARD') reference = await this.ssl.refund({ bankTranId: p.gatewayTrxId, amount: D(r.amount).toFixed(2), remarks: r.reason });
        else throw BadRequest('Gateway refunds are supported for bKash and card payments — use manual refund for this method');
      } catch (e) {
        await this.prisma.refund.update({ where: { id: r.id }, data: { status: 'FAILED', reference: (e as Error).message.slice(0, 80) } });
        throw new DomainError(`Gateway refund failed: ${(e as Error).message}`, 'REFUND_FAILED', 502);
      }
    } else if (!reference) throw BadRequest('Enter the refund transaction reference');

    return this.prisma.tx(async (tx) => {
      const claimed = await tx.refund.updateMany({ where: { id: r.id, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'PROCESSED', processedAt: new Date(), processedById: user.id, reference } });
      if (!claimed.count) throw Conflict('Refund already processed', 'INVALID_STATE');
      await tx.paymentTransaction.create({ data: { orderId: r.orderId, paymentId: r.paymentId, type: 'REFUND', method: r.method, amount: D(r.amount).negated(), reference, note: r.reason, actorId: user.id } });
      const o = await tx.order.findUniqueOrThrow({ where: { id: r.orderId } });
      const refunded = D(o.refundedAmount).plus(r.amount);
      const full = refunded.gte(o.paidAmount);
      await tx.order.update({ where: { id: o.id }, data: { refundedAmount: refunded, paymentStatus: full ? 'REFUNDED' : 'PARTIALLY_REFUNDED' } });
      if (full && ['DELIVERED', 'RETURNED', 'PARTIALLY_RETURNED'].includes(o.status)) {
        await this.orders.transition(o.id, 'REFUNDED', actorOf(user), `Refund ${r.refundNo}`, { tx, workflow: true }).catch(() => undefined);
      }
      await this.audit.log({ actorId: user.id, action: 'refund.process', entityType: 'Refund', entityId: r.id, summary: `${r.refundNo} ${input.mode} ${reference}` }, tx);
      return tx.refund.findUniqueOrThrow({ where: { id: r.id } });
    });
  }

  async cancelRefund(refundId: string, user: AuthUser) {
    const c = await this.prisma.refund.updateMany({ where: { id: refundId, status: { in: ['PENDING', 'FAILED'] } }, data: { status: 'CANCELLED', processedById: user.id } });
    if (!c.count) throw Conflict('Only pending refunds can be cancelled', 'INVALID_STATE');
    return { ok: true };
  }

  async refunds(q: { page: number; pageSize: number; status?: string }) {
    const where: Prisma.RefundWhereInput = q.status ? { status: q.status as never } : {};
    const [items, total] = await Promise.all([
      this.prisma.refund.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { order: { select: { id: true, orderNumber: true, shippingName: true, shippingPhone: true } }, payment: { select: { method: true, gatewayTrxId: true } } } }),
      this.prisma.refund.count({ where }),
    ]);
    return paged(items, total, q);
  }

  async transactions(q: { page: number; pageSize: number; type?: string; method?: string; from?: Date; to?: Date; q?: string }) {
    const where: Prisma.PaymentTransactionWhereInput = {
      ...(q.type ? { type: q.type as never } : {}),
      ...(q.method ? { method: q.method as never } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to ? new Date(new Date(q.to).setHours(23, 59, 59, 999)) : undefined } } : {}),
      ...(q.q ? { OR: [{ reference: { contains: q.q } }, { order: { orderNumber: { contains: q.q.toUpperCase() } } }] } : {}),
    };
    const [items, total, totals] = await Promise.all([
      this.prisma.paymentTransaction.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { order: { select: { id: true, orderNumber: true } } } }),
      this.prisma.paymentTransaction.count({ where }),
      this.prisma.paymentTransaction.groupBy({ by: ['type'], where, _sum: { amount: true } }),
    ]);
    return { ...paged(items, total, q), totals: Object.fromEntries(totals.map((t) => [t.type, Number(t._sum.amount ?? 0)])) };
  }

  /** Online payments stuck in PENDING (customer abandoned or callback missed). */
  pendingOnline() {
    return this.prisma.payment.findMany({ where: { status: 'PENDING', method: { in: ['BKASH', 'NAGAD', 'CARD'] } }, orderBy: { createdAt: 'desc' }, take: 100, include: { order: { select: { id: true, orderNumber: true, status: true, shippingName: true } } } });
  }
}
