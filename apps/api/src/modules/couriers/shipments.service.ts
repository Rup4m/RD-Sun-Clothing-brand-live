import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { OrderStatus, Prisma, Shipment, ShipmentStatus } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators';
import { BadRequest, Conflict, NotFound } from '../../common/utils/errors';
import { nextNumber, sha256 } from '../../common/utils/misc';
import { D, ZERO, sum } from '../../common/utils/money';
import { paged } from '../../common/utils/pagination';
import { AuditService } from '../audit/audit.service';
import { QueueService } from '../jobs/queue.service';
import { NotificationsService } from '../notifications/notifications.service';
import { OrdersService } from '../orders/orders.service';
import { CourierProvider, CourierRejectedError, CourierUnavailableError } from './providers/courier-provider';
import { PathaoProvider } from './providers/pathao.provider';
import { ManualProvider, RedxProvider } from './providers/redx.provider';
import { SteadfastProvider } from './providers/steadfast.provider';

export const BookInput = z.object({
  providerCode: z.string().min(2),
  weightGrams: z.coerce.number().int().min(50).max(50000).optional(),
  lengthCm: z.coerce.number().int().min(1).max(300).optional(),
  widthCm: z.coerce.number().int().min(1).max(300).optional(),
  heightCm: z.coerce.number().int().min(1).max(300).optional(),
  note: z.string().max(200).optional(),
  options: z.record(z.union([z.string(), z.number()])).optional(),
});

export const ManualShipmentInput = z.object({
  providerCode: z.string().min(2),
  consignmentId: z.string().trim().min(2).max(60),
  trackingCode: z.string().trim().max(60).optional(),
  deliveryFee: z.coerce.number().min(0).max(5000).default(0),
  codFee: z.coerce.number().min(0).max(5000).default(0),
  note: z.string().max(200).optional(),
});

