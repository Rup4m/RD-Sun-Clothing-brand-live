# RD-Sun — Architecture

RD-Sun is a **modular monolith**: one NestJS API (all business logic, one PostgreSQL database) and one Next.js app that serves both the storefront and the admin. Redis backs background jobs and caching. Every external integration (payment gateways, couriers, SMS/email, object storage) sits behind an adapter so it can be swapped or added without touching business code.

```
 Browser ──HTTPS──► Caddy ──► Next.js (storefront + /admin) ──/api/*──► NestJS API ──► PostgreSQL
                                                                         │   ├─► Redis (BullMQ jobs, cache, cron locks)
 Couriers ──webhooks──────────────────────────────────────────────────►  │   ├─► bKash / Nagad / SSLCommerz
 Gateways ──callbacks / IPN ──────────────────────────────────────────►  │   ├─► Steadfast / Pathao / REDX
                                                                             └─► SMTP / SMS gateway / WhatsApp, S3/R2
```

The browser only talks to one origin. Next.js rewrites `/api/*` to the API, so auth cookies are first-party and `httpOnly`, and the browser makes no CORS requests.

## Modules (`apps/api/src/modules`)

| Module | Responsibility |
|---|---|
| `auth` | Login (argon2id), refresh-token rotation with reuse detection, OTP phone/email verification, password reset, sessions, RBAC permission catalogue |
| `admin` | Staff, roles & permission matrix, settings, shipping zones, audit log, message log, notifications, global search |
| `catalog` | Products, variants (size × colour), SKU & EAN-13 generation, images, categories, collections, coupons, reviews, CSV/XLSX import/export, bulk pricing |
| `inventory` | **StockLedgerService** (the only code that changes stock), stock operations, warehouses → zones → racks → shelves → bins, transfers, physical counts, valuation, alerts |
| `barcodes` | Code 128 / EAN-13 / QR rendering, PDF label sheets (thermal 50×30, 38×25, A4 3×8), ZPL for Zebra printers, scanner lookup, public QR resolver |
| `orders` | Server-side pricing, order creation (reservation, coupon limits, idempotency), the order state machine and its side-effects |
| `fulfilment` | Pick lists with bin locations, scan-to-pick, scan-verified packing, invoice / packing slip / 4×6 shipping label PDFs |
| `couriers` | Provider adapters (Steadfast, Pathao, REDX, Manual), idempotent booking, tracking sync, webhook verification, COD settlement |
| `payments` | COD, bKash, Nagad, SSLCommerz, manual payments, refunds, money ledger (`payment_transactions`) |
| `storefront` | Public catalog (cached), cart (guest + account), checkout, tracking, customer account, wishlist, reviews, contact |
| `returns` | Return/exchange lifecycle with quality inspection → restock / damaged / rejected |
| `purchasing` | Suppliers, purchase orders, partial goods receiving at landed cost (weighted-average costing), supplier payments, purchase returns |
| `customers` | CRM: profiles, segments, notes, loyalty, support tickets |
| `finance` / `reports` | P&L (recognised on delivery), outstanding money, 19 reports with CSV/XLSX/PDF export, dashboard analytics |
| `notifications` | In-app notifications (permission-targeted), outbound messaging queue (SMS/email/WhatsApp) |
| `jobs` | BullMQ queue (or in-process fallback), cron: reservation expiry, courier tracking sync, stock alerts, cleanup |
| `audit` | Append-only audit log and automatic staff-activity logging for every state-changing request |

## Data-integrity guarantees

