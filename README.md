<p align="center"><img src="apps/web/public/logo.svg" alt="RD-Sun" height="44"></p>

# RD-Sun — Fashion Brand Operating System

RD-Sun is one system for running a clothing brand in Bangladesh. It covers:

- the **storefront** customers shop on
- **orders** and the **warehouse floor**
- **inventory**, with an immutable stock ledger
- **barcodes and QR labels**
- **courier booking**, COD settlement and **payments**
- **purchasing**, **returns**, **CRM** and **finance**
- **reports**

**Stack:** Next.js 15 (App Router, TypeScript, Tailwind, Radix/shadcn-style UI, TanStack Query, React Hook Form + Zod) · NestJS 11 · Prisma 6 · PostgreSQL 17 · Redis/BullMQ · Docker + Caddy.

Architecture, the ER diagram, data-integrity guarantees and the security model are in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

---

## Quick start (local development)

Requirements: Node 20.11+ (22 recommended), pnpm 9+, and PostgreSQL 15+ (Docker or a local install). Redis is optional in development; jobs run in-process without it.

```bash
pnpm install

# 1. Database (pick one)
docker compose -f docker-compose.dev.yml up -d          # Postgres on :54329 (+ Redis)

# 2. Configure the API
cp .env.example apps/api/.env
#   then edit apps/api/.env at minimum:
#   NODE_ENV=development  DATABASE_URL=postgresql://rdsun:rdsun@localhost:54329/rdsun
#   APP_URL=http://localhost:3000  API_PUBLIC_URL=http://localhost:3000/api  CORS_ORIGINS=http://localhost:3000
#   COOKIE_SECURE=false  JWT_ACCESS_SECRET=<32+ random chars>
#   SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD

# 3. Migrate + seed
pnpm db:deploy            # applies migrations (incl. CHECK constraints + ledger trigger)
pnpm db:seed              # roles, permissions, Super Admin, default warehouse, couriers, shipping zones
pnpm db:seed:store        # OPTIONAL store dataset: ~56 products, staff, 450 customers, opening stock
pnpm db:seed:history      # OPTIONAL a year of orders through the real services (~1,600; SEED_ORDERS=…)

# 4. Run
pnpm dev                  # API :4100, web :3000
```

- Storefront: http://localhost:3000
- Admin: http://localhost:3000/admin (log in with `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`)
- Staff accounts (after `db:seed:store`): `farhana@` (owner), `rakib@` (admin), `orders@`, `inventory@`, `picker@`, `packer@`, `courier@`, `accounts@`, `support@` … `@rdsun.local`, password `RdSun!Staff2026`. Sign in as each to see role-based access.
- Customer accounts: ~160 registered customers, password `Customer!2026` (sign in with their phone or email — see Admin → Customers).
- `db:seed:store` and `db:seed:history` are for local/staging environments only and refuse to run with `NODE_ENV=production`.

In development, SMS and email codes (registration OTP, password reset) are printed in the API console when no provider is configured.

### Tests

```bash
pnpm --filter api test                        # unit tests
TEST_DATABASE_URL=postgresql://user:pass@localhost:54329/postgres pnpm --filter api test   # + integration
```

The integration suite creates a throwaway database, migrates and seeds it, then starts the built API (`pnpm --filter api build` first). It exercises:

- concurrency and overselling
- idempotent checkout
- the ledger immutability trigger and DB CHECK constraints
- the full COD lifecycle: order → pick → pack → ship → deliver → COD settlement → return → refund, with ledger reconciliation
- cancellation releasing stock
- RBAC
- refresh-token reuse detection
- QR privacy

It drops the throwaway database afterwards.

---

## Production deployment (single server, Docker)

1. Point your domain's DNS at the server (Ubuntu 22.04+ with Docker installed).
2. Configure and start:
   ```bash
   cp .env.example .env      # set DOMAIN, APP_URL, API_PUBLIC_URL, CORS_ORIGINS, passwords, JWT secret
   docker compose up -d --build
   ```
   Caddy obtains an HTTPS certificate automatically. The API applies database migrations on start.
3. Create the first Super Admin (one time):
   ```bash
   docker compose exec -e SEED_ADMIN_EMAIL=you@brand.com -e SEED_ADMIN_PASSWORD='long-unique-password' api node dist/cli/seed.js
   ```