export const ShipmentQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(60).optional(),
  status: z.string().optional(),
  providerId: z.string().optional(),
  codStatus: z.enum(['NOT_APPLICABLE', 'PENDING', 'COLLECTED', 'SETTLED']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

const TERMINAL: ShipmentStatus[] = ['DELIVERED', 'PARTIAL_DELIVERED', 'RETURNED', 'CANCELLED'];
const ACTIVE: ShipmentStatus[] = ['BOOKED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERY_FAILED', 'RETURNING'];
const TO_ORDER: Partial<Record<ShipmentStatus, OrderStatus>> = {
  PICKED_UP: 'SHIPPED',
  IN_TRANSIT: 'IN_TRANSIT',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  DELIVERED: 'DELIVERED',
  PARTIAL_DELIVERED: 'DELIVERED',
  DELIVERY_FAILED: 'DELIVERY_FAILED',
  RETURNED: 'RETURNED',
};
const BOOKABLE: OrderStatus[] = ['CONFIRMED', 'PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP'];

@Injectable()
export class ShipmentsService implements OnModuleInit {
  private readonly log = new Logger('Shipments');
  readonly providers = new Map<string, CourierProvider>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly queue: QueueService,
  ) {
    for (const p of [new SteadfastProvider(), new PathaoProvider(), new RedxProvider(), new ManualProvider()]) this.providers.set(p.code, p);
  }

  onModuleInit() {
    this.queue.process('courier.book', (d: { shipmentId: string }) => this.executeBooking(d.shipmentId, true));
    this.queue.process('courier.cancel', (d: { shipmentId: string }) => this.executeCancel(d.shipmentId));
  }

  async providerList() {
    const rows = await this.prisma.courierProvider.findMany({ orderBy: { name: 'asc' } });
    return rows.map((r) => ({ ...r, apiConfigured: this.providers.get(r.code)?.configured() ?? false, supportsApi: !!this.providers.get(r.code) && r.code !== 'MANUAL', supportsCancel: !!this.providers.get(r.code)?.cancelShipment }));
  }

  async updateProvider(id: string, data: { isActive?: boolean; config?: Record<string, unknown>; trackingUrl?: string | null; name?: string }) {
    return this.prisma.courierProvider.update({ where: { id }, data: { ...data, config: data.config as Prisma.InputJsonValue | undefined } });
  }

  async createProvider(data: { code: string; name: string; trackingUrl?: string | null }) {
    return this.prisma.courierProvider.create({ data: { code: data.code.toUpperCase(), name: data.name, trackingUrl: data.trackingUrl } });
  }

  // ───── booking ─────

  /**
   * Two-phase, idempotent booking:
   *   1. claim: insert a BOOKING row (partial unique index ⇒ at most one live shipment per order)
   *   2. call the provider outside the DB transaction, then record the outcome.
   * The merchant invoice sent to the courier is the order number, so couriers that de-duplicate on invoice
   * also protect against double booking after an ambiguous network failure.
   */
  async book(orderId: string, input: z.infer<typeof BookInput>, user: AuthUser) {
    const providerRow = await this.prisma.courierProvider.findUnique({ where: { code: input.providerCode } });
    if (!providerRow || !providerRow.isActive) throw BadRequest('Courier provider is not active');
    const provider = this.providers.get(providerRow.code);
    if (!provider || providerRow.code === 'MANUAL') throw BadRequest('This courier has no API integration — record the booking manually', 'NO_API');
    if (!provider.configured()) throw BadRequest(`${provider.name} API credentials are not configured. Add them to the environment or use manual booking.`, 'NOT_CONFIGURED');

    const shipment = await this.prisma.tx(async (tx) => {
      const o = await tx.order.findUnique({ where: { id: orderId }, include: { items: { include: { variant: { select: { weightGrams: true } } } }, packing: true } });
      if (!o) throw NotFound('Order');
      if (!BOOKABLE.includes(o.status)) throw Conflict(`Orders in ${o.status} cannot be booked`, 'INVALID_STATE');
      const cod = D(o.grandTotal).minus(o.paidAmount);
      const weight = input.weightGrams ?? o.packing?.weightGrams ?? o.items.reduce((a, i) => a + i.quantity * i.variant.weightGrams, 100);
      try {
        return await tx.shipment.create({
          data: {
            orderId,
            providerId: providerRow.id,
            status: 'BOOKING',
            codAmount: cod.isNegative() ? ZERO : cod,
            codStatus: cod.gt(0) ? 'PENDING' : 'NOT_APPLICABLE',
            weightGrams: weight,
            lengthCm: input.lengthCm ?? o.packing?.lengthCm,
            widthCm: input.widthCm ?? o.packing?.widthCm,
            heightCm: input.heightCm ?? o.packing?.heightCm,
            note: input.note,
            attempts: 0,
            rawResponse: { options: input.options ?? {} } as Prisma.InputJsonValue,
            createdById: user.id,
          },
        });
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw Conflict('This order already has an active shipment', 'ALREADY_BOOKED');
        throw e;
      }
    });
    await this.executeBooking(shipment.id, false);
    return this.prisma.shipment.findUniqueOrThrow({ where: { id: shipment.id }, include: { provider: true } });
  }

  private async executeBooking(shipmentId: string, fromQueue: boolean) {
    const claimed = await this.prisma.shipment.updateMany({ where: { id: shipmentId, status: { in: ['BOOKING', 'BOOKING_FAILED'] }, consignmentId: null }, data: { status: 'BOOKING', attempts: { increment: 1 } } });
    if (!claimed.count) return;
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { provider: true, order: { include: { items: true } } } });
    const provider = this.providers.get(s.provider.code)!;
    const o = s.order;
    try {
      const r = await provider.createShipment(
        {
          orderNumber: o.orderNumber,
          recipientName: o.shippingName,
          recipientPhone: o.shippingPhone,
          recipientAltPhone: o.shippingAltPhone,
          address: o.shippingAddress,
          area: o.shippingArea,
          district: o.shippingDistrict,
          codAmount: Number(s.codAmount),
          declaredValue: Number(o.grandTotal),
          weightGrams: s.weightGrams ?? 500,
          itemCount: o.items.reduce((a, i) => a + i.quantity, 0),
          note: [o.deliveryInstructions, s.note].filter(Boolean).join(' · ') || null,
          description: o.items.map((i) => `${i.productName} ${i.variantLabel} x${i.quantity}`).join(', '),
          options: ((s.rawResponse as { options?: Record<string, string> } | null)?.options) ?? {},
        },
        (s.provider.config as Record<string, unknown>) ?? {},
      );
      await this.prisma.shipment.update({
        where: { id: s.id },
        data: {
          status: r.status === 'BOOKED' ? 'BOOKED' : r.status,
          consignmentId: r.consignmentId,
          trackingCode: r.trackingCode,
          deliveryFee: r.deliveryFee ?? s.deliveryFee,
          bookedAt: new Date(),
          lastError: null,
          rawResponse: r.raw as Prisma.InputJsonValue,
          events: { create: { status: 'BOOKED', source: 'API', message: `Booked with ${s.provider.name} (${r.consignmentId})` } },
        },
      });
      await this.prisma.orderNote.create({ data: { orderId: o.id, type: 'INTERNAL', body: `Courier booked: ${s.provider.name} · CN ${r.consignmentId}${r.trackingCode !== r.consignmentId ? ` · TRK ${r.trackingCode}` : ''}`, authorName: 'System' } });
    } catch (e) {
      const retryable = e instanceof CourierUnavailableError;
      const msg = (e as Error).message.slice(0, 500);
      await this.prisma.shipment.update({ where: { id: s.id }, data: { status: 'BOOKING_FAILED', lastError: `${retryable ? '[provider unavailable] ' : ''}${msg}`, events: { create: { status: 'BOOKING_FAILED', source: 'API', message: msg } } } });
      await this.notifications.notifyPermission('shipments.manage', { type: 'courier.booking_failed', title: `Courier booking failed: ${o.orderNumber}`, body: msg, link: `/admin/orders/${o.id}` });
      this.log.warn(`Booking failed for ${o.orderNumber}: ${msg}`);
      if (retryable && !fromQueue && s.attempts < 3) {
        // Ambiguous failure: retry later. Steadfast/Pathao/REDX de-duplicate on merchant invoice id.
        await this.queue.add('courier.book', { shipmentId: s.id }, { delay: 60_000, attempts: 3 });
      }
      if (fromQueue && retryable) throw e;
      if (!fromQueue && !(e instanceof CourierRejectedError) && !retryable) throw e;
    }
  }

  async retry(shipmentId: string, user: AuthUser) {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { order: true } });
    if (s.status !== 'BOOKING_FAILED') throw Conflict('Only failed bookings can be retried', 'INVALID_STATE');
    // A newer live shipment would violate the partial unique index — check first.
    const live = await this.prisma.shipment.count({ where: { orderId: s.orderId, id: { not: s.id }, status: { notIn: ['CANCELLED', 'BOOKING_FAILED', 'RETURNED'] } } });
    if (live) throw Conflict('Order already has another active shipment', 'ALREADY_BOOKED');
    await this.executeBooking(s.id, false);
    await this.audit.log({ actorId: user.id, action: 'shipment.retry', entityType: 'Shipment', entityId: s.id, summary: s.order.orderNumber });
    return this.prisma.shipment.findUniqueOrThrow({ where: { id: s.id }, include: { provider: true } });
  }

  async bulkBook(orderIds: string[], providerCode: string, user: AuthUser) {
    const results: Array<{ orderId: string; ok: boolean; consignmentId?: string | null; message?: string }> = [];
    for (const id of orderIds) {
      try {
        const s = await this.book(id, { providerCode }, user);
        results.push({ orderId: id, ok: s.status !== 'BOOKING_FAILED', consignmentId: s.consignmentId, message: s.lastError ?? undefined });
      } catch (e) {
        results.push({ orderId: id, ok: false, message: (e as Error).message });
      }
    }
    return { succeeded: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length, results };
  }

  /** Booking done in the courier's merchant panel — record it here. */
  async recordManual(orderId: string, input: z.infer<typeof ManualShipmentInput>, user: AuthUser) {
    const providerRow = await this.prisma.courierProvider.findUnique({ where: { code: input.providerCode } });
    if (!providerRow) throw BadRequest('Unknown courier provider');
    const o = await this.prisma.order.findUnique({ where: { id: orderId }, include: { packing: true } });
    if (!o) throw NotFound('Order');
    if (!BOOKABLE.includes(o.status)) throw Conflict(`Orders in ${o.status} cannot be booked`, 'INVALID_STATE');
    const cod = D(o.grandTotal).minus(o.paidAmount);
    try {
      const s = await this.prisma.shipment.create({
        data: {
          orderId,
          providerId: providerRow.id,
          isManual: true,
          status: 'BOOKED',
          consignmentId: input.consignmentId,
          trackingCode: input.trackingCode || input.consignmentId,
          codAmount: cod.isNegative() ? ZERO : cod,
          codStatus: cod.gt(0) ? 'PENDING' : 'NOT_APPLICABLE',
          deliveryFee: input.deliveryFee,
          codFee: input.codFee,
          weightGrams: o.packing?.weightGrams,
          note: input.note,
          bookedAt: new Date(),
          createdById: user.id,
          events: { create: { status: 'BOOKED', source: 'MANUAL', message: `Recorded manually by ${user.name}` } },
        },
        include: { provider: true },
      });
      await this.audit.log({ actorId: user.id, action: 'shipment.manual', entityType: 'Shipment', entityId: s.id, summary: `${o.orderNumber} ${providerRow.code} ${input.consignmentId}` });
      return s;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw Conflict('Order already has an active shipment, or this consignment id is already used', 'ALREADY_BOOKED');
      throw e;
    }
  }

  async cancel(shipmentId: string, reason: string, user: AuthUser) {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { provider: true } });
    if (!['BOOKED', 'BOOKING_FAILED', 'DRAFT'].includes(s.status)) throw Conflict('Only shipments not yet picked up can be cancelled', 'INVALID_STATE');
    const provider = this.providers.get(s.provider.code);
    if (s.status === 'BOOKED' && !s.isManual && s.consignmentId) {
      if (provider?.cancelShipment) await provider.cancelShipment(s.consignmentId, s.trackingCode, reason);
      else await this.prisma.orderNote.create({ data: { orderId: s.orderId, type: 'INTERNAL', body: `⚠ ${s.provider.name} has no cancel API — also cancel CN ${s.consignmentId} in the merchant panel.`, authorName: 'System' } });
    }
    await this.prisma.shipment.update({ where: { id: s.id }, data: { status: 'CANCELLED', codStatus: 'NOT_APPLICABLE', events: { create: { status: 'CANCELLED', source: 'MANUAL', message: reason } } } });
    await this.audit.log({ actorId: user.id, action: 'shipment.cancel', entityType: 'Shipment', entityId: s.id, summary: reason });
    return { ok: true, providerCancelled: !!provider?.cancelShipment };
  }

  private async executeCancel(shipmentId: string) {
    const s = await this.prisma.shipment.findUnique({ where: { id: shipmentId }, include: { provider: true } });
    if (!s?.consignmentId) return;
    const p = this.providers.get(s.provider.code);
    if (p?.cancelShipment) await p.cancelShipment(s.consignmentId, s.trackingCode, 'Order cancelled');
    else await this.prisma.orderNote.create({ data: { orderId: s.orderId, type: 'INTERNAL', body: `⚠ Cancel CN ${s.consignmentId} in the ${s.provider.name} merchant panel (no cancel API).`, authorName: 'System' } });
  }

  // ───── status updates ─────

  /** Apply a status to a shipment and propagate to the order. Idempotent and monotonic for terminal states. */
  async applyStatus(s: Shipment, status: ShipmentStatus, source: 'API' | 'WEBHOOK' | 'MANUAL', o: { rawStatus?: string; message?: string; deliveryFee?: number; codAmount?: number; actor?: AuthUser }) {
    if (TERMINAL.includes(s.status) && !(s.status === 'DELIVERED' && status === 'RETURNED')) return { changed: false };
    if (s.status === status && !o.message) return { changed: false };
    const now = new Date();
    const data: Prisma.ShipmentUpdateInput = { status };
    if (status === 'PICKED_UP' && !s.pickedUpAt) data.pickedUpAt = now;
    if (status === 'DELIVERED' || status === 'PARTIAL_DELIVERED') data.deliveredAt = now;
    if (status === 'RETURNED') data.returnedAt = now;
    if (status === 'DELIVERY_FAILED') data.failureReason = o.message ?? o.rawStatus ?? 'Delivery failed';
    if (o.deliveryFee != null && o.deliveryFee > 0) data.deliveryFee = o.deliveryFee;
    await this.prisma.shipment.update({ where: { id: s.id }, data: { ...data, events: { create: { status, rawStatus: o.rawStatus, message: o.message, source } } } });

    const target = TO_ORDER[status];
    if (target) {
      const who = source === 'MANUAL' && o.actor ? o.actor.name : source;
      await this.orders.advanceFromCourier(s.orderId, target, `${who}: ${o.rawStatus ?? status}${o.message ? ` — ${o.message}` : ''}`);
    }
    if ((status === 'DELIVERED' || status === 'PARTIAL_DELIVERED') && o.codAmount != null) {
      await this.prisma.shipment.update({ where: { id: s.id }, data: { codCollectedAmount: o.codAmount, codStatus: o.codAmount > 0 ? 'COLLECTED' : 'NOT_APPLICABLE' } });
    }
    return { changed: true };
  }

  async manualStatus(shipmentId: string, status: ShipmentStatus, note: string | undefined, user: AuthUser) {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId } });
    if (['DRAFT', 'BOOKING', 'BOOKING_FAILED', 'CANCELLED'].includes(s.status)) throw Conflict('Shipment is not booked', 'INVALID_STATE');
    await this.applyStatus(s, status, 'MANUAL', { message: note, actor: user });
    await this.audit.log({ actorId: user.id, action: 'shipment.status', entityType: 'Shipment', entityId: s.id, summary: `${s.status} → ${status}${note ? `: ${note}` : ''}` });
    return this.prisma.shipment.findUniqueOrThrow({ where: { id: s.id }, include: { events: { orderBy: { occurredAt: 'desc' } } } });
  }

  async refreshTracking(shipmentId: string) {
    const s = await this.prisma.shipment.findUniqueOrThrow({ where: { id: shipmentId }, include: { provider: true } });
    if (!s.consignmentId || s.isManual) throw BadRequest('Manual shipments have no tracking API — update the status manually');
    const p = this.providers.get(s.provider.code);
    if (!p?.configured()) throw BadRequest('Courier API not configured');
    const t = await p.track(s.consignmentId, s.trackingCode);
    await this.applyStatus(s, t.status, 'API', { rawStatus: t.rawStatus, message: t.message });
    return this.prisma.shipment.findUniqueOrThrow({ where: { id: s.id }, include: { events: { orderBy: { occurredAt: 'desc' } } } });
  }

  /** Scheduler: poll trackable active shipments. */
  async syncActive() {
    const list = await this.prisma.shipment.findMany({ where: { status: { in: ACTIVE }, isManual: false, consignmentId: { not: null } }, include: { provider: true }, take: 300, orderBy: { updatedAt: 'asc' } });
    let updated = 0;
    for (const s of list) {
      const p = this.providers.get(s.provider.code);
      if (!p?.configured()) continue;
      try {
        const t = await p.track(s.consignmentId!, s.trackingCode);
        const r = await this.applyStatus(s, t.status, 'API', { rawStatus: t.rawStatus, message: t.message });
        if (r.changed) updated++;
      } catch (e) {
        this.log.warn(`Tracking ${s.consignmentId}: ${(e as Error).message}`);
      }
    }
    return updated;
  }

  /** Webhook intake: verify → store (dedupe by payload hash) → apply. */
  async webhook(code: string, headers: Record<string, string | string[] | undefined>, query: Record<string, unknown>, body: unknown) {
    const provider = this.providers.get(code.toUpperCase());
    if (!provider) throw NotFound('Provider');
    const verified = provider.verifyWebhook(headers, query);
    const payloadHash = sha256(`${code}:${JSON.stringify(body)}`);
    const existing = await this.prisma.courierWebhook.findUnique({ where: { payloadHash } });
    if (existing) return { duplicate: true, headers: provider.webhookAckHeaders?.() ?? {} };
    const row = await this.prisma.courierWebhook.create({ data: { providerCode: provider.code, payloadHash, payload: (body ?? {}) as Prisma.InputJsonValue, verified } });
    if (!verified) {
      await this.prisma.courierWebhook.update({ where: { id: row.id }, data: { error: 'Signature verification failed' } });
      return { rejected: true, status: 401 };
    }
    try {
      const ev = provider.parseWebhook(body);
      if (!ev) throw new Error('Unrecognised payload');
      const prov = await this.prisma.courierProvider.findUniqueOrThrow({ where: { code: provider.code } });
      const s = await this.prisma.shipment.findFirst({
        where: { providerId: prov.id, OR: [...(ev.consignmentId ? [{ consignmentId: ev.consignmentId }] : []), ...(ev.trackingCode ? [{ trackingCode: ev.trackingCode }] : [])] },
        orderBy: { createdAt: 'desc' },
      });
      if (!s) throw new Error(`No shipment for consignment ${ev.consignmentId ?? ev.trackingCode}`);
      await this.applyStatus(s, ev.status, 'WEBHOOK', { rawStatus: ev.rawStatus, message: ev.message, deliveryFee: ev.deliveryFee, codAmount: ev.codAmount });
      await this.prisma.courierWebhook.update({ where: { id: row.id }, data: { processedAt: new Date() } });
    } catch (e) {
      await this.prisma.courierWebhook.update({ where: { id: row.id }, data: { error: (e as Error).message.slice(0, 500) } });
    }
    return { ok: true, headers: provider.webhookAckHeaders?.() ?? {} };
  }

  // ───── listing ─────

  async list(q: z.infer<typeof ShipmentQuery>) {
    const where: Prisma.ShipmentWhereInput = {
      ...(q.status ? { status: { in: q.status.split(',') as ShipmentStatus[] } } : {}),
      ...(q.providerId ? { providerId: q.providerId } : {}),
      ...(q.codStatus ? { codStatus: q.codStatus } : {}),
      ...(q.from || q.to ? { createdAt: { gte: q.from, lte: q.to ? new Date(new Date(q.to).setHours(23, 59, 59, 999)) : undefined } } : {}),
      ...(q.q ? { OR: [{ consignmentId: { contains: q.q } }, { trackingCode: { contains: q.q } }, { order: { orderNumber: { contains: q.q.toUpperCase() } } }, { order: { shippingPhone: { contains: q.q } } }] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.shipment.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { provider: { select: { code: true, name: true } }, order: { select: { id: true, orderNumber: true, shippingName: true, shippingPhone: true, shippingDistrict: true, status: true } } } }),
      this.prisma.shipment.count({ where }),
    ]);
    return paged(items, total, q);
  }

  // ───── COD settlement ─────

  async codSummary() {
    const rows = await this.prisma.shipment.groupBy({ by: ['providerId', 'codStatus'], where: { codStatus: { in: ['PENDING', 'COLLECTED'] } }, _sum: { codAmount: true, codCollectedAmount: true, deliveryFee: true, codFee: true }, _count: true });
    const providers = await this.prisma.courierProvider.findMany();
    return providers
      .map((p) => {
        const pending = rows.find((r) => r.providerId === p.id && r.codStatus === 'PENDING');
        const collected = rows.find((r) => r.providerId === p.id && r.codStatus === 'COLLECTED');
        return {
          providerId: p.id,
          provider: p.name,
          inTransitCount: pending?._count ?? 0,
          inTransitCod: Number(pending?._sum.codAmount ?? 0),
          awaitingSettlementCount: collected?._count ?? 0,
          awaitingSettlementCod: Number(collected?._sum.codCollectedAmount ?? 0),
          awaitingSettlementFees: Number(collected?._sum.deliveryFee ?? 0) + Number(collected?._sum.codFee ?? 0),
        };
      })
      .filter((r) => r.inTransitCount || r.awaitingSettlementCount);
  }

  collectedForProvider(providerId: string) {
    return this.prisma.shipment.findMany({ where: { providerId, codStatus: 'COLLECTED' }, orderBy: { deliveredAt: 'asc' }, include: { order: { select: { orderNumber: true, shippingName: true } } } });
  }

  async createSettlement(input: { providerId: string; shipmentIds: string[]; receivedAmount: number; reference?: string; note?: string; fees?: Array<{ shipmentId: string; deliveryFee: number; codFee: number }> }, user: AuthUser) {
    const r = await this.prisma.tx(async (tx) => {
      if (input.fees) for (const f of input.fees) await tx.shipment.update({ where: { id: f.shipmentId }, data: { deliveryFee: f.deliveryFee, codFee: f.codFee } });
      const shipments = await tx.shipment.findMany({ where: { id: { in: input.shipmentIds }, providerId: input.providerId, codStatus: 'COLLECTED' } });
      if (shipments.length !== input.shipmentIds.length) throw Conflict('Some shipments are not awaiting settlement (already settled or not collected)', 'INVALID_SELECTION');
      const totalCod = sum(shipments.map((s) => s.codCollectedAmount));
      const totalFees = sum(shipments.map((s) => D(s.deliveryFee).plus(s.codFee)));
      const expected = totalCod.minus(totalFees);
      const received = D(input.receivedAmount);
      const settlementNo = await nextNumber(tx, 'STL', { pad: 5 });
      const st = await tx.codSettlement.create({
        data: { settlementNo, providerId: input.providerId, reference: input.reference, note: input.note, totalCod, totalFees, expectedAmount: expected, receivedAmount: received, status: received.equals(expected) ? 'RECEIVED' : 'DISCREPANCY', receivedAt: new Date(), createdById: user.id },
      });
      const claimed = await tx.shipment.updateMany({ where: { id: { in: input.shipmentIds }, codStatus: 'COLLECTED' }, data: { codStatus: 'SETTLED', settlementId: st.id } });
      if (claimed.count !== shipments.length) throw Conflict('Concurrent settlement detected, retry', 'CONFLICT_RETRY');
      await tx.paymentTransaction.create({ data: { type: 'COD_SETTLEMENT', method: 'COD', amount: received, reference: input.reference ?? settlementNo, note: `Settlement ${settlementNo} (${shipments.length} parcels, fees ${totalFees.toFixed(2)})`, actorId: user.id } });
      await this.audit.log({ actorId: user.id, action: 'cod.settlement', entityType: 'CodSettlement', entityId: st.id, summary: `${settlementNo}: expected ${expected.toFixed(2)} received ${received.toFixed(2)}` }, tx);
      return st;
    });
    if (r.status === 'DISCREPANCY') await this.notifications.notifyPermission('cod.manage', { type: 'cod.discrepancy', title: `COD settlement ${r.settlementNo} has a discrepancy`, body: `Expected Tk ${Number(r.expectedAmount)}, received Tk ${Number(r.receivedAmount)}`, link: '/admin/finance/cod' });
    else await this.notifications.notifyPermission('cod.manage', { type: 'cod.settled', title: `COD settlement ${r.settlementNo} recorded`, link: '/admin/finance/cod' });
    return r;
  }

  async settlements(q: { page: number; pageSize: number }) {
    const [items, total] = await Promise.all([
      this.prisma.codSettlement.findMany({ orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { provider: { select: { name: true } }, _count: { select: { shipments: true } } } }),
      this.prisma.codSettlement.count(),
    ]);
    return paged(items, total, q);
  }
}
