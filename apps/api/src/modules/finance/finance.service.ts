import { Injectable } from '@nestjs/common';
import { ExpenseCategory, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const n = (v: unknown) => Number(v ?? 0);

/**
 * Profit & loss on an accrual-style basis with revenue recognised on DELIVERY:
 *
 *   Gross sales         Σ list value of items on orders delivered in period
 * − Item discounts      product markdowns + manual discounts
 * − Coupon discounts
 * = Net merchandise sales
 * + Delivery charges billed to customers
 * − Refunds processed in period
 * = Net revenue
 * − COGS                Σ unitCost × qty of delivered items (cost snapshot at sale)
 * + Restocked returns   cost value of sellable returns put back into stock
 * = Gross profit
 * − Courier fees        delivery + COD fees on shipments booked in period (including failed/returned)
 * − Gateway fees        verified online payment fees
 * − Inventory losses    stock marked damaged, manual stock-outs and count shrinkage at cost
 *                       (damaged customer returns are NOT counted again: their cost is already in COGS)
 * − Operating expenses  marketing, packaging, staff, rent, …
 * = Estimated net profit
 *
 * Supplier payments are cash-flow (inventory purchases), not P&L expenses; they're shown separately.
 */
@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService) {}

  async profitAndLoss(from: Date, to: Date) {
    const [sales] = await this.prisma.$queryRaw<Array<{ orders: bigint; gross: unknown; itemDisc: unknown; coupon: unknown; shipping: unknown; cogs: unknown; units: bigint }>>`
      SELECT COUNT(DISTINCT o."id") AS orders,
             COALESCE(SUM(o."subtotal"), 0) AS gross,
             COALESCE(SUM(o."discountTotal"), 0) AS "itemDisc",
             COALESCE(SUM(o."couponDiscount"), 0) AS coupon,
             COALESCE(SUM(o."shippingCharge"), 0) AS shipping,
             COALESCE((SELECT SUM(oi."unitCost" * oi."quantity") FROM "order_items" oi JOIN "orders" o2 ON o2."id" = oi."orderId" WHERE o2."deliveredAt" BETWEEN ${from} AND ${to}), 0) AS cogs,
             COALESCE((SELECT SUM(oi."quantity") FROM "order_items" oi JOIN "orders" o2 ON o2."id" = oi."orderId" WHERE o2."deliveredAt" BETWEEN ${from} AND ${to}), 0) AS units
        FROM "orders" o
       WHERE o."deliveredAt" BETWEEN ${from} AND ${to}`;

    const [refunds, courier, gateway, restock, losses, expenses, supplierPaid, purchases, cod] = await Promise.all([
      this.prisma.refund.aggregate({ where: { status: 'PROCESSED', processedAt: { gte: from, lte: to } }, _sum: { amount: true }, _count: true }),
      this.prisma.shipment.aggregate({ where: { bookedAt: { gte: from, lte: to }, status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, _sum: { deliveryFee: true, codFee: true }, _count: true }),
      this.prisma.payment.aggregate({ where: { status: 'SUCCEEDED', verifiedAt: { gte: from, lte: to } }, _sum: { gatewayFee: true } }),
      this.prisma.$queryRaw<[{ v: unknown }]>`SELECT COALESCE(SUM("onHandDelta" * COALESCE("unitCost",0)),0) AS v FROM "stock_movements" WHERE "type" = 'RETURN_RESTOCK' AND "createdAt" BETWEEN ${from} AND ${to}`,
      this.prisma.$queryRaw<[{ v: unknown }]>`
        SELECT COALESCE(SUM(CASE
                 WHEN m."type" = 'DAMAGED' THEN m."damagedDelta"
                 WHEN m."type" IN ('ADJUSTMENT_OUT','AUDIT_ADJUSTMENT','STOCK_OUT') AND m."onHandDelta" < 0 THEN -m."onHandDelta"
                 WHEN m."type" IN ('AUDIT_ADJUSTMENT','ADJUSTMENT_IN') AND m."onHandDelta" > 0 THEN -m."onHandDelta"
                 ELSE 0 END * COALESCE(m."unitCost", v."costPrice")), 0) AS v
          FROM "stock_movements" m JOIN "product_variants" v ON v."id" = m."variantId"
         WHERE m."createdAt" BETWEEN ${from} AND ${to}
           AND m."type" IN ('DAMAGED','ADJUSTMENT_OUT','AUDIT_ADJUSTMENT','STOCK_OUT','ADJUSTMENT_IN')`,
      this.prisma.expense.groupBy({ by: ['category'], where: { deletedAt: null, date: { gte: from, lte: to } }, _sum: { amount: true } }),
      this.prisma.supplierPayment.aggregate({ where: { paidAt: { gte: from, lte: to } }, _sum: { amount: true } }),
      this.prisma.goodsReceiptItem.findMany({ where: { receipt: { receivedAt: { gte: from, lte: to } } }, include: { poItem: { select: { unitCost: true } } } }),
      this.prisma.paymentTransaction.aggregate({ where: { type: 'COD_SETTLEMENT', createdAt: { gte: from, lte: to } }, _sum: { amount: true } }),
    ]);

    const gross = n(sales.gross);
    const itemDisc = n(sales.itemDisc);
    const coupon = n(sales.coupon);
    const netMerch = gross - itemDisc - coupon;
    const shippingIncome = n(sales.shipping);
    const refundTotal = n(refunds._sum.amount);
    const netRevenue = netMerch + shippingIncome - refundTotal;
    const cogs = n(sales.cogs);
    const restocked = n(restock[0].v);
    const grossProfit = netRevenue - cogs + restocked;
    const courierFees = n(courier._sum.deliveryFee) + n(courier._sum.codFee);
    const gatewayFees = n(gateway._sum.gatewayFee);
    const inventoryLosses = n(losses[0].v);
    const expenseByCat = Object.fromEntries(expenses.map((e) => [e.category, n(e._sum.amount)])) as Partial<Record<ExpenseCategory, number>>;
    const opex = Object.values(expenseByCat).reduce((a, b) => a + (b ?? 0), 0);
    const netProfit = grossProfit - courierFees - gatewayFees - inventoryLosses - opex;

    return {
      period: { from, to },
      deliveredOrders: Number(sales.orders),
      unitsSold: Number(sales.units),
      grossSales: gross,
      itemDiscounts: itemDisc,
      couponDiscounts: coupon,
      netMerchandiseSales: netMerch,
      shippingIncome,
      refunds: refundTotal,
      refundCount: refunds._count,
      netRevenue,
      cogs,
      restockedReturns: restocked,
      grossProfit,
      grossMargin: netRevenue ? grossProfit / netRevenue : 0,
      courierFees,
      shipmentsBooked: courier._count,
      gatewayFees,
      inventoryLosses,
      expenses: expenseByCat,
      operatingExpenses: opex,
      netProfit,
      netMargin: netRevenue ? netProfit / netRevenue : 0,
      cashflow: {
        supplierPayments: n(supplierPaid._sum.amount),
        inventoryPurchasedAtCost: purchases.reduce((a, r) => a + r.quantity * n(r.poItem.unitCost), 0),
        codSettlementsReceived: n(cod._sum.amount),
      },
    };
  }

  /** Daily / monthly series used by the finance page and P&L report. */
  async series(from: Date, to: Date, bucket: 'day' | 'month') {
    const trunc = Prisma.raw(`'${bucket}'`);
    const rows = await this.prisma.$queryRaw<Array<{ b: Date; revenue: unknown; orders: bigint; cogs: unknown }>>`
      SELECT date_trunc(${trunc}, o."deliveredAt" AT TIME ZONE 'Asia/Dhaka') AS b,
             SUM(o."grandTotal" - o."shippingCharge") AS revenue,
             COUNT(*) AS orders,
             SUM((SELECT SUM(oi."unitCost" * oi."quantity") FROM "order_items" oi WHERE oi."orderId" = o."id")) AS cogs
        FROM "orders" o
       WHERE o."deliveredAt" BETWEEN ${from} AND ${to}
       GROUP BY 1 ORDER BY 1`;
    const exp = await this.prisma.$queryRaw<Array<{ b: Date; amount: unknown }>>`
      SELECT date_trunc(${trunc}, "date") AS b, SUM("amount") AS amount FROM "expenses" WHERE "deletedAt" IS NULL AND "date" BETWEEN ${from} AND ${to} GROUP BY 1`;
    return rows.map((r) => ({ bucket: r.b, revenue: n(r.revenue), orders: Number(r.orders), cogs: n(r.cogs), grossProfit: n(r.revenue) - n(r.cogs), expenses: n(exp.find((e) => e.b.getTime() === r.b.getTime())?.amount) }));
  }

  async outstanding() {
    const [codInTransit, codAwaiting, supplierBalance, refundsPending, unpaidOnline] = await Promise.all([
      this.prisma.shipment.aggregate({ where: { codStatus: 'PENDING', status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, _sum: { codAmount: true }, _count: true }),
      this.prisma.shipment.aggregate({ where: { codStatus: 'COLLECTED' }, _sum: { codCollectedAmount: true, deliveryFee: true, codFee: true }, _count: true }),
      this.prisma.$queryRaw<[{ v: unknown }]>`SELECT COALESCE(SUM("total" - "paidAmount"),0) AS v FROM "purchase_orders" WHERE "status" NOT IN ('DRAFT','CANCELLED')`,
      this.prisma.refund.aggregate({ where: { status: 'PENDING' }, _sum: { amount: true }, _count: true }),
      this.prisma.order.aggregate({ where: { paymentStatus: { in: ['PENDING', 'PARTIALLY_PAID'] }, status: { notIn: ['CANCELLED'] } }, _sum: { grandTotal: true }, _count: true }),
    ]);
    return {
      codInTransit: { amount: n(codInTransit._sum.codAmount), count: codInTransit._count },
      codAwaitingSettlement: { amount: n(codAwaiting._sum.codCollectedAmount), fees: n(codAwaiting._sum.deliveryFee) + n(codAwaiting._sum.codFee), count: codAwaiting._count },
      supplierPayable: n(supplierBalance[0].v),
      refundsPending: { amount: n(refundsPending._sum.amount), count: refundsPending._count },
      onlinePaymentsPending: { amount: n(unpaidOnline._sum.grandTotal), count: unpaidOnline._count },
    };
  }
}
