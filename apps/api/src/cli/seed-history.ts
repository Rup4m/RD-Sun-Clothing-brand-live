/**
 * ORDER HISTORY — generates a year of trading by driving the REAL business services
 * (OrdersService, FulfilmentService, ShipmentsService, PaymentsService, ReturnsService, PurchasingService).
 * Stock reservations, ledger movements, COD, refunds, loyalty and customer stats are therefore all
 * produced by the same code paths as live operations. Afterwards timestamps are moved back to the
 * simulated dates so dashboards, reports and the ledger read like real history.
 *
 *   pnpm db:seed:history                  (default ~1,600 orders, Jan 1 → today)
 *   SEED_ORDERS=3000 pnpm db:seed:history
 *
 * Outbound SMS/e-mail, staff notification fan-out and per-action audit entries are switched off while importing.
 */
import '../config/load-env';
import './history-env';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { OrderStatus, Prisma, ShipmentStatus } from '@prisma/client';
import { AppModule } from '../app.module';
import { AuthUser } from '../common/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { OrdersService, SYSTEM, actorOf } from '../modules/orders/orders.service';
import { FulfilmentService } from '../modules/fulfilment/fulfilment.service';
import { ShipmentsService } from '../modules/couriers/shipments.service';
import { PaymentsService } from '../modules/payments/payments.service';
import { ReturnsService } from '../modules/returns/returns.service';
import { PurchasingService } from '../modules/purchasing/purchasing.service';
import { MessagingService } from '../modules/notifications/messaging.service';
import { NotificationsService } from '../modules/notifications/notifications.service';
import { AuditService } from '../modules/audit/audit.service';

if (process.env.NODE_ENV === 'production' && !process.argv.includes('--force')) {
  console.error('Refusing to generate order history with NODE_ENV=production.');
  process.exit(1);
}

// ── deterministic randomness ──
let s = 777;
const rand = () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (a: number, b: number) => a + rand() * (b - a);
const int = (a: number, b: number) => Math.floor(between(a, b + 1));
const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)];
function weighted<T>(items: Array<[T, number]>) {
  const total = items.reduce((a, [, w]) => a + w, 0);
  let r = rand() * total;
  for (const [v, w] of items) if ((r -= w) <= 0) return v;
  return items[items.length - 1][0];
}
const H = 3600_000;
const DAY = 24 * H;
const NOW = Date.now();
/** UTC timestamp literal for raw SQL (independent of the DB session time zone). */
const T = (n?: number) => (n === undefined || !Number.isFinite(n) ? Prisma.sql`NULL::timestamp` : Prisma.sql`(${new Date(n).toISOString()}::timestamptz AT TIME ZONE 'UTC')`);
const NEAR = ['Dhaka', 'Gazipur', 'Narayanganj', 'Savar'];

/** Bangladesh business hours: push a time into 10:00–21:00 local (UTC+6). */
function business(t: number) {
  const local = new Date(t + 6 * H);
  const h = local.getUTCHours();
  if (h < 10) return t + (10 - h) * H + between(0, 1.5) * H;
  if (h >= 21) return t + (24 - h + 10) * H + between(0, 1.5) * H;
  return t;
}

interface Timeline {
  t0: number; conf?: number; hold?: number; pick?: number; pickDone?: number; packed?: number; booked?: number; shipped?: number; transit?: number;
  ofd?: number; failed?: number; delivered?: number; returned?: number; cancelled?: number;
  retCreated?: number; retReceived?: number; retInspected?: number; retCompleted?: number; refund?: number; paid?: number;
}
const timelines = new Map<string, Timeline>();
const returnTimes = new Map<string, number>(); // returnId → inspection time
const poTimes = new Map<string, number>();

type Outcome = 'deliver' | 'cancel_pending' | 'cancel_confirmed' | 'abandon' | 'hold' | 'rto' | 'fail_retry' | 'return' | 'exchange';

