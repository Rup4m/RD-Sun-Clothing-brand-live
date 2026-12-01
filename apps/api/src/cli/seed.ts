/**
 * BASELINE SEED — safe for production. Idempotent (re-runnable).
 * Creates: permissions, default roles, the first Super Admin, a default warehouse,
 * courier providers, shipping zones and default settings. Contains no catalog, customer or order data.
 *
 *   Dev:  SEED_ADMIN_EMAIL=you@brand.com SEED_ADMIN_PASSWORD='a-long-password' pnpm db:seed
 *   Prod: docker compose exec -e SEED_ADMIN_EMAIL=... -e SEED_ADMIN_PASSWORD=... api node dist/cli/seed.js
 */
import { PrismaClient } from '@prisma/client';
import { hash } from '@node-rs/argon2';
import { DEFAULT_ROLES, PERMISSIONS } from '../modules/auth/permissions';

const prisma = new PrismaClient();

const DHAKA_METRO = ['Dhaka'];
const DHAKA_SUBURBS = ['Gazipur', 'Narayanganj', 'Savar', 'Keraniganj'];

async function main() {
  // 1. permissions
  for (const [key, v] of Object.entries(PERMISSIONS)) {
    await prisma.permission.upsert({ where: { key }, create: { key, module: v.module, description: v.description }, update: { module: v.module, description: v.description } });
  }
  const allPerms = await prisma.permission.findMany();

  // 2. roles (only create; never overwrite permissions an owner has customised)
  for (const r of DEFAULT_ROLES) {
    const existing = await prisma.role.findUnique({ where: { key: r.key } });
    if (existing) continue;
    const keys = r.permissions === '*' ? allPerms.map((p) => p.key) : r.permissions;
    await prisma.role.create({
      data: { key: r.key, name: r.name, description: r.description, isSystem: true, permissions: { create: allPerms.filter((p) => keys.includes(p.key)).map((p) => ({ permissionId: p.id })) } },
    });
  }
  // super_admin always has every permission (new permissions get added on re-seed)
  const sa = await prisma.role.findUniqueOrThrow({ where: { key: 'super_admin' } });
  for (const p of allPerms) await prisma.rolePermission.upsert({ where: { roleId_permissionId: { roleId: sa.id, permissionId: p.id } }, create: { roleId: sa.id, permissionId: p.id }, update: {} });

  // 3. first super admin
  const email = process.env.SEED_ADMIN_EMAIL?.toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (email && password) {
    if (password.length < 12) throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters');
    const u = await prisma.user.findUnique({ where: { email } });
    if (!u) {
      await prisma.user.create({
        data: {
          type: 'STAFF', name: 'Owner', email, status: 'ACTIVE', emailVerifiedAt: new Date(),
          passwordHash: await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 }),
          staff: { create: { employeeCode: 'EMP-0001', designation: 'Owner' } },
          roles: { create: [{ roleId: sa.id }] },
        },
      });
      await prisma.counter.upsert({ where: { key: 'staff' }, create: { key: 'staff', value: 1 }, update: {} });
      console.log(`✔ Super Admin created: ${email}`);
    } else console.log(`• Super Admin ${email} already exists`);
  } else {
    console.log('• SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD not set — skipping admin creation');
  }

  // 4. default warehouse
  if ((await prisma.warehouse.count()) === 0) {
    await prisma.warehouse.create({ data: { code: 'DHK', name: 'Dhaka Main Warehouse', isDefault: true, priority: 1 } });
    console.log('✔ Default warehouse DHK created');
  }

  // 5. courier providers (credentials come from env vars, never the DB)
  const couriers = [
    { code: 'STEADFAST', name: 'Steadfast Courier', trackingUrl: 'https://steadfast.com.bd/t/{code}' },
    { code: 'PATHAO', name: 'Pathao Courier', trackingUrl: 'https://merchant.pathao.com/tracking?consignment_id={code}' },
    { code: 'REDX', name: 'REDX', trackingUrl: 'https://redx.com.bd/track-parcel/?trackingId={code}' },
    { code: 'MANUAL', name: 'Manual / Other courier', trackingUrl: null },
  ];
  for (const c of couriers) await prisma.courierProvider.upsert({ where: { code: c.code }, create: c, update: {} });

  // 6. shipping zones (edit in Settings → Shipping)
  if ((await prisma.shippingZone.count()) === 0) {
    await prisma.shippingZone.createMany({
      data: [
        { name: 'Inside Dhaka', districts: DHAKA_METRO, charge: 70, estimatedDays: '1–2 days', freeShippingThreshold: 5000 },
        { name: 'Dhaka suburbs', districts: DHAKA_SUBURBS, charge: 100, estimatedDays: '2–3 days', freeShippingThreshold: 5000 },
        { name: 'Outside Dhaka', districts: [], charge: 130, estimatedDays: '3–5 days', isDefault: true, freeShippingThreshold: 6000 },
      ],
    });
    console.log('✔ Shipping zones created');
  }

  // 7. default settings
  const defaults: Record<string, object> = {
    brand: { name: 'RD-Sun', tagline: 'Wear the light.', supportPhone: '', supportEmail: '', address: 'Dhaka, Bangladesh' },
  };
  for (const [key, value] of Object.entries(defaults)) await prisma.setting.upsert({ where: { key }, create: { key, value }, update: {} });

  console.log('✔ Baseline seed complete');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