| Risk | How it is prevented |
|---|---|
| Overselling under concurrency | Reservation is a single conditional `UPDATE inventory … WHERE onHand + Δ >= 0 AND reserved + Δ <= onHand + Δ RETURNING`. No read-modify-write window. Tested with 20 parallel checkouts for 5 units: exactly 5 succeed. |
| Negative stock | Same guard plus `CHECK` constraints (`onHand >= 0`, `reserved >= 0`, `reserved <= onHand`, `damaged >= 0`). |
| Untraceable stock changes | Every change writes an immutable `stock_movements` row with before/after balances, reason, reference and actor. A database trigger blocks `UPDATE` and `DELETE` on the ledger and on `audit_logs`. |
| Duplicate orders | Client idempotency key (unique) on checkout. Retries return the original order. |
| Duplicate shipments | Partial unique index: one live shipment per order. The booking row is claimed before calling the courier, and the order number is sent as the merchant invoice. |
| Double packing / picking | Conditional status claims (`updateMany … where status = X`) plus a unique `packing_records.orderId`. |
| Fake payments | An order is marked paid only after server-to-server verification (bKash execute/query, Nagad verify, SSLCommerz validation API) **and** an amount match. Gateway transaction ids are unique, so a payment can't be applied twice. |
| Coupon over-use | Atomic `UPDATE … WHERE usedCount < usageLimit`. |
| Refund over-payment | `CHECK (refundedAmount <= paidAmount)` plus a service-level refundable-balance check. |
| Floating-point money | `Decimal(12,2)` everywhere, `Prisma.Decimal` arithmetic, half-up rounding. |
| Price tampering | The client never sends prices. Every total is recomputed from the database at checkout. |
| Order history drift | `order_items` snapshot name, SKU, variant, unit price **and unit cost** at purchase time. |

## Order lifecycle

```mermaid
stateDiagram-v2
  [*] --> PENDING: checkout (stock reserved)
  PENDING --> CONFIRMED
  CONFIRMED --> PROCESSING
  CONFIRMED --> PICKING: pick list created
  PROCESSING --> PICKING
  PICKING --> PACKING: all items scanned
  PACKING --> READY_FOR_PICKUP: packing confirmed
  READY_FOR_PICKUP --> SHIPPED: courier pickup (stock deducted)
  SHIPPED --> IN_TRANSIT
  IN_TRANSIT --> OUT_FOR_DELIVERY
  OUT_FOR_DELIVERY --> DELIVERED: COD collected
  OUT_FOR_DELIVERY --> DELIVERY_FAILED
  DELIVERY_FAILED --> OUT_FOR_DELIVERY
  DELIVERY_FAILED --> RETURNED: RTO → return created for inspection
  DELIVERED --> PARTIALLY_RETURNED
  DELIVERED --> RETURNED
  RETURNED --> REFUNDED
  PENDING --> CANCELLED: stock released
  CONFIRMED --> CANCELLED
  READY_FOR_PICKUP --> CANCELLED
  PENDING --> ON_HOLD
  ON_HOLD --> CONFIRMED
```

Order status and payment status are independent. For example, an order can be `DELIVERED` / `PAID` while its shipment's COD is still `COLLECTED` (held by the courier) until the settlement is recorded (`SETTLED`).

**Stock semantics:** checkout → `RESERVE` (reserved +q) · cancel/expiry → `RELEASE` · courier pickup → `SALE` (on-hand −q, reserved −q) · return inspection → `RETURN_RESTOCK` (on-hand +q) or `RETURN_DAMAGED` (damaged +q). Rejected returns never touch stock.