async function main() {
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['log', 'warn', 'error'] });
  const prisma = app.get(PrismaService);
  const orders = app.get(OrdersService);
  const fulfilment = app.get(FulfilmentService);
  const shipments = app.get(ShipmentsService);
  const payments = app.get(PaymentsService);
  const returns = app.get(ReturnsService);
  const purchasing = app.get(PurchasingService);
  // Historical import: no SMS/e-mail to customers, no notification storm, no per-action audit noise.
  app.get(MessagingService).send = async () => 'skipped';
  const notif = app.get(NotificationsService);
  notif.notifyPermission = async () => undefined;
  notif.notifyUser = async () => undefined;
  app.get(AuditService).log = async () => undefined;
  const log = new Logger('History');

  // ── actors ──
  const staffUsers = await prisma.user.findMany({ where: { type: 'STAFF', status: 'ACTIVE' }, include: { roles: { include: { role: true } } } });
  const asActor = (u: (typeof staffUsers)[number]): AuthUser => ({ id: u.id, type: 'STAFF', name: u.name, email: u.email, phone: u.phone, customerId: null, permissions: ['*'], roles: u.roles.map((r) => r.role.key), viaCookie: false });
  const byRole = (k: string) => staffUsers.filter((u) => u.roles.some((r) => r.role.key === k)).map(asActor);
  const admin = byRole('super_admin')[0] ?? asActor(staffUsers[0]);
  const team = (k: string) => { const l = byRole(k); return l.length ? l : [admin]; };
  const oms = team('order_manager'), pickers = team('warehouse_staff'), packers = team('packing_staff'), couriers = team('courier_manager'), accountants = team('accountant'), support = team('support'), invMgr = team('inventory_manager');

  // ── catalog & customers ──
  const variants = await prisma.productVariant.findMany({ where: { isActive: true, deletedAt: null, product: { status: 'ACTIVE' } }, include: { product: { select: { id: true, soldCount: true, isFeatured: true, discountType: true, categoryId: true } }, barcodes: { where: { isPrimary: true } } } });
  const popularity = new Map<string, number>();
  for (const v of variants) if (!popularity.has(v.productId)) popularity.set(v.productId, (v.product.isFeatured ? 3 : 1) * between(0.4, 2.2) * (v.product.discountType !== 'NONE' ? 1.4 : 1));
  const sizeW = (sz: string) => (['M', 'L', '32', 'OS'].includes(sz) ? 3 : ['S', 'XL', '34', '30'].includes(sz) ? 2 : 1);
  const variantPool: Array<[(typeof variants)[number], number]> = variants.map((v) => [v, (popularity.get(v.productId) ?? 1) * sizeW(v.size)]);

  const customers = await prisma.customer.findMany({ include: { addresses: true, user: { select: { id: true } } } });
  if (customers.length < 20) throw new Error('Run pnpm db:seed:store first (needs customers).');
  // Repeat-buyer skew: a minority of customers place most orders.
  const custPool: Array<[(typeof customers)[number], number]> = customers.map((c) => [c, rand() < 0.15 ? between(4, 9) : rand() < 0.45 ? between(1.5, 3) : 1]);
  const providers = await prisma.courierProvider.findMany({ where: { code: { in: ['STEADFAST', 'PATHAO', 'REDX'] } } });
  const dhk = await prisma.warehouse.findFirstOrThrow({ where: { isDefault: true } });

  // ── order calendar: growth through the year + Eid / Boishakh / winter peaks ──
  const N = Number(process.env.SEED_ORDERS ?? 1600);
  const start = Date.UTC(2026, 0, 1, -6);
  const days: Array<[number, number]> = [];
  for (let t = start; t < NOW; t += DAY) {
    const dt = new Date(t + 6 * H);
    const m = dt.getUTCMonth() + 1, dd = dt.getUTCDate(), dow = dt.getUTCDay();
    let w = 1 + (m - 1) * 0.16;
    if (m === 3 && dd >= 6 && dd <= 19) w *= 2.8; // Eid-ul-Fitr shopping
    if (m === 5 && dd >= 14 && dd <= 25) w *= 1.9; // Eid-ul-Adha
    if (m === 4 && dd >= 8 && dd <= 14) w *= 1.7; // Pohela Boishakh
    if (m === 11) w *= 1.25; // winter layers
    if (dow === 5) w *= 1.2;
    days.push([t, w]);
  }
  const wsum = days.reduce((a, [, w]) => a + w, 0);
  const times: number[] = [];
  for (const [t, w] of days) {
    const expected = (N * w) / wsum;
    const n = Math.floor(expected) + (rand() < expected % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const hour = weighted<number>([[9, 1], [11, 3], [13, 3], [15, 3], [17, 3], [19, 4], [21, 5], [23, 3], [1, 1]]);
      times.push(t + hour * H + between(0, 2) * H + 6 * H - 6 * H);
    }
  }
  times.sort((a, b) => a - b);
  while (times.length && times[times.length - 1] > NOW - 10 * 60_000) times.pop();
  log.log(`Generating ${times.length} orders from ${String(new Date(times[0]).toISOString()).slice(0, 10)}…`);

  let trx = 0;
  const ref = (p: string) => `${p}${(Date.now() % 100000).toString(36).toUpperCase()}${(++trx).toString().padStart(6, '0')}`;
  const cn = new Map<string, number>();
  const consignment = (code: string) => {
    const n = (cn.get(code) ?? int(100000, 300000)) + int(1, 40);
    cn.set(code, n);
    return code === 'STEADFAST' ? `SF${n}` : code === 'PATHAO' ? `DM26${n}` : `${21}A${n}RX`;
  };

  // ── monthly restock through purchasing (PO → receive) ──
  let lastRestockMonth = 0;
  const suppliers = await prisma.supplier.findMany({ where: { isActive: true } });
  async function restock(at: number) {
    const low = await prisma.$queryRaw<Array<{ variantId: string; available: number; cost: Prisma.Decimal }>>`
      SELECT i."variantId", (i."onHand" - i."reserved")::int AS available, v."costPrice" AS cost
        FROM "inventory" i JOIN "product_variants" v ON v."id" = i."variantId"
       WHERE i."warehouseId" = ${dhk.id} AND i."onHand" - i."reserved" < 14 AND v."isActive"`;
    if (!low.length) return;
    // Leave ~15% of low lines un-replenished so the store has realistic stock-outs.
    const lines = low.filter(() => rand() > 0.15).slice(0, 120);
    if (!lines.length) return;
    const sup = pick(suppliers);
    const po = await purchasing.create({ supplierId: sup.id, warehouseId: dhk.id, shippingCost: int(1500, 4000), otherCost: 0, note: 'Monthly replenishment', items: lines.map((l) => ({ variantId: l.variantId, quantity: int(25, 60), unitCost: Number(l.cost) })) }, pick(invMgr));
    await purchasing.setStatus(po.id, 'ORDERED', pick(invMgr));
    const full = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, include: { items: true } });
    await purchasing.receive(po.id, { items: full.items.map((i) => ({ poItemId: i.id, quantity: i.quantity })), updateCost: true, note: `Challan ${int(1000, 9999)}` }, pick(invMgr));
    await purchasing.pay({ supplierId: sup.id, poId: po.id, amount: Number(full.total), method: 'Bank transfer', reference: ref('NPSB'), paidAt: new Date(at + 2 * DAY) }, pick(accountants));
    poTimes.set(po.id, at);
    await prisma.$executeRaw`UPDATE "purchase_orders" SET "createdAt" = ${T(at - 7 * DAY)}, "orderDate" = ${T(at - 7 * DAY)}, "expectedDate" = ${T(at)}, "updatedAt" = ${T(at)} WHERE "id" = ${po.id}`;
    await prisma.$executeRaw`UPDATE "goods_receipts" SET "receivedAt" = ${T(at)} WHERE "poId" = ${po.id}`;
    await prisma.$executeRaw`UPDATE "supplier_payments" SET "paidAt" = ${T(at + 2 * DAY)}, "createdAt" = ${T(at + 2 * DAY)} WHERE "poId" = ${po.id}`;
  }

  const stats: Record<string, number> = {};
  const bump = (k: string) => (stats[k] = (stats[k] ?? 0) + 1);

  for (const [idx, t0raw] of times.entries()) {
    const month = new Date(t0raw + 6 * H).getUTCMonth() + 1;
    if (month !== lastRestockMonth) {
      if (lastRestockMonth) await restock(Math.min(Date.UTC(2026, month - 1, 2, 4), NOW - 3 * H)).catch((e) => log.warn(`restock: ${e.message}`));
      lastRestockMonth = month;
    }
    try {
      await simulate(t0raw);
    } catch (e) {
      bump('skipped');
      if (process.env.SEED_DEBUG) log.warn(`order ${idx}: ${(e as Error).message}`);
    }
    if ((idx + 1) % 100 === 0) log.log(`${idx + 1}/${times.length} … ${JSON.stringify(stats)}`);
  }

  async function simulate(t0: number) {
    const customer = weighted(custPool);
    const addr = customer.addresses[0];
    if (!addr) return;
    const district = addr.district;
    const near = NEAR.includes(district);
    const channel = weighted<'WEB' | 'PHONE' | 'SOCIAL'>([['WEB', 74], ['PHONE', 13], ['SOCIAL', 13]]);
    const method = channel === 'WEB' ? weighted<'COD' | 'BKASH' | 'NAGAD' | 'CARD'>([['COD', 64], ['BKASH', 20], ['NAGAD', 9], ['CARD', 7]]) : weighted<'COD' | 'BKASH'>([['COD', 88], ['BKASH', 12]]);
    const online = channel === 'WEB' && method !== 'COD';
    const outcome: Outcome = weighted<Outcome>([
      ['deliver', 62], ['cancel_pending', online ? 2 : 9], ['cancel_confirmed', 4], ['abandon', online ? 14 : 0], ['hold', 2],
      ['rto', near ? 4 : 7], ['fail_retry', 4], ['return', 5.5], ['exchange', 1.8],
    ]);

    // ── basket (retry if stock is short) ──
    let created: Awaited<ReturnType<typeof orders.create>>['order'] | null = null;
    for (let attempt = 0; attempt < 6 && !created; attempt++) {
      const lines = new Map<string, number>();
      const n = weighted<number>([[1, 55], [2, 28], [3, 12], [4, 5]]);
      while (lines.size < n) {
        const v = weighted(variantPool);
        lines.set(v.id, weighted<number>([[1, 88], [2, 10], [3, 2]]));
      }
      const coupon = rand() < 0.12 ? weighted<string>([['SUNRISE10', 5], ['FREESHIP', 3], ['WELCOME150', 2]]) : null;
      const staff = channel === 'WEB' ? null : pick(oms);
      try {
        const r = await orders.create(
          {
            items: [...lines].map(([variantId, quantity]) => ({ variantId, quantity })),
            name: addr.name, phone: addr.phone, altPhone: rand() < 0.2 ? undefined : undefined, email: customer.email ?? undefined,
            district, area: addr.area, address: addr.address, instructions: rand() < 0.15 ? pick(['Call before delivery', 'Deliver after 5 pm', 'Leave with the guard', 'Office address — weekdays only']) : null,
            paymentMethod: method, couponCode: coupon, note: rand() < 0.06 ? pick(['Gift wrap please', 'Need it before Friday', 'Please check size before sending']) : null,
            idempotencyKey: `hist-${t0}-${attempt}-${trx}`, channel,
          },
          staff ? { staff, channel } : { customerUserId: customer.user?.id ?? null, channel: 'WEB' },
        );
        created = r.order;
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === 'COUPON_INVALID' || code === 'COUPON_MIN' || code === 'COUPON_USED' || code === 'COUPON_EXHAUSTED') continue;
        if (code !== 'INSUFFICIENT_STOCK' && code !== 'UNAVAILABLE') throw e;
      }
    }
    if (!created) throw new Error('no stock for basket');
    const o = created;
    bump(outcome);

    // ── timeline ──
    const tl: Timeline = { t0 };
    timelines.set(o.id, tl);
    const om = pick(oms), picker = pick(pickers), packer = pick(packers), cour = pick(couriers);
    const due = (t: number | undefined) => t !== undefined && t <= NOW;

    if (online) {
      const pay = await prisma.payment.findFirstOrThrow({ where: { orderId: o.id } });
      if (outcome === 'abandon') {
        tl.cancelled = t0 + between(0.6, 1.5) * H;
        if (!due(tl.cancelled)) return;
        await payments.settleVerified(pay.id, { success: false, amount: 0, status: 'Cancelled by user', raw: { statusMessage: 'Payment cancelled' } });
        await prisma.order.update({ where: { id: o.id }, data: { paymentStatus: 'FAILED' } });
        await orders.transition(o.id, 'CANCELLED', SYSTEM, 'Payment not completed in time — reservation released');
        return;
      }
      tl.paid = t0 + between(2, 9) * 60_000;
      const amount = Number(pay.amount);
      const fee = Math.round(amount * (method === 'CARD' ? 0.025 : method === 'NAGAD' ? 0.0125 : 0.0149) * 100) / 100;
      await payments.settleVerified(pay.id, { success: true, amount, trxId: ref(method === 'BKASH' ? 'BK' : method === 'NAGAD' ? 'NG' : 'SSL'), fee, status: 'Completed', raw: { transactionStatus: 'Completed' } });
      tl.conf = tl.paid + 60_000; // auto-confirmed after verified payment
    } else {
      tl.conf = business(t0 + between(0.2, 5) * H);
    }

    if (outcome === 'cancel_pending' && !online) {
      tl.cancelled = business(t0 + between(0.5, 20) * H);
      if (!due(tl.cancelled)) return;
      await orders.transition(o.id, 'CANCELLED', actorOf(om), pick(['Customer unreachable after 3 calls', 'Customer changed mind', 'Duplicate order', 'Fake order suspected', 'Ordered wrong size — will re-order']));
      return;
    }
    if (outcome === 'hold' && !online) {
      tl.hold = business(t0 + between(0.5, 3) * H);
      if (!due(tl.hold)) return;
      await orders.transition(o.id, 'ON_HOLD', actorOf(om), pick(['Customer asked to hold until salary day', 'Address unclear — awaiting callback', 'Waiting for customer confirmation']));
      tl.conf = tl.hold + between(1, 4) * DAY;
    }
    if (!online) {
      if (!due(tl.conf)) return;
      if (method !== 'COD') {
        // Phone / social order paid by bKash send-money: staff record the verified transaction, then confirm.
        tl.paid = tl.conf - between(5, 40) * 60_000;
        const fresh = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
        await payments.recordManual(o.id, { method, amount: Number(fresh.grandTotal), reference: ref('BK'), note: 'bKash send-money, verified in merchant app' }, om);
      }
      await orders.transition(o.id, 'CONFIRMED', actorOf(om), pick(['Confirmed by phone', 'Called customer — confirmed', 'Confirmed', 'Confirmed via Messenger']));
    }
    if (outcome === 'cancel_confirmed') {
      tl.cancelled = business(tl.conf! + between(1, 10) * H);
      if (!due(tl.cancelled)) return;
      await orders.transition(o.id, 'CANCELLED', actorOf(om), pick(['Customer cancelled before dispatch', 'Out of stock on recount', 'Customer found it cheaper elsewhere', 'Delivery area not reachable']));
      await settleRefunds(o.id, tl.cancelled + between(0.5, 2) * DAY);
      return;
    }

    // ── warehouse ──
    tl.pick = business(tl.conf! + between(1, 16) * H);
    tl.pickDone = tl.pick + between(15, 50) * 60_000;
    tl.packed = tl.pickDone + between(10, 40) * 60_000;
    tl.booked = tl.packed + between(5, 30) * 60_000;
    tl.shipped = business(tl.packed + between(5, 20) * H);
    tl.transit = tl.shipped + between(3, 8) * H;
    tl.delivered = business(tl.shipped + (district === 'Dhaka' ? between(0.6, 1.6) : near ? between(1, 2) : between(1.8, 4)) * DAY);
    tl.ofd = tl.delivered - between(2, 5) * H;
    if (!due(tl.pick)) return;
    const pl = await fulfilment.createPickList(o.id, picker.id, om);
    if (!due(tl.pickDone)) return;
    const full = await fulfilment.getPickList(pl.id);
    for (const it of full.items) await fulfilment.setPickedQty(pl.id, it.id, it.quantity, picker);
    await fulfilment.completePick(pl.id, picker);
    if (!due(tl.packed)) return;
    const scanned = full.items.flatMap((it) => Array.from({ length: it.quantity }, () => it.variant.barcodes[0]?.code).filter(Boolean)) as string[];
    const weight = full.items.reduce((a, it) => a + it.quantity * 320, 120);
    await fulfilment.confirmPacking(o.id, { scanned: scanned.length === full.items.reduce((a, i) => a + i.quantity, 0) ? scanned : undefined, weightGrams: weight, packageCount: 1 }, packer);

    // ── courier ──
    if (!due(tl.booked)) return;
    const prov = weighted<(typeof providers)[number]>(providers.map((p) => [p, p.code === 'STEADFAST' ? 45 : p.code === 'PATHAO' ? 35 : 20]));
    const fresh = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    const cod = Math.max(0, Number(fresh.grandTotal) - Number(fresh.paidAmount));
    const deliveryFee = (district === 'Dhaka' ? (prov.code === 'REDX' ? 55 : 60) : near ? 80 : prov.code === 'STEADFAST' ? 100 : 110);
    const code = consignment(prov.code);
    const shipment = await shipments.recordManual(o.id, { providerCode: prov.code, consignmentId: code, trackingCode: code, deliveryFee, codFee: Math.round(cod * 0.01), note: undefined }, cour);
    const step = async (st: ShipmentStatus, when: number | undefined, note?: string) => {
      if (!due(when)) return false;
      await shipments.manualStatus(shipment.id, st, note, cour);
      return true;
    };
    if (!(await step('PICKED_UP', tl.shipped))) return;
    if (!(await step('IN_TRANSIT', tl.transit))) return;
    if (!(await step('OUT_FOR_DELIVERY', tl.ofd))) return;

    if (outcome === 'rto' || outcome === 'fail_retry') {
      tl.failed = tl.delivered;
      if (!(await step('DELIVERY_FAILED', tl.failed, pick(['Customer not reachable', 'Customer refused to receive', 'Wrong address', 'Customer asked to deliver later', 'Customer did not have cash'])))) return;
      if (outcome === 'fail_retry') {
        tl.delivered = business(tl.failed + between(0.8, 2) * DAY);
        if (!(await step('OUT_FOR_DELIVERY', tl.delivered - 3 * H))) return;
        if (!(await step('DELIVERED', tl.delivered))) return;
        await afterDelivery(o.id, tl);
        return;
      }
      tl.returned = tl.failed + between(3, 7) * DAY;
      if (!(await step('RETURNED', tl.returned, 'Returned to merchant'))) return;
      // RTO parcel: the system opened an approved return — receive & inspect it.
      const rr = await prisma.returnRequest.findFirst({ where: { orderId: o.id } });
      if (!rr) return;
      tl.retCreated = tl.returned;
      tl.retReceived = tl.returned + between(2, 8) * H;
      tl.retInspected = tl.retReceived + between(1, 10) * H;
      tl.retCompleted = tl.retInspected + 20 * 60_000;
      if (!due(tl.retReceived)) return;
      await returns.receive(rr.id, pick(support));
      if (!due(tl.retInspected)) return;
      const ri = await prisma.returnItem.findMany({ where: { returnId: rr.id } });
      await returns.inspect(rr.id, { warehouseId: fresh.warehouseId ?? dhk.id, items: ri.map((i) => ({ id: i.id, result: rand() < 0.94 ? 'SELLABLE' : 'DAMAGED', note: undefined })) }, pick(invMgr));
      returnTimes.set(rr.id, tl.retInspected);
      await returns.complete(rr.id, pick(support), { refundMethod: method === 'COD' ? undefined : method });
      await settleRefunds(o.id, tl.retCompleted + between(0.5, 2) * DAY);
      return;
    }

    if (!(await step('DELIVERED', tl.delivered))) return;
    await afterDelivery(o.id, tl);

    // ── returns / exchanges ──
    if (outcome === 'return' || outcome === 'exchange') {
      tl.retCreated = business(tl.delivered + between(1, 5) * DAY);
      tl.retReceived = tl.retCreated + between(2, 4) * DAY;
      tl.retInspected = business(tl.retReceived + between(2, 20) * H);
      tl.retCompleted = tl.retInspected + 30 * 60_000;
      if (!due(tl.retCreated)) return;
      const items = await prisma.orderItem.findMany({ where: { orderId: o.id } });
      const it = pick(items);
      let exchangeVariantId: string | undefined;
      if (outcome === 'exchange') {
        const alt = variants.find((v) => v.productId === it.productId && v.color === it.color && v.size !== it.size);
        exchangeVariantId = alt?.id;
      }
      const type = exchangeVariantId ? 'EXCHANGE' : 'RETURN';
      const rr = await returns.createForOrder(o.id, { type, reason: type === 'EXCHANGE' ? 'Size does not fit — exchange requested' : pick(['Size does not fit', 'Colour different from photos', 'Quality not as expected', 'Received a defective item', 'Changed my mind']), items: [{ orderItemId: it.id, quantity: 1, exchangeVariantId }] }, pick(support));
      if (!due(tl.retReceived)) return;
      await returns.receive(rr.id, pick(support));
      if (!due(tl.retInspected)) return;
      const ri = await prisma.returnItem.findMany({ where: { returnId: rr.id } });
      const result = rand() < 0.08 ? 'REJECTED' : rand() < 0.12 ? 'DAMAGED' : 'SELLABLE';
      await returns.inspect(rr.id, { warehouseId: dhk.id, items: ri.map((i) => ({ id: i.id, result, note: result === 'REJECTED' ? 'Worn / tags removed — sent back to customer' : result === 'DAMAGED' ? 'Stain on front panel' : undefined })) }, pick(invMgr));
      returnTimes.set(rr.id, tl.retInspected);
      if (!due(tl.retCompleted)) return;
      try {
        const done = await returns.complete(rr.id, pick(support), { refundMethod: method === 'COD' ? 'BKASH' : method });
        if (done.exchangeOrderNumber) {
          const ex = await prisma.order.findUniqueOrThrow({ where: { orderNumber: done.exchangeOrderNumber } });
          await runExchangeOrder(ex.id, tl.retCompleted, district, near);
        }
      } catch (e) {
        if (process.env.SEED_DEBUG) log.warn(`return complete: ${(e as Error).message}`);
      }
      await settleRefunds(o.id, tl.retCompleted + between(0.5, 2.5) * DAY);
    }
  }

  async function afterDelivery(orderId: string, tl: Timeline) {
    // Reviews from a share of buyers
    if (rand() < 0.22) {
      const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true } });
      const it = pick(o.items);
      const rating = weighted<number>([[5, 56], [4, 28], [3, 9], [2, 4], [1, 3]]);
      const when = new Date(tl.delivered! + between(1, 12) * DAY);
      if (when.getTime() < NOW) {
        const [title, body] = REVIEW[rating];
        await prisma.review.upsert({
          where: { productId_customerId: { productId: it.productId, customerId: o.customerId } },
          create: { productId: it.productId, customerId: o.customerId, rating, title: pick(title), body: pick(body), verifiedPurchase: true, status: NOW - when.getTime() < 3 * DAY ? 'PENDING' : rating <= 2 && rand() < 0.3 ? 'REJECTED' : 'APPROVED', createdAt: when },
          update: {},
        });
      }
    }
    if (rand() < 0.04) {
      const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      const when = new Date(Math.min(NOW - H, tl.delivered! + between(0.2, 3) * DAY));
      const [subject, body] = pick(TICKETS);
      await prisma.supportTicket.create({ data: { customerId: o.customerId, orderId, name: o.shippingName, phone: o.shippingPhone, subject, body: `${body} (Order ${o.orderNumber})`, channel: pick(['WEB', 'PHONE', 'WHATSAPP', 'SOCIAL'] as const), status: NOW - when.getTime() > 2 * DAY ? 'RESOLVED' : 'OPEN', resolution: NOW - when.getTime() > 2 * DAY ? pick(['Explained and resolved over phone', 'Exchange arranged', 'Shared tracking details', 'Refund confirmed']) : null, createdAt: when, resolvedAt: NOW - when.getTime() > 2 * DAY ? new Date(when.getTime() + DAY) : null } });
    }
  }

  async function runExchangeOrder(orderId: string, t0: number, district: string, near: boolean) {
    const tl: Timeline = { t0 };
    timelines.set(orderId, tl);
    const om = pick(oms), picker = pick(pickers), packer = pick(packers), cour = pick(couriers);
    tl.conf = t0 + 2 * H;
    tl.pick = business(tl.conf + between(2, 10) * H);
    tl.pickDone = tl.pick + 30 * 60_000;
    tl.packed = tl.pickDone + 20 * 60_000;
    tl.booked = tl.packed + 15 * 60_000;
    tl.shipped = business(tl.packed + between(6, 18) * H);
    tl.transit = tl.shipped + 5 * H;
    tl.delivered = business(tl.shipped + (district === 'Dhaka' ? 1 : near ? 1.5 : 3) * DAY);
    tl.ofd = tl.delivered - 3 * H;
    const due = (t?: number) => t !== undefined && t <= NOW;
    if (!due(tl.conf)) return;
    await orders.transition(orderId, 'CONFIRMED', actorOf(om), 'Exchange replacement');
    if (!due(tl.pick)) return;
    const pl = await fulfilment.createPickList(orderId, picker.id, om);
    const full = await fulfilment.getPickList(pl.id);
    for (const it of full.items) await fulfilment.setPickedQty(pl.id, it.id, it.quantity, picker);
    await fulfilment.completePick(pl.id, picker);
    if (!due(tl.packed)) return;
    await fulfilment.confirmPacking(orderId, { weightGrams: 450 }, packer);
    if (!due(tl.booked)) return;
    const prov = pick(providers);
    const c = consignment(prov.code);
    const sh = await shipments.recordManual(orderId, { providerCode: prov.code, consignmentId: c, trackingCode: c, deliveryFee: district === 'Dhaka' ? 60 : 110, codFee: 0 }, cour);
    for (const [st, when] of [['PICKED_UP', tl.shipped], ['IN_TRANSIT', tl.transit], ['OUT_FOR_DELIVERY', tl.ofd], ['DELIVERED', tl.delivered]] as const) {
      if (!due(when)) return;
      await shipments.manualStatus(sh.id, st, undefined, cour);
    }
  }

  async function settleRefunds(orderId: string, when: number) {
    if (when > NOW) return;
    const pending = await prisma.refund.findMany({ where: { orderId, status: 'PENDING' } });
    for (const r of pending) {
      await payments.processRefund(r.id, { mode: 'manual', reference: ref(r.method === 'CARD' ? 'RFN' : 'BKR') }, pick(accountants));
      const tl = timelines.get(orderId);
      if (tl) tl.refund = when;
    }
  }

  // ── backdate everything to the simulated timeline ──
  log.log('Backdating records to their simulated dates…');
  for (const [orderId, tl] of timelines) {
    const last = Math.max(...Object.values(tl).filter((v): v is number => typeof v === 'number' && v <= NOW));
    const st: Record<string, number | undefined> = {
      PENDING: tl.t0, ON_HOLD: tl.hold, CONFIRMED: tl.conf, PICKING: tl.pick, PACKING: tl.pickDone, READY_FOR_PICKUP: tl.packed, SHIPPED: tl.shipped, IN_TRANSIT: tl.transit,
      OUT_FOR_DELIVERY: tl.ofd, DELIVERY_FAILED: tl.failed, DELIVERED: tl.delivered, RETURNED: tl.returned ?? tl.retCompleted, PARTIALLY_RETURNED: tl.retCompleted, REFUNDED: tl.refund, CANCELLED: tl.cancelled,
    };
    const caseFor = (col: string, map: Record<string, number | undefined>, fallback: number) =>
      Prisma.sql`CASE ${Prisma.raw(col)} ${Prisma.join(Object.entries(map).map(([k, v]) => Prisma.sql`WHEN ${k} THEN ${T(v ?? fallback)}`), ' ')} ELSE ${T(fallback)}::timestamp END`;
    await prisma.$transaction([
      prisma.$executeRaw`UPDATE "orders" SET "createdAt" = ${T(tl.t0)}, "updatedAt" = ${T(last)},
        "confirmedAt" = CASE WHEN "confirmedAt" IS NULL THEN NULL ELSE ${T(tl.conf ?? tl.t0)} END,
        "shippedAt" = CASE WHEN "shippedAt" IS NULL THEN NULL ELSE ${T(tl.shipped)} END,
        "deliveredAt" = CASE WHEN "deliveredAt" IS NULL THEN NULL ELSE ${T(tl.delivered)} END,
        "cancelledAt" = CASE WHEN "cancelledAt" IS NULL THEN NULL ELSE ${T(tl.cancelled)} END,
        "closedAt" = CASE WHEN "closedAt" IS NULL THEN NULL ELSE ${T(tl.returned ?? tl.retCompleted ?? last)} END
        WHERE "id" = ${orderId}`,
      prisma.$executeRaw`UPDATE "order_status_history" SET "createdAt" = ${caseFor('"toStatus"::text', st, tl.t0)} WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "order_notes" SET "createdAt" = ${T(tl.booked ?? tl.t0)} WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "payments" SET "createdAt" = ${T(tl.t0)}, "updatedAt" = ${T(last)},
        "verifiedAt" = CASE WHEN "verifiedAt" IS NULL THEN NULL WHEN "method" = 'COD' THEN ${T(tl.delivered ?? last)} ELSE ${T(tl.paid ?? tl.t0)} END WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "payment_transactions" SET "createdAt" = CASE "type" WHEN 'COD_COLLECTION' THEN ${T(tl.delivered ?? last)} WHEN 'REFUND' THEN ${T(tl.refund ?? last)} ELSE ${T(tl.paid ?? tl.t0)} END WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "stock_reservations" SET "createdAt" = ${T(tl.t0)}, "closedAt" = CASE "status" WHEN 'CONSUMED' THEN ${T(tl.shipped ?? last)} WHEN 'RELEASED' THEN ${T(tl.cancelled ?? last)} ELSE NULL END WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "pick_lists" SET "createdAt" = ${T(tl.pick ?? tl.t0)}, "startedAt" = CASE WHEN "startedAt" IS NULL THEN NULL ELSE ${T((tl.pick ?? tl.t0) + 5 * 60_000)} END, "completedAt" = CASE WHEN "completedAt" IS NULL THEN NULL ELSE ${T(tl.pickDone)} END WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "packing_records" SET "packedAt" = ${T(tl.packed ?? tl.t0)} WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "shipments" SET "createdAt" = ${T(tl.booked ?? tl.t0)}, "bookedAt" = ${T(tl.booked ?? tl.t0)}, "updatedAt" = ${T(last)},
        "pickedUpAt" = CASE WHEN "pickedUpAt" IS NULL THEN NULL ELSE ${T(tl.shipped)} END,
        "deliveredAt" = CASE WHEN "deliveredAt" IS NULL THEN NULL ELSE ${T(tl.delivered)} END,
        "returnedAt" = CASE WHEN "returnedAt" IS NULL THEN NULL ELSE ${T(tl.returned)} END WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "shipment_events" SET "occurredAt" = ${caseFor('"status"::text', { BOOKED: tl.booked, PICKED_UP: tl.shipped, IN_TRANSIT: tl.transit, OUT_FOR_DELIVERY: tl.ofd, DELIVERY_FAILED: tl.failed, DELIVERED: tl.delivered, RETURNED: tl.returned, CANCELLED: tl.cancelled }, tl.booked ?? tl.t0)} WHERE "shipmentId" IN (SELECT "id" FROM "shipments" WHERE "orderId" = ${orderId})`,
      prisma.$executeRaw`UPDATE "coupon_redemptions" SET "createdAt" = ${T(tl.t0)} WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "loyalty_transactions" SET "createdAt" = ${T(tl.delivered ?? tl.t0)} WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "returns" SET "createdAt" = ${T(tl.retCreated ?? tl.returned ?? last)}, "updatedAt" = ${T(last)},
        "approvedAt" = CASE WHEN "approvedAt" IS NULL THEN NULL ELSE ${T((tl.retCreated ?? tl.returned ?? last) + 2 * H)} END,
        "receivedAt" = CASE WHEN "receivedAt" IS NULL THEN NULL ELSE ${T(tl.retReceived)} END,
        "inspectedAt" = CASE WHEN "inspectedAt" IS NULL THEN NULL ELSE ${T(tl.retInspected)} END,
        "completedAt" = CASE WHEN "completedAt" IS NULL THEN NULL ELSE ${T(tl.retCompleted)} END WHERE "orderId" = ${orderId}`,
      prisma.$executeRaw`UPDATE "refunds" SET "createdAt" = ${T(tl.retCompleted ?? tl.cancelled ?? last)}, "processedAt" = CASE WHEN "processedAt" IS NULL THEN NULL ELSE ${T(tl.refund ?? last)} END WHERE "orderId" = ${orderId}`,
    ]);
  }

  // Ledger movements are append-only at runtime; the import re-dates them once, with the guard lifted only inside this transaction.
  log.log('Re-dating ledger entries for imported history…');
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`ALTER TABLE "stock_movements" DISABLE TRIGGER "stock_movements_immutable"`);
    for (const [orderId, tl] of timelines) {
      await tx.$executeRaw`UPDATE "stock_movements" SET "createdAt" = CASE "type" WHEN 'RESERVE' THEN ${T(tl.t0)} WHEN 'RELEASE' THEN ${T(tl.cancelled ?? tl.t0)} WHEN 'SALE' THEN ${T(tl.shipped ?? tl.t0)} ELSE "createdAt" END WHERE "referenceType" = 'ORDER' AND "referenceId" = ${orderId}`;
    }
    for (const [returnId, at] of returnTimes) await tx.$executeRaw`UPDATE "stock_movements" SET "createdAt" = ${T(at)} WHERE "referenceType" = 'RETURN' AND "referenceId" = ${returnId}`;
    for (const [poId, at] of poTimes) await tx.$executeRaw`UPDATE "stock_movements" SET "createdAt" = ${T(at)} WHERE "referenceType" = 'PURCHASE_ORDER' AND "referenceId" = ${poId}`;
    await tx.$executeRawUnsafe(`ALTER TABLE "stock_movements" ENABLE TRIGGER "stock_movements_immutable"`);
  }, { timeout: 600_000 });

  // ── weekly COD settlements per courier (leave the last ~10 days outstanding) ──
  log.log('Recording COD settlements…');
  const collected = await prisma.shipment.findMany({ where: { codStatus: 'COLLECTED', deliveredAt: { lt: new Date(NOW - 10 * DAY) } }, orderBy: { deliveredAt: 'asc' } });
  const groups = new Map<string, typeof collected>();
  for (const sh of collected) {
    const wk = Math.floor((sh.deliveredAt!.getTime() - Date.UTC(2026, 0, 5)) / (7 * DAY));
    const k = `${sh.providerId}|${wk}`;
    groups.set(k, [...(groups.get(k) ?? []), sh]);
  }
  for (const [k, list] of groups) {
    const [providerId, wk] = k.split('|');
    const expected = list.reduce((a, s) => a + Number(s.codCollectedAmount) - Number(s.deliveryFee) - Number(s.codFee), 0);
    const discrepancy = rand() < 0.05 ? -int(50, 400) : 0;
    const reference = ref('PAYOUT');
    const st = await shipments.createSettlement({ providerId, shipmentIds: list.map((x) => x.id), receivedAmount: Math.round((expected + discrepancy) * 100) / 100, reference, note: discrepancy ? 'Short payment — raised with courier' : undefined }, pick(accountants));
    const at = new Date(Date.UTC(2026, 0, 5) + (Number(wk) + 1) * 7 * DAY + 3 * DAY);
    await prisma.$executeRaw`UPDATE "cod_settlements" SET "createdAt" = ${at}, "receivedAt" = ${at} WHERE "id" = ${st.id}`;
    await prisma.$executeRaw`UPDATE "payment_transactions" SET "createdAt" = ${at} WHERE "type" = 'COD_SETTLEMENT' AND "reference" = ${reference}`;
  }

  // ── derived fields ──
  await prisma.$executeRawUnsafe(`UPDATE "customers" c SET "lastOrderAt" = x.last, "createdAt" = LEAST(c."createdAt", x.first) FROM (SELECT "customerId", MAX("createdAt") AS last, MIN("createdAt") AS first FROM "orders" GROUP BY 1) x WHERE x."customerId" = c."id"`);
  await prisma.$executeRawUnsafe(`UPDATE "users" u SET "createdAt" = c."createdAt", "lastLoginAt" = c."lastOrderAt" FROM "customers" c WHERE c."userId" = u."id"`);
  await prisma.$executeRawUnsafe(`UPDATE "products" p SET "ratingAvg" = COALESCE(r.avg, 0), "ratingCount" = COALESCE(r.n, 0) FROM (SELECT "productId", AVG("rating")::numeric(3,2) AS avg, COUNT(*)::int AS n FROM "reviews" WHERE "status" = 'APPROVED' GROUP BY 1) r WHERE r."productId" = p."id"`);
  // Wishlists for registered customers
  const regs = await prisma.customer.findMany({ where: { userId: { not: null } }, select: { id: true } });
  const productIds = [...new Set(variants.map((v) => v.productId))];
  for (const c of regs) for (let i = 0; i < int(0, 4); i++) { const productId = pick(productIds); await prisma.wishlistItem.upsert({ where: { customerId_productId: { customerId: c.id, productId } }, create: { customerId: c.id, productId }, update: {} }); }

  const totals = await prisma.order.groupBy({ by: ['status'], _count: true });
  log.log(`Done. Orders by status: ${totals.map((t) => `${t.status}=${t._count}`).join(', ')}`);
  log.log(`Outcomes simulated: ${JSON.stringify(stats)}`);
  await app.close();
}