4. Sign in at `https://your-domain/admin`, then:
   - **Settings**: brand details, shipping zones and charges, payment toggles, label format.
   - **Staff & roles**: add your team. Default roles: Super Admin, Owner, Admin, Order Manager, Inventory Manager, Warehouse Staff, Packing Staff, Courier Manager, Accountant, Support.
   - **Warehouses**: generate the bin grid (Zone → Rack → Shelf → Bin).
   - **Products**: create products or import them. Size × colour variants get SKUs and EAN-13 barcodes automatically.
   - **Inventory → Stock operation**, or **Purchasing → receive a PO**: record your opening stock.
   - **Inventory → Labels**: print barcode/QR labels (PDF for thermal or A4 printers, ZPL for Zebra).

**Backups:** the `backup` service writes a compressed `pg_dump` to `./backups` every 24 hours, verifies it and keeps 14 days. **Copy `./backups` off the server** (S3/R2/Drive) with a cron job or rclone. Restore with `scripts/restore.sh <file>`.

**Product images in production:** set `STORAGE_DRIVER=s3` with any S3-compatible bucket (Cloudflare R2 is inexpensive). Local storage is persisted in the `uploads` volume but isn't recommended for multi-server setups.

**Scaling:** the API is stateless. Run more `api` replicas behind the same Redis; cron jobs take a Redis lock so each tick runs once.

---

## Integrations — what's live and what needs your credentials

All of these are **implemented against the providers' published APIs, but they have not been run with real merchant credentials.** Test each one in the provider's sandbox before going live. The system never fakes a success: without credentials, an option is hidden or refused with a clear message.

| Integration | What it does | Without credentials |
|---|---|---|
| **bKash** (Tokenized Checkout) | create → redirect → execute; falls back to status query; refund API | Hidden at checkout |
| **Nagad** (PG v-0.2.0, RSA) | initialize → complete → verify | Hidden at checkout |
| **SSLCommerz** (cards) | session → redirect → server validation API; IPN; refund API | Hidden at checkout |
| **Cash on delivery** | built-in; collected on delivery; settled per courier statement | Always available (limit configurable) |
| **Steadfast** | create order, status by consignment, webhook (Bearer token) | Use **Record manual booking** |
| **Pathao** | OAuth, create order, order info, webhook (signature) | Manual booking |
| **REDX** | create parcel, parcel info, cancel, webhook (token) | Manual booking |
| **SMS** (BulkSMSBD-compatible) / **SMTP** / **WhatsApp Cloud** | order, shipping and OTP messages via a retrying queue | Logged as *skipped* (never reported as sent) |

**Webhook URLs** to paste into the courier panels are shown under **Settings → Couriers**.

**Payment callbacks** use `API_PUBLIC_URL`, for example `https://your-domain/api/v1/payments/bkash/callback`.

Checklist before accepting real online payments:

1. Run one sandbox payment per gateway and confirm the order shows *Paid* in admin.
2. Run a sandbox refund.
3. Switch the base URLs to live.

The courier status maps (`apps/api/src/modules/couriers/providers/*.provider.ts`) follow the documented statuses. Review them against your account's actual webhook payloads during sandbox testing.

---

## Project layout

```
apps/
  api/                 NestJS API
    prisma/            schema, migrations, baseline seed
    src/cli/           seed.ts (baseline), seed-store.ts, seed-history.ts
    src/modules/       auth, catalog, inventory, barcodes, orders, fulfilment, couriers,
                       payments, storefront, returns, purchasing, customers, finance, reports, …
    test/              unit + integration tests
  web/                 Next.js app
    src/app/(store)/   storefront pages
    src/app/admin/     admin pages
    src/components/    design system (ui/), admin kit, storefront components, brand logo
docs/ARCHITECTURE.md
docker-compose.yml     production stack (postgres, redis, api, web, caddy, backup)
infra/Caddyfile
scripts/backup.sh, restore.sh
```

## Brand

- The logo mark (`apps/web/src/components/brand/logo.tsx`, `public/logo.svg`, `app/icon.svg`) is a sun meeting the horizon: a solid upper half over four tapering bands of reflected light.
- Brand colour is muted bronze (`#A9844D`) in light mode and champagne (`#D2B27A`) in dark mode.
- Typeface is Geist.

---

## Author & copyright

Designed and developed by **Rupam Debnath** — [github.com/Rup4m](https://github.com/Rup4m).

© 2026 Rupam Debnath. All rights reserved. See [LICENSE](LICENSE).