## Entity-relationship diagram (core)

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : has
  permissions ||--o{ role_permissions : in
  users ||--o| staff : "is"
  users ||--o| customers : "is"
  users ||--o{ sessions : "refresh tokens"

  product_categories ||--o{ products : contains
  collections ||--o{ products : groups
  products ||--o{ product_variants : "size x colour"
  products ||--o{ product_images : has
  product_variants ||--o{ barcodes : identified_by
  products ||--o{ reviews : receives

  warehouses ||--o{ warehouse_zones : has
  warehouse_zones ||--o{ warehouse_racks : has
  warehouse_racks ||--o{ warehouse_shelves : has
  warehouse_shelves ||--o{ warehouse_bins : has
  product_variants ||--o{ stock_locations : stored_in
  warehouse_bins ||--o{ stock_locations : holds
  product_variants ||--o{ inventory : "stock per warehouse"
  warehouses ||--o{ inventory : holds
  product_variants ||--o{ stock_movements : "immutable ledger"
  stock_transfers ||--o{ stock_transfer_items : moves
  inventory_audits ||--o{ inventory_audit_items : counts

  suppliers ||--o{ purchase_orders : supplies
  purchase_orders ||--o{ purchase_order_items : lines
  purchase_orders ||--o{ goods_receipts : received_by
  suppliers ||--o{ supplier_payments : paid

  customers ||--o{ customer_addresses : has
  customers ||--o{ orders : places
  customers ||--o| carts : owns
  carts ||--o{ cart_items : contains
  coupons ||--o{ coupon_redemptions : used_in
  orders ||--o{ order_items : "snapshot lines"
  orders ||--o{ order_status_history : timeline
  orders ||--o{ stock_reservations : reserves
  orders ||--o{ pick_lists : picked_via
  orders ||--o| packing_records : packed
  orders ||--o{ shipments : shipped_by
  courier_providers ||--o{ shipments : carries
  shipments ||--o{ shipment_events : tracking
  cod_settlements ||--o{ shipments : settles
  orders ||--o{ payments : "gateway attempts"
  orders ||--o{ payment_transactions : "money ledger"
  orders ||--o{ refunds : refunded_by
  orders ||--o{ returns : returned_via
  returns ||--o{ return_items : lines
  users ||--o{ notifications : receives
  users ||--o{ audit_logs : performed
```

The complete schema (≈60 tables, all keys, indexes and enums) is in [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma). Constraints Prisma can't express (CHECKs, partial unique indexes, ledger trigger) are in [`migrations/20261130000100_integrity`](../apps/api/prisma/migrations/20261130000100_integrity/migration.sql).

## Security

- Passwords: argon2id. Accounts lock after 5 failed logins for 15 minutes. Login responses are generic, so they don't reveal which accounts exist.
- Sessions: 15-minute JWT access cookie plus a 30-day rotating refresh cookie (stored only as SHA-256). Reuse of a rotated token revokes the whole session family. All cookies are `httpOnly`, `SameSite=Lax` and `Secure` in production.
- CSRF: double-submit token (`rd_csrf` cookie ⇄ `x-csrf-token` header) required on every cookie-authenticated mutation.
- RBAC: every admin endpoint declares its permissions (`@Permissions`). The UI hides what you can't use, but the API is the authority. Prices can be edited only with `pricing.write`, and cost and finance data are hidden without the finance permissions.
- Input: Zod validation on every body and query, and Prisma parameterised queries (raw SQL uses tagged templates or bound `$n` parameters only).
- Uploads: images are validated by magic bytes (not the client MIME type), capped at 5 MB, and stored under random keys.
- Exports: CSV formula injection is neutralised.
- Rate limiting (global plus stricter limits on login, OTP, checkout and tracking), Helmet headers, request IDs, and trust-proxy-aware IPs.
- Webhooks: Steadfast uses a Bearer token, Pathao a signature header, and REDX a secret query token. Payloads are stored and de-duplicated by hash.
- QR labels encode an opaque random token. Public scans reveal only the product page; stock data needs a staff session.
- Secrets live only in environment variables. Card data never touches RD-Sun (gateways host the payment pages).

## Development phases — status

| Phase | Scope | Status |
|---|---|---|
| 1 | Architecture, schema, auth, RBAC | ✅ Implemented & tested |
| 2 | Catalog, variants, categories, images | ✅ |
| 3 | Inventory, warehouses, ledger, barcodes, QR | ✅ |
| 4 | Storefront, cart, checkout, orders | ✅ |
| 5 | Admin OMS, picking, packing | ✅ |
| 6 | Couriers & payments | ✅ Adapters implemented; **live/sandbox credential testing is still required** (see README) |
| 7 | Returns, refunds, CRM, accounting | ✅ |
| 8 | Reports, analytics, notifications, automation | ✅ |
| 9 | Security & integration tests, deployment | ✅ 26 automated tests on real PostgreSQL; Docker/Caddy/backup config |