const REVIEW: Record<number, [string[], string[]]> = {
  5: [['Perfect fit', 'Excellent quality', 'Love it!', 'Worth every taka', 'Will buy again'], ['Fabric feels premium and the fit is exactly as per the size guide.', 'Delivered quickly and the colour is just like the photos.', 'Bought for Eid and got so many compliments.', 'Very comfortable in this weather. Ordering another colour.', 'Stitching is neat, packaging was lovely.']],
  4: [['Good quality', 'Nice, slightly big', 'Happy with it', 'Comfortable'], ['Good fabric, runs slightly large — size down if between sizes.', 'Colour a little lighter than photos but quality is good.', 'Comfortable and well made. Delivery took 3 days.', 'Nice product, wish there were more colours.']],
  3: [['Okay', 'Average', 'Decent for the price'], ['Fabric is fine but the fit is boxy for me.', 'Decent quality, delivery was late by a day.', 'Okay product, expected a bit thicker material.']],
  2: [['Not as expected', 'Fit issue'], ['Size chart was off for me, had to exchange.', 'Colour faded slightly after first wash.']],
  1: [['Disappointed'], ['Received with a small defect. Support helped with a return.']],
};
const TICKETS: Array<[string, string]> = [
  ['Where is my parcel?', 'Courier says out for delivery since morning but no call yet.'],
  ['Size exchange', 'The shirt is a bit tight, can I get one size up?'],
  ['Payment deducted twice?', 'I see two bKash messages for my order, please check.'],
  ['Change delivery address', 'I will be at my office this week, can you deliver there?'],
  ['Wrong colour received', 'I ordered navy but got black.'],
  ['Bulk order enquiry', 'Need 20 polos for our office team, any discount?'],
  ['Coupon not working', 'SUNRISE10 is not applying at checkout.'],
];

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
