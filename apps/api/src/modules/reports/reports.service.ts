import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { ExportColumn } from '../../common/utils/export';
import { NotFound } from '../../common/utils/errors';
import { FinanceService } from '../finance/finance.service';

const n = (v: unknown) => Number(v ?? 0);
type Row = Record<string, unknown>;
export interface ReportResult {
  key: string;
  title: string;
  columns: ExportColumn<Row>[];
  rows: Row[];
  summary?: Record<string, number | string>;
  chart?: { type: 'bar' | 'line'; x: string; y: string[] };
}

export interface ReportParams {
  from: Date;
  to: Date;
  categoryId?: string;
  productId?: string;
  staffId?: string;
  days?: number;
}

const money = (key: string, header: string): ExportColumn<Row> => ({ key, header, numeric: true, width: 12, value: (r) => n(r[key]).toFixed(2) });
const num = (key: string, header: string): ExportColumn<Row> => ({ key, header, numeric: true, width: 10 });
const txt = (key: string, header: string, width = 18): ExportColumn<Row> => ({ key, header, width });

/** Sales are counted from order placement unless cancelled; revenue in P&L is recognised on delivery. */
const SOLD = `o."status" NOT IN ('CANCELLED')`;

export const REPORTS: Array<{ key: string; title: string; group: string; description: string }> = [
  { key: 'sales-by-date', title: 'Sales by date', group: 'Sales', description: 'Daily orders, units and net sales (excl. cancelled)' },
  { key: 'sales-by-category', title: 'Sales by category', group: 'Sales', description: 'Units, net sales and margin per category' },
  { key: 'sales-by-product', title: 'Sales by product', group: 'Sales', description: 'Units, revenue, cost and margin per product' },
  { key: 'sales-by-size', title: 'Sales by size', group: 'Sales', description: 'Units sold per size' },
  { key: 'sales-by-color', title: 'Sales by colour', group: 'Sales', description: 'Units sold per colour' },
  { key: 'best-sellers', title: 'Best-selling variants', group: 'Sales', description: 'Top 50 SKUs by units sold' },
  { key: 'payments', title: 'Payment methods', group: 'Sales', description: 'Orders and value by payment method & status' },
  { key: 'cancellations', title: 'Order cancellations', group: 'Orders', description: 'Cancelled orders with reasons' },
  { key: 'returns', title: 'Returns & exchanges', group: 'Orders', description: 'Returns with reasons and inspection outcomes' },
  { key: 'courier-performance', title: 'Courier performance', group: 'Orders', description: 'Delivery success, failure, return rate and average delivery time' },
  { key: 'staff-activity', title: 'Staff productivity', group: 'Orders', description: 'Status changes, picks and packs per staff member' },
  { key: 'low-stock', title: 'Low stock', group: 'Inventory', description: 'Variants at or below reorder level' },
  { key: 'slow-moving', title: 'Slow-moving inventory', group: 'Inventory', description: 'In-stock variants with low sell-through in period' },
  { key: 'dead-stock', title: 'Dead stock', group: 'Inventory', description: 'Stock with no sales in the last N days (default 90)' },
  { key: 'inventory-valuation', title: 'Inventory valuation', group: 'Inventory', description: 'On-hand units × cost per variant' },
  { key: 'customers', title: 'Top customers', group: 'Customers', description: 'Customers ranked by spend in period' },
  { key: 'profit-loss', title: 'Profit & loss', group: 'Finance', description: 'Revenue, COGS, fees, expenses and net profit' },
  { key: 'expenses', title: 'Expenses', group: 'Finance', description: 'Expenses by category and date' },
  { key: 'courier-expenses', title: 'Courier expenses', group: 'Finance', description: 'Courier delivery & COD fees by provider' },
];

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: FinanceService,
  ) {}

  async run(key: string, p: ReportParams): Promise<ReportResult> {
    const { from, to } = p;
    const meta = REPORTS.find((r) => r.key === key);
    if (!meta) throw NotFound('Report');
    const cat = p.categoryId ?? null;
    const prod = p.productId ?? null;
    switch (key) {
      case 'sales-by-date': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT to_char(date_trunc('day', o."createdAt" AT TIME ZONE 'Asia/Dhaka'), 'YYYY-MM-DD') AS date,
                  COUNT(DISTINCT o."id")::int AS orders,
                  COALESCE(SUM(oi."quantity"),0)::int AS units,
                  COALESCE(SUM(oi."lineTotal"),0) AS "netSales",
                  COALESCE(SUM(oi."unitCost" * oi."quantity"),0) AS cost
             FROM "orders" o JOIN "order_items" oi ON oi."orderId" = o."id"
             JOIN "products" p ON p."id" = oi."productId"
            WHERE ${SOLD} AND o."createdAt" BETWEEN $1 AND $2
              AND ($3::text IS NULL OR p."categoryId" = $3) AND ($4::text IS NULL OR oi."productId" = $4)
            GROUP BY 1 ORDER BY 1`, from, to, cat, prod);
        return { key, title: meta.title, rows, columns: [txt('date', 'Date', 12), num('orders', 'Orders'), num('units', 'Units'), money('netSales', 'Net sales'), money('cost', 'Cost')], chart: { type: 'bar', x: 'date', y: ['netSales'] }, summary: { orders: rows.reduce((a, r) => a + n(r.orders), 0), netSales: rows.reduce((a, r) => a + n(r.netSales), 0) } };
      }
      case 'sales-by-category':
      case 'sales-by-product':
      case 'sales-by-size':
      case 'sales-by-color': {
        const dim = { 'sales-by-category': `c."name"`, 'sales-by-product': `oi."productName"`, 'sales-by-size': `oi."size"`, 'sales-by-color': `oi."color"` }[key];
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT ${dim} AS label, COUNT(DISTINCT o."id")::int AS orders, SUM(oi."quantity")::int AS units, SUM(oi."returnedQty")::int AS returned,
                  SUM(oi."lineTotal") AS "netSales", SUM(oi."unitCost" * oi."quantity") AS cost, SUM(oi."lineTotal") - SUM(oi."unitCost" * oi."quantity") AS margin
             FROM "order_items" oi JOIN "orders" o ON o."id" = oi."orderId"
             JOIN "products" p ON p."id" = oi."productId" JOIN "product_categories" c ON c."id" = p."categoryId"
            WHERE ${SOLD} AND o."createdAt" BETWEEN $1 AND $2
              AND ($3::text IS NULL OR p."categoryId" = $3) AND ($4::text IS NULL OR oi."productId" = $4)
            GROUP BY 1 ORDER BY units DESC`, from, to, cat, prod);
        return { key, title: meta.title, rows, columns: [txt('label', key.replace('sales-by-', '').replace(/^\w/, (c) => c.toUpperCase()), 26), num('orders', 'Orders'), num('units', 'Units'), num('returned', 'Returned'), money('netSales', 'Net sales'), money('cost', 'Cost'), money('margin', 'Margin')], chart: { type: 'bar', x: 'label', y: ['units'] } };
      }
      case 'best-sellers': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT oi."sku", oi."productName" AS product, oi."color", oi."size", SUM(oi."quantity")::int AS units, SUM(oi."lineTotal") AS "netSales"
             FROM "order_items" oi JOIN "orders" o ON o."id" = oi."orderId" JOIN "products" p ON p."id" = oi."productId"
            WHERE ${SOLD} AND o."createdAt" BETWEEN $1 AND $2 AND ($3::text IS NULL OR p."categoryId" = $3)
            GROUP BY 1,2,3,4 ORDER BY units DESC LIMIT 50`, from, to, cat);
        return { key, title: meta.title, rows, columns: [txt('sku', 'SKU', 20), txt('product', 'Product', 26), txt('color', 'Colour', 10), txt('size', 'Size', 6), num('units', 'Units'), money('netSales', 'Net sales')], chart: { type: 'bar', x: 'sku', y: ['units'] } };
      }
      case 'payments': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT o."paymentMethod" AS method, o."paymentStatus" AS status, COUNT(*)::int AS orders, SUM(o."grandTotal") AS value, SUM(o."paidAmount") AS paid, SUM(o."refundedAmount") AS refunded
             FROM "orders" o WHERE o."createdAt" BETWEEN $1 AND $2 GROUP BY 1,2 ORDER BY 1,2`, from, to);
        return { key, title: meta.title, rows, columns: [txt('method', 'Method', 12), txt('status', 'Status', 16), num('orders', 'Orders'), money('value', 'Order value'), money('paid', 'Paid'), money('refunded', 'Refunded')] };
      }
      case 'cancellations': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT o."orderNumber", to_char(o."cancelledAt", 'YYYY-MM-DD HH24:MI') AS "cancelledAt", o."shippingName" AS customer, o."paymentMethod" AS method, o."grandTotal" AS value, COALESCE(o."cancelReason", '') AS reason
             FROM "orders" o WHERE o."status" = 'CANCELLED' AND o."cancelledAt" BETWEEN $1 AND $2 ORDER BY o."cancelledAt" DESC`, from, to);
        const total = await this.prisma.order.count({ where: { createdAt: { gte: from, lte: to } } });
        return { key, title: meta.title, rows, columns: [txt('orderNumber', 'Order', 16), txt('cancelledAt', 'Cancelled', 16), txt('customer', 'Customer'), txt('method', 'Method', 8), money('value', 'Value'), txt('reason', 'Reason', 30)], summary: { cancelled: rows.length, cancellationRate: total ? Math.round((rows.length / total) * 1000) / 10 : 0 } };
      }
      case 'returns': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT r."returnNo", r."type", r."status", o."orderNumber", r."reason", oi."sku", ri."quantity"::int AS qty, ri."inspectionResult" AS inspection, r."refundAmount" AS refund, to_char(r."createdAt", 'YYYY-MM-DD') AS date
             FROM "returns" r JOIN "return_items" ri ON ri."returnId" = r."id" JOIN "order_items" oi ON oi."id" = ri."orderItemId" JOIN "orders" o ON o."id" = r."orderId"
            WHERE r."createdAt" BETWEEN $1 AND $2 ORDER BY r."createdAt" DESC`, from, to);
        return { key, title: meta.title, rows, columns: [txt('returnNo', 'Return', 12), txt('date', 'Date', 10), txt('type', 'Type', 9), txt('status', 'Status', 12), txt('orderNumber', 'Order', 16), txt('sku', 'SKU', 18), num('qty', 'Qty'), txt('inspection', 'Inspection', 10), txt('reason', 'Reason', 24)] };
      }
      case 'courier-performance': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT cp."name" AS courier, COUNT(*)::int AS shipments,
                  COUNT(*) FILTER (WHERE s."status" IN ('DELIVERED','PARTIAL_DELIVERED'))::int AS delivered,
                  COUNT(*) FILTER (WHERE s."status" = 'DELIVERY_FAILED')::int AS failed,
                  COUNT(*) FILTER (WHERE s."status" IN ('RETURNED','RETURNING'))::int AS returned,
                  COUNT(*) FILTER (WHERE s."status" IN ('BOOKED','PICKED_UP','IN_TRANSIT','OUT_FOR_DELIVERY'))::int AS active,
                  ROUND(AVG(EXTRACT(EPOCH FROM (s."deliveredAt" - s."bookedAt"))/86400) FILTER (WHERE s."deliveredAt" IS NOT NULL)::numeric, 1) AS "avgDays",
                  SUM(s."deliveryFee" + s."codFee") AS fees
             FROM "shipments" s JOIN "courier_providers" cp ON cp."id" = s."providerId"
            WHERE s."bookedAt" BETWEEN $1 AND $2 AND s."status" NOT IN ('CANCELLED','BOOKING_FAILED')
            GROUP BY 1 ORDER BY shipments DESC`, from, to);
        const withRates = rows.map((r) => ({ ...r, successRate: n(r.shipments) ? Math.round((n(r.delivered) / n(r.shipments)) * 1000) / 10 : 0, returnRate: n(r.shipments) ? Math.round((n(r.returned) / n(r.shipments)) * 1000) / 10 : 0, avgDays: n(r.avgDays) }));
        return { key, title: meta.title, rows: withRates, columns: [txt('courier', 'Courier'), num('shipments', 'Shipments'), num('delivered', 'Delivered'), num('failed', 'Failed'), num('returned', 'Returned'), num('active', 'Active'), num('successRate', 'Success %'), num('returnRate', 'Return %'), num('avgDays', 'Avg days'), money('fees', 'Fees')], chart: { type: 'bar', x: 'courier', y: ['successRate'] } };
      }
      case 'staff-activity': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT COALESCE(u."name", h."actorName", 'System') AS staff,
                  COUNT(*) FILTER (WHERE h."toStatus" = 'CONFIRMED')::int AS confirmed,
                  COUNT(*) FILTER (WHERE h."toStatus" = 'PACKING')::int AS picked,
                  COUNT(*) FILTER (WHERE h."toStatus" = 'READY_FOR_PICKUP')::int AS packed,
                  COUNT(*) FILTER (WHERE h."toStatus" = 'CANCELLED')::int AS cancelled,
                  COUNT(*)::int AS "statusChanges"
             FROM "order_status_history" h LEFT JOIN "users" u ON u."id" = h."actorId"
            WHERE h."createdAt" BETWEEN $1 AND $2 AND ($3::text IS NULL OR h."actorId" = $3)
            GROUP BY 1 ORDER BY "statusChanges" DESC`, from, to, p.staffId ?? null);
        return { key, title: meta.title, rows, columns: [txt('staff', 'Staff'), num('confirmed', 'Confirmed'), num('picked', 'Picked'), num('packed', 'Packed'), num('cancelled', 'Cancelled'), num('statusChanges', 'All changes')] };
      }
      case 'low-stock': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT v."sku", p."name" AS product, v."color", v."size", COALESCE(SUM(i."onHand"),0)::int AS "onHand", COALESCE(SUM(i."reserved"),0)::int AS reserved,
                  COALESCE(SUM(i."onHand" - i."reserved"),0)::int AS available, v."reorderLevel"::int AS "reorderLevel"
             FROM "product_variants" v JOIN "products" p ON p."id" = v."productId" AND p."deletedAt" IS NULL AND p."status" <> 'ARCHIVED'
             LEFT JOIN "inventory" i ON i."variantId" = v."id"
            WHERE v."deletedAt" IS NULL AND ($1::text IS NULL OR p."categoryId" = $1)
            GROUP BY v."id", p."name" HAVING COALESCE(SUM(i."onHand" - i."reserved"),0) <= v."reorderLevel" ORDER BY available ASC`, cat);
        return { key, title: meta.title, rows, columns: [txt('sku', 'SKU', 20), txt('product', 'Product', 26), txt('color', 'Colour', 10), txt('size', 'Size', 6), num('onHand', 'On hand'), num('reserved', 'Reserved'), num('available', 'Available'), num('reorderLevel', 'Reorder lvl')] };
      }
      case 'slow-moving': {
        const days = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400_000));
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `WITH sold AS (SELECT oi."variantId", SUM(oi."quantity")::int AS units FROM "order_items" oi JOIN "orders" o ON o."id" = oi."orderId" WHERE ${SOLD} AND o."createdAt" BETWEEN $1 AND $2 GROUP BY 1),
                stock AS (SELECT "variantId", SUM("onHand")::int AS on_hand FROM "inventory" GROUP BY 1)
           SELECT v."sku", p."name" AS product, v."color", v."size", s.on_hand AS "onHand", COALESCE(sold.units,0) AS sold,
                  ROUND(COALESCE(sold.units,0)::numeric / NULLIF(s.on_hand + COALESCE(sold.units,0),0) * 100, 1) AS "sellThrough",
                  CASE WHEN COALESCE(sold.units,0) = 0 THEN NULL ELSE ROUND(s.on_hand / (sold.units::numeric / $3), 0) END AS "daysOfCover",
                  s.on_hand * v."costPrice" AS "stockValue"
             FROM stock s JOIN "product_variants" v ON v."id" = s."variantId" JOIN "products" p ON p."id" = v."productId"
             LEFT JOIN sold ON sold."variantId" = s."variantId"
            WHERE s.on_hand > 0 AND ($4::text IS NULL OR p."categoryId" = $4)
            ORDER BY "sellThrough" ASC NULLS FIRST, "stockValue" DESC LIMIT 200`, from, to, days, cat);
        return { key, title: meta.title, rows: rows.map((r) => ({ ...r, sellThrough: n(r.sellThrough), daysOfCover: r.daysOfCover == null ? '∞' : n(r.daysOfCover) })), columns: [txt('sku', 'SKU', 20), txt('product', 'Product', 24), txt('color', 'Colour', 10), txt('size', 'Size', 6), num('onHand', 'On hand'), num('sold', 'Sold'), num('sellThrough', 'Sell-through %'), num('daysOfCover', 'Days cover'), money('stockValue', 'Stock value')] };
      }
      case 'dead-stock': {
        const days = p.days ?? 90;
        const since = new Date(Date.now() - days * 86400_000);
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT v."sku", p."name" AS product, v."color", v."size", SUM(i."onHand")::int AS "onHand", SUM(i."onHand") * v."costPrice" AS "stockValue",
                  (SELECT to_char(MAX(o."createdAt"), 'YYYY-MM-DD') FROM "order_items" oi JOIN "orders" o ON o."id" = oi."orderId" WHERE oi."variantId" = v."id" AND ${SOLD}) AS "lastSold"
             FROM "inventory" i JOIN "product_variants" v ON v."id" = i."variantId" JOIN "products" p ON p."id" = v."productId"
            WHERE NOT EXISTS (SELECT 1 FROM "order_items" oi JOIN "orders" o ON o."id" = oi."orderId" WHERE oi."variantId" = v."id" AND o."createdAt" >= $1 AND ${SOLD})
              AND v."createdAt" < $1 AND ($2::text IS NULL OR p."categoryId" = $2)
            GROUP BY v."id", p."name" HAVING SUM(i."onHand") > 0 ORDER BY "stockValue" DESC`, since, cat);
        return { key, title: `${meta.title} (no sales in ${days} days)`, rows, columns: [txt('sku', 'SKU', 20), txt('product', 'Product', 26), txt('color', 'Colour', 10), txt('size', 'Size', 6), num('onHand', 'On hand'), money('stockValue', 'Value at cost'), txt('lastSold', 'Last sold', 12)], summary: { variants: rows.length, value: rows.reduce((a, r) => a + n(r.stockValue), 0) } };
      }
      case 'inventory-valuation': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT v."sku", p."name" AS product, c."name" AS category, v."color", v."size", SUM(i."onHand")::int AS "onHand", SUM(i."damaged")::int AS damaged, v."costPrice" AS "unitCost",
                  SUM(i."onHand") * v."costPrice" AS "costValue", SUM(i."onHand") * v."sellingPrice" AS "retailValue"
             FROM "inventory" i JOIN "product_variants" v ON v."id" = i."variantId" JOIN "products" p ON p."id" = v."productId" JOIN "product_categories" c ON c."id" = p."categoryId"
            WHERE ($1::text IS NULL OR p."categoryId" = $1)
            GROUP BY v."id", p."name", c."name" HAVING SUM(i."onHand") + SUM(i."damaged") > 0 ORDER BY "costValue" DESC`, cat);
        return { key, title: meta.title, rows, columns: [txt('sku', 'SKU', 20), txt('product', 'Product', 24), txt('category', 'Category', 14), txt('color', 'Colour', 10), txt('size', 'Size', 6), num('onHand', 'On hand'), num('damaged', 'Damaged'), money('unitCost', 'Unit cost'), money('costValue', 'Cost value'), money('retailValue', 'Retail value')], summary: { units: rows.reduce((a, r) => a + n(r.onHand), 0), costValue: rows.reduce((a, r) => a + n(r.costValue), 0), retailValue: rows.reduce((a, r) => a + n(r.retailValue), 0) } };
      }
      case 'customers': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT c."name", c."phone", COUNT(o."id")::int AS orders, COUNT(o."id") FILTER (WHERE o."status" = 'DELIVERED')::int AS delivered,
                  COUNT(o."id") FILTER (WHERE o."status" = 'CANCELLED')::int AS cancelled, COALESCE(SUM(o."grandTotal") FILTER (WHERE o."status" <> 'CANCELLED'),0) AS spend
             FROM "customers" c JOIN "orders" o ON o."customerId" = c."id"
            WHERE o."createdAt" BETWEEN $1 AND $2 GROUP BY c."id" ORDER BY spend DESC LIMIT 200`, from, to);
        const [newC, total] = await Promise.all([this.prisma.customer.count({ where: { createdAt: { gte: from, lte: to } } }), this.prisma.customer.count()]);
        return { key, title: meta.title, rows, columns: [txt('name', 'Customer', 20), txt('phone', 'Phone', 14), num('orders', 'Orders'), num('delivered', 'Delivered'), num('cancelled', 'Cancelled'), money('spend', 'Spend')], summary: { newCustomers: newC, totalCustomers: total } };
      }
      case 'profit-loss': {
        const pl = await this.finance.profitAndLoss(from, to);
        const lines: Array<[string, number]> = [
          ['Gross sales', pl.grossSales], ['Item discounts', -pl.itemDiscounts], ['Coupon discounts', -pl.couponDiscounts], ['Net merchandise sales', pl.netMerchandiseSales],
          ['Delivery charges billed', pl.shippingIncome], ['Refunds', -pl.refunds], ['Net revenue', pl.netRevenue], ['Cost of goods sold', -pl.cogs], ['Restocked returns (cost)', pl.restockedReturns],
          ['Gross profit', pl.grossProfit], ['Courier fees', -pl.courierFees], ['Payment gateway fees', -pl.gatewayFees], ['Inventory losses', -pl.inventoryLosses],
          ...Object.entries(pl.expenses).map(([k, v]) => [`Expense: ${k.toLowerCase()}`, -(v ?? 0)] as [string, number]),
          ['Estimated net profit', pl.netProfit],
        ];
        return { key, title: meta.title, rows: lines.map(([line, amount]) => ({ line, amount })), columns: [txt('line', 'Line', 40), money('amount', 'Amount (BDT)')], summary: { netRevenue: pl.netRevenue, grossProfit: pl.grossProfit, netProfit: pl.netProfit, grossMarginPct: Math.round(pl.grossMargin * 1000) / 10 } };
      }
      case 'expenses': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT to_char("date", 'YYYY-MM-DD') AS date, "category", "description", COALESCE("vendor",'') AS vendor, "amount" FROM "expenses" WHERE "deletedAt" IS NULL AND "date" BETWEEN $1 AND $2 ORDER BY "date" DESC`, from, to);
        return { key, title: meta.title, rows, columns: [txt('date', 'Date', 10), txt('category', 'Category', 12), txt('description', 'Description', 30), txt('vendor', 'Vendor', 16), money('amount', 'Amount')], summary: { total: rows.reduce((a, r) => a + n(r.amount), 0) } };
      }
      case 'courier-expenses': {
        const rows = await this.prisma.$queryRawUnsafe<Row[]>(
          `SELECT cp."name" AS courier, COUNT(*)::int AS shipments, SUM(s."deliveryFee") AS "deliveryFees", SUM(s."codFee") AS "codFees", SUM(s."deliveryFee" + s."codFee") AS total,
                  ROUND(AVG(s."deliveryFee" + s."codFee"), 2) AS "avgPerParcel"
             FROM "shipments" s JOIN "courier_providers" cp ON cp."id" = s."providerId"
            WHERE s."bookedAt" BETWEEN $1 AND $2 AND s."status" NOT IN ('CANCELLED','BOOKING_FAILED') GROUP BY 1 ORDER BY total DESC`, from, to);
        return { key, title: meta.title, rows, columns: [txt('courier', 'Courier'), num('shipments', 'Shipments'), money('deliveryFees', 'Delivery fees'), money('codFees', 'COD fees'), money('total', 'Total'), money('avgPerParcel', 'Avg / parcel')] };
      }
    }
    throw NotFound('Report');
  }
}
