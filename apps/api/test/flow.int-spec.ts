/**
 * Integration tests against a REAL PostgreSQL database (TEST_DATABASE_URL).
 * The database is reset, migrated and seeded (baseline + store dataset) before the suite.
 *
 *   TEST_DATABASE_URL=postgresql://rdsun:rdsun@localhost:54329/rdsun_test pnpm --filter api test
 */
import { ChildProcess, execSync, spawn } from 'node:child_process';
import path from 'node:path';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';

const TEST_DB = process.env.TEST_DATABASE_URL;
const d = TEST_DB ? describe : describe.skip;

d('RD-Sun business flows (integration)', () => {
  let server: ChildProcess;
  let base = '';
  let prisma: PrismaClient;
  let admin: ReturnType<typeof agentFor>;
  const dbName = `rdsun_it_${Date.now()}`;
  const root = new URL(TEST_DB!);

  /** A cookie-jar agent that sends the CSRF header automatically after login. */
  function agentFor() {
    const a = request.agent(base);
    let csrf = '';
    const wrap = (m: 'get' | 'post' | 'put' | 'patch' | 'delete') => (url: string) => a[m](`/v1${url}`).set('x-csrf-token', csrf);
    return {
      raw: a,
      async login(identifier: string, password: string) {
        const r = await a.post('/v1/auth/login').send({ identifier, password, scope: 'staff' });
        if (r.status !== 200) throw new Error(`login ${identifier}: ${r.status} ${JSON.stringify(r.body)}`);
        csrf = (r.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('rd_csrf='))!.split(';')[0].split('=')[1];
        return r;
      },
      get: wrap('get'),
      post: wrap('post'),
      put: wrap('put'),
      patch: wrap('patch'),
      delete: wrap('delete'),
    };
  }

  beforeAll(async () => {
    // Create a brand-new throwaway database for this run (never touches existing data).
    const adminDb = new PrismaClient({ datasourceUrl: TEST_DB });
    await adminDb.$executeRawUnsafe(`CREATE DATABASE "${dbName}"`);
    await adminDb.$disconnect();
    const url = new URL(TEST_DB!);
    url.pathname = `/${dbName}`;
    const cwd = path.resolve(__dirname, '..');
    const port = 4900 + Math.floor(Math.random() * 90);
    const env = { ...process.env, DATABASE_URL: url.toString(), SEED_ADMIN_EMAIL: 'owner@test.local', SEED_ADMIN_PASSWORD: 'TestOwner!2026x', NODE_ENV: 'test' as const, JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-1234', JOBS_ENABLED: 'false', THROTTLE_DISABLED: 'true', REDIS_URL: '', PORT: String(port), APP_URL: 'http://localhost:3000' };
    execSync('npx prisma migrate deploy', { cwd, env, stdio: 'ignore' });
    execSync('npx ts-node --transpile-only prisma/seed.ts', { cwd, env, stdio: 'ignore' });
    execSync('npx ts-node --transpile-only src/cli/seed-store.ts', { cwd, env: { ...env, SEED_CUSTOMERS: '30' }, stdio: 'ignore' });
    server = spawn(process.execPath, ['dist/main.js'], { cwd, env, stdio: 'ignore' });
    base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`${base}/health`)).ok) break;
      } catch {
        /* not up yet */
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    prisma = new PrismaClient({ datasourceUrl: url.toString() });
    admin = agentFor();
    await admin.login('owner@test.local', 'TestOwner!2026x');
  }, 300_000);

  afterAll(async () => {
    server?.kill();
    await prisma?.$disconnect();
    await new Promise((r) => setTimeout(r, 500));
    const adminDb = new PrismaClient({ datasourceUrl: root.toString() });
    await adminDb.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`).catch(() => undefined);
    await adminDb.$disconnect();
  });

  async function freshVariant(qty: number) {
    const v = await prisma.productVariant.findFirstOrThrow({ where: { product: { status: 'ACTIVE' } }, orderBy: { sku: 'asc' }, skip: Math.floor(Math.random() * 60) });
    const wh = await prisma.warehouse.findFirstOrThrow({ where: { isDefault: true } });
    const inv = await prisma.inventory.findUnique({ where: { variantId_warehouseId: { variantId: v.id, warehouseId: wh.id } } });
    await admin.post('/admin/inventory/operations').send({ variantId: v.id, warehouseId: wh.id, operation: 'ADJUST_SET', quantity: (inv?.reserved ?? 0) + qty, reason: 'test setup' }).expect((res) => { if (![201, 400].includes(res.status)) throw new Error(JSON.stringify(res.body)); });
    // Make the default warehouse the only source of this variant, so the test controls total availability exactly.
    for (const other of await prisma.inventory.findMany({ where: { variantId: v.id, NOT: { warehouseId: wh.id } } })) {
      if (other.onHand !== other.reserved) await admin.post('/admin/inventory/operations').send({ variantId: v.id, warehouseId: other.warehouseId, operation: 'ADJUST_SET', quantity: other.reserved, reason: 'test setup' }).expect(201);
    }
    return { v, wh };
  }

  const checkout = (variantId: string, quantity: number, extra: Record<string, unknown> = {}) =>
    request(base)
      .post('/v1/store/checkout')
      .send({ items: [{ variantId, quantity }], name: 'Test Buyer', phone: '01712345678', district: 'Dhaka', area: 'Gulshan', address: 'House 1, Road 2, Gulshan 1', paymentMethod: 'COD', ...extra });

  it('rejects requests without a session and CSRF', async () => {
    await request(base).get('/v1/admin/orders').expect(401);
    await admin.raw.post('/v1/admin/orders/assign').send({ ids: ['x'], userId: null }).expect(403); // cookie auth, no CSRF header
  });

  it('never oversells under concurrent checkouts', async () => {
    const { v, wh } = await freshVariant(5);
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => checkout(v.id, 1, { idempotencyKey: `race-${v.id}-${i}`, phone: `0171${String(1000000 + i).slice(-7)}` })));
    const ok = results.filter((r) => r.status === 201).length;
    expect(ok).toBe(5);
    expect(results.filter((r) => r.status === 409).length).toBe(15);
    const inv = await prisma.inventory.findUniqueOrThrow({ where: { variantId_warehouseId: { variantId: v.id, warehouseId: wh.id } } });
    expect(inv.onHand - inv.reserved).toBe(0);
    const reserved = await prisma.stockReservation.aggregate({ where: { variantId: v.id, status: 'ACTIVE' }, _sum: { quantity: true } });
    expect(reserved._sum.quantity).toBe(inv.reserved);
  }, 60_000);

  it('is idempotent on checkout retries', async () => {
    const { v } = await freshVariant(3);
    const a = await checkout(v.id, 1, { idempotencyKey: 'same-key-123456' }).expect(201);
    const b = await checkout(v.id, 1, { idempotencyKey: 'same-key-123456' }).expect(201);
    expect(b.body.orderNumber).toBe(a.body.orderNumber);
    expect(b.body.replay).toBe(true);
  });

  it('keeps the stock ledger append-only', async () => {
    await expect(prisma.$executeRawUnsafe(`UPDATE "stock_movements" SET "reason" = 'tampered'`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "stock_movements"`)).rejects.toThrow(/append-only/);
  });

  it('enforces non-negative stock at the database level', async () => {
    const inv = await prisma.inventory.findFirstOrThrow();
    await expect(prisma.$executeRawUnsafe(`UPDATE "inventory" SET "onHand" = -1 WHERE "id" = '${inv.id}'`)).rejects.toThrow(/check constraint/);
  });

  it('runs the full COD order lifecycle with correct stock and money', async () => {
    const { v, wh } = await freshVariant(4);
    const before = await prisma.inventory.findUniqueOrThrow({ where: { variantId_warehouseId: { variantId: v.id, warehouseId: wh.id } } });
    const co = await checkout(v.id, 2, { idempotencyKey: `flow-${v.id}` }).expect(201);
    const order = await prisma.order.findUniqueOrThrow({ where: { orderNumber: co.body.orderNumber } });
    expect(order.orderNumber).toMatch(/^RDS-\d{4}-\d{6}$/);
    // Server-side pricing, not client prices
    const itemsNet = Number(order.subtotal) - Number(order.discountTotal);
    expect(Number(order.shippingCharge)).toBe(itemsNet >= 5000 ? 0 : 70);
    expect(Number(order.grandTotal)).toBeCloseTo(itemsNet + Number(order.shippingCharge), 2);

    let inv = await prisma.inventory.findUniqueOrThrow({ where: { id: before.id } });
    expect(inv.reserved).toBe(before.reserved + 2);
    expect(inv.onHand).toBe(before.onHand);

    // Illegal jump is rejected
    await admin.post(`/admin/orders/${order.id}/status`).send({ status: 'DELIVERED' }).expect(409);

    await admin.post(`/admin/orders/${order.id}/status`).send({ status: 'CONFIRMED' }).expect(201);
    const pick = await admin.post('/admin/fulfilment/pick-lists').send({ orderIds: [order.id] }).expect(201);
    expect(pick.body.succeeded).toBe(1);
    const pl = await prisma.pickList.findFirstOrThrow({ where: { orderId: order.id } });
    const bc = await prisma.barcode.findFirstOrThrow({ where: { variantId: v.id, isPrimary: true } });

    // Wrong item is refused
    const other = await prisma.barcode.findFirstOrThrow({ where: { NOT: { variantId: v.id } } });
    const wrong = await admin.post(`/admin/fulfilment/pick-lists/${pl.id}/scan`).send({ code: other.code }).expect(201);
    expect(wrong.body.ok).toBe(false);
    // Completing early is refused
    await admin.post(`/admin/fulfilment/pick-lists/${pl.id}/complete`).expect(409);

    await admin.post(`/admin/fulfilment/pick-lists/${pl.id}/scan`).send({ code: bc.code }).expect(201);
    const s2 = await admin.post(`/admin/fulfilment/pick-lists/${pl.id}/scan`).send({ code: bc.code }).expect(201);
    expect(s2.body.complete).toBe(true);
    await admin.post(`/admin/fulfilment/pick-lists/${pl.id}/complete`).expect(201);

    // Packing with scan verification; mismatch refused, double-pack refused
    await admin.post(`/admin/fulfilment/packing/${order.id}/confirm`).send({ scanned: [bc.code] }).expect(400);
    await admin.post(`/admin/fulfilment/packing/${order.id}/confirm`).send({ scanned: [bc.code, bc.code], weightGrams: 700 }).expect(201);
    await admin.post(`/admin/fulfilment/packing/${order.id}/confirm`).send({}).expect(409);

    // Manual courier booking; duplicate refused
    await admin.post(`/admin/shipments/orders/${order.id}/manual`).send({ providerCode: 'STEADFAST', consignmentId: `CN-${Date.now()}`, deliveryFee: 70, codFee: 10 }).expect(201);
    await admin.post(`/admin/shipments/orders/${order.id}/manual`).send({ providerCode: 'PATHAO', consignmentId: `CN2-${Date.now()}` }).expect(409);
    const shipment = await prisma.shipment.findFirstOrThrow({ where: { orderId: order.id } });

    // Documents render
    const pdf = await admin.get(`/admin/fulfilment/documents/shipping-label?ids=${order.id}`).expect(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    // Handover → stock physically leaves
    await admin.post(`/admin/shipments/${shipment.id}/status`).send({ status: 'PICKED_UP' }).expect(201);
    inv = await prisma.inventory.findUniqueOrThrow({ where: { id: before.id } });
    expect(inv.onHand).toBe(before.onHand - 2);
    expect(inv.reserved).toBe(before.reserved);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('SHIPPED');

    // Delivered → COD collected, awaiting settlement
    await admin.post(`/admin/shipments/${shipment.id}/status`).send({ status: 'DELIVERED' }).expect(201);
    const delivered = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(delivered.status).toBe('DELIVERED');
    expect(delivered.paymentStatus).toBe('PAID');
    const sh = await prisma.shipment.findUniqueOrThrow({ where: { id: shipment.id } });
    expect(sh.codStatus).toBe('COLLECTED');
    expect(Number(sh.codCollectedAmount)).toBe(Number(order.grandTotal));

    // COD settlement with exact expected amount
    const expected = Number(order.grandTotal) - 80;
    const st = await admin.post('/admin/shipments/cod/settlements').send({ providerId: shipment.providerId, shipmentIds: [shipment.id], receivedAmount: expected, reference: 'BANK-REF-1' }).expect(201);
    expect(st.body.status).toBe('RECEIVED');
    await admin.post('/admin/shipments/cod/settlements').send({ providerId: shipment.providerId, shipmentIds: [shipment.id], receivedAmount: expected }).expect(409);

    // Return: one unit sellable → back to on-hand; refund created for prorated amount
    const oi = await prisma.orderItem.findFirstOrThrow({ where: { orderId: order.id } });
    const ret = await admin.post(`/admin/returns/orders/${order.id}`).send({ type: 'RETURN', reason: 'Size too small', items: [{ orderItemId: oi.id, quantity: 1 }] }).expect(201);
    await admin.post(`/admin/returns/${ret.body.id}/receive`).expect(201);
    const ri = await prisma.returnItem.findFirstOrThrow({ where: { returnId: ret.body.id } });
    await admin.post(`/admin/returns/${ret.body.id}/inspect`).send({ warehouseId: wh.id, items: [{ id: ri.id, result: 'SELLABLE' }] }).expect(201);
    inv = await prisma.inventory.findUniqueOrThrow({ where: { id: before.id } });
    expect(inv.onHand).toBe(before.onHand - 1);
    const done = await admin.post(`/admin/returns/${ret.body.id}/complete`).send({ refundMethod: 'BKASH' }).expect(201);
    expect(done.body.status).toBe('COMPLETED');
    const refund = await prisma.refund.findFirstOrThrow({ where: { returnId: ret.body.id } });
    expect(Number(refund.amount)).toBe(Number(oi.unitPrice));
    await admin.post(`/admin/payments/refunds/${refund.id}/process`).send({ mode: 'manual', reference: 'BKASH-TRX-123' }).expect(201);
    const final = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(final.status).toBe('PARTIALLY_RETURNED');
    expect(final.paymentStatus).toBe('PARTIALLY_REFUNDED');

    // Ledger reconciles with inventory row
    const sumLedger = await prisma.stockMovement.aggregate({ where: { variantId: v.id, warehouseId: wh.id }, _sum: { onHandDelta: true, reservedDelta: true } });
    inv = await prisma.inventory.findUniqueOrThrow({ where: { id: before.id } });
    expect(sumLedger._sum.onHandDelta).toBe(inv.onHand);
    expect(sumLedger._sum.reservedDelta).toBe(inv.reserved);

    // P&L recognises the delivered order
    const pl2 = await admin.get('/admin/finance/summary').expect(200);
    expect(pl2.body.pl.deliveredOrders).toBeGreaterThanOrEqual(1);
    expect(pl2.body.pl.refunds).toBeGreaterThan(0);
  }, 120_000);

  it('releases stock when an order is cancelled', async () => {
    const { v, wh } = await freshVariant(2);
    const before = await prisma.inventory.findUniqueOrThrow({ where: { variantId_warehouseId: { variantId: v.id, warehouseId: wh.id } } });
    const co = await checkout(v.id, 2, { idempotencyKey: `cancel-${v.id}` }).expect(201);
    const o = await prisma.order.findUniqueOrThrow({ where: { orderNumber: co.body.orderNumber } });
    await admin.post(`/admin/orders/${o.id}/status`).send({ status: 'CANCELLED', note: 'Customer request' }).expect(201);
    const after = await prisma.inventory.findUniqueOrThrow({ where: { id: before.id } });
    expect(after.reserved).toBe(before.reserved);
    expect(after.onHand).toBe(before.onHand);
    const h = await prisma.orderStatusHistory.findMany({ where: { orderId: o.id }, orderBy: { createdAt: 'asc' } });
    expect(h.map((x) => x.toStatus)).toEqual(['PENDING', 'CANCELLED']);
    expect(h[1].note).toBe('Customer request');
  });

  it('enforces RBAC (warehouse staff cannot change prices or read finance)', async () => {
    const picker = agentFor();
    await picker.login('picker@rdsun.local', 'RdSun!Staff2026');
    await picker.get('/admin/finance/summary').expect(403);
    await picker.post('/admin/products/bulk/price').send({ productIds: ['x'], mode: 'set', value: 1 }).expect(403);
    await picker.get('/admin/fulfilment/pick-lists').expect(200);
  });

  it('rotates refresh tokens and detects reuse', async () => {
    const agent = request.agent(base);
    const login = await agent.post('/v1/auth/login').send({ identifier: 'support@rdsun.local', password: 'RdSun!Staff2026', scope: 'staff' }).expect(200);
    const oldRt = (login.headers['set-cookie'] as unknown as string[]).find((x) => x.startsWith('rd_rt='))!.split(';')[0];
    await agent.post('/v1/auth/refresh').expect(200);
    // replaying the old token kills the session family
    await request(base).post('/v1/auth/refresh').set('Cookie', oldRt).expect(401);
    await agent.post('/v1/auth/refresh').expect(401);
  });

  it('does not expose stock or business data through public QR resolution', async () => {
    const v = await prisma.productVariant.findFirstOrThrow({ where: { product: { status: 'ACTIVE' } } });
    const r = await request(base).get(`/v1/store/q/${v.qrToken}`).expect(200);
    expect(Object.keys(r.body)).toEqual(['slug']);
    await request(base).get(`/v1/admin/scan/${v.qrToken}`).expect(401);
  });
});
