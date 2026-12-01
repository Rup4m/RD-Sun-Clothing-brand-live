import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

const n = (v: unknown) => Number(v ?? 0);

/** Every figure here is computed from real rows — nothing is estimated or fabricated. */
@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(from: Date, to: Date, opts: { finance: boolean; categoryId?: string; staffId?: string; status?: string }) {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const baseWhere: Prisma.OrderWhereInput = {
      ...(opts.categoryId ? { items: { some: { product: { categoryId: opts.categoryId } } } } : {}),
      ...(opts.staffId ? { assignedToId: opts.staffId } : {}),
    };
    const rangeWhere: Prisma.OrderWhereInput = { ...baseWhere, createdAt: { gte: from, lte: to } };

    const [statusCounts, today, period, delivered, customers, products, inv, lowOut, codPending, recent, payBreakdown] = await Promise.all([
      this.prisma.order.groupBy({ by: ['status'], where: rangeWhere, _count: true }),
      this.prisma.order.aggregate({ where: { ...baseWhere, createdAt: { gte: todayStart }, status: { not: 'CANCELLED' } }, _sum: { grandTotal: true }, _count: true }),
      this.prisma.order.aggregate({ where: { ...rangeWhere, status: { not: 'CANCELLED' } }, _sum: { grandTotal: true }, _count: true, _avg: { grandTotal: true } }),
      this.prisma.order.aggregate({ where: { ...baseWhere, deliveredAt: { gte: from, lte: to } }, _sum: { grandTotal: true, refundedAmount: true }, _count: true }),
      this.prisma.customer.count(),
      this.prisma.product.count({ where: { deletedAt: null, status: { not: 'ARCHIVED' } } }),
      this.prisma.inventory.aggregate({ _sum: { onHand: true, reserved: true, damaged: true } }),
      this.prisma.$queryRaw<[{ low: bigint; out: bigint }]>`
        SELECT COUNT(*) FILTER (WHERE avail > 0 AND avail <= lvl) AS low, COUNT(*) FILTER (WHERE avail <= 0) AS out FROM (
          SELECT v."reorderLevel" AS lvl, COALESCE(SUM(i."onHand" - i."reserved"),0) AS avail
            FROM "product_variants" v JOIN "products" p ON p."id" = v."productId" AND p."status" = 'ACTIVE' AND p."deletedAt" IS NULL
            LEFT JOIN "inventory" i ON i."variantId" = v."id" WHERE v."deletedAt" IS NULL AND v."isActive" GROUP BY v."id") t`,
      this.prisma.shipment.aggregate({ where: { codStatus: { in: ['PENDING', 'COLLECTED'] } }, _sum: { codAmount: true, codCollectedAmount: true }, _count: true }),
      this.prisma.order.findMany({ where: baseWhere, orderBy: { createdAt: 'desc' }, take: 8, select: { id: true, orderNumber: true, shippingName: true, status: true, paymentMethod: true, paymentStatus: true, grandTotal: true, createdAt: true } }),
      this.prisma.order.groupBy({ by: ['paymentMethod'], where: { ...rangeWhere, status: { not: 'CANCELLED' } }, _count: true, _sum: { grandTotal: true } }),
    ]);

    const counts = Object.fromEntries(statusCounts.map((s) => [s.status, s._count])) as Record<string, number>;
    const sumOf = (...ks: string[]) => ks.reduce((a, k) => a + (counts[k] ?? 0), 0);
    const kpis = {
      totalOrders: Object.values(counts).reduce((a, b) => a + b, 0),
      pending: sumOf('PENDING'),
      confirmed: sumOf('CONFIRMED'),
      processing: sumOf('PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP'),
      shipped: sumOf('SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'),
      delivered: sumOf('DELIVERED'),
      cancelled: sumOf('CANCELLED'),
      returned: sumOf('RETURNED', 'PARTIALLY_RETURNED'),
      onHold: sumOf('ON_HOLD', 'DELIVERY_FAILED'),
      totalCustomers: customers,
      totalProducts: products,
      inventoryUnits: inv._sum.onHand ?? 0,
      reservedUnits: inv._sum.reserved ?? 0,
      damagedUnits: inv._sum.damaged ?? 0,
      lowStock: Number(lowOut[0].low),
      outOfStock: Number(lowOut[0].out),
      codPendingCount: codPending._count,
      ...(opts.finance
        ? {
            todaySales: n(today._sum.grandTotal),
            todayOrders: today._count,
            bookedSales: n(period._sum.grandTotal),
            averageOrderValue: n(period._avg.grandTotal),
            deliveredRevenue: n(delivered._sum.grandTotal) - n(delivered._sum.refundedAmount),
            codPendingAmount: n(codPending._sum.codAmount),
          }
        : { todayOrders: today._count }),
    };

    return {
      kpis,
      statusCounts: counts,
      recentOrders: recent,
      paymentBreakdown: payBreakdown.map((p) => ({ method: p.paymentMethod, orders: p._count, ...(opts.finance ? { value: n(p._sum.grandTotal) } : {}) })),
    };
  }

  async salesSeries(from: Date, to: Date, bucket: 'day' | 'month' | 'year', categoryId?: string) {
    const unit = Prisma.raw(`'${bucket}'`);
    const rows = await this.prisma.$queryRaw<Array<{ b: Date; orders: bigint; sales: unknown; units: bigint }>>`
      SELECT date_trunc(${unit}, o."createdAt" AT TIME ZONE 'Asia/Dhaka') AS b, COUNT(DISTINCT o."id") AS orders, SUM(oi."lineTotal") AS sales, SUM(oi."quantity") AS units
        FROM "orders" o JOIN "order_items" oi ON oi."orderId" = o."id" JOIN "products" p ON p."id" = oi."productId"
       WHERE o."status" <> 'CANCELLED' AND o."createdAt" BETWEEN ${from} AND ${to}
         AND (${categoryId ?? null}::text IS NULL OR p."categoryId" = ${categoryId ?? null})
       GROUP BY 1 ORDER BY 1`;
    // Fill gaps so charts don't lie about empty days.
    const out: Array<{ date: string; orders: number; sales: number; units: number }> = [];
    const cur = new Date(from);
    const key = (d: Date) => (bucket === 'day' ? d.toISOString().slice(0, 10) : bucket === 'month' ? d.toISOString().slice(0, 7) : d.toISOString().slice(0, 4));
    const map = new Map(rows.map((r) => [key(new Date(r.b)), r]));
    let guard = 0;
    while (cur <= to && guard++ < 1000) {
      const k = key(cur);
      if (!out.find((o) => o.date === k)) {
        const r = map.get(k);
        out.push({ date: k, orders: Number(r?.orders ?? 0), sales: n(r?.sales), units: Number(r?.units ?? 0) });
      }
      if (bucket === 'day') cur.setDate(cur.getDate() + 1);
      else if (bucket === 'month') cur.setMonth(cur.getMonth() + 1, 1);
      else cur.setFullYear(cur.getFullYear() + 1, 0, 1);
    }
    return out;
  }

  async bestSellers(from: Date, to: Date, limit = 5) {
    return this.prisma.$queryRaw<Array<{ productId: string; name: string; units: number; sales: unknown; image: string | null }>>`
      SELECT oi."productId", MAX(oi."productName") AS name, SUM(oi."quantity")::int AS units, SUM(oi."lineTotal") AS sales, MAX(oi."imageUrl") AS image
        FROM "order_items" oi JOIN "orders" o ON o."id" = oi."orderId"
       WHERE o."status" <> 'CANCELLED' AND o."createdAt" BETWEEN ${from} AND ${to}
       GROUP BY 1 ORDER BY units DESC LIMIT ${limit}`;
  }

  async categoryPerformance(from: Date, to: Date) {
    return this.prisma.$queryRaw<Array<{ category: string; units: number; sales: unknown }>>`
      SELECT c."name" AS category, SUM(oi."quantity")::int AS units, SUM(oi."lineTotal") AS sales
        FROM "order_items" oi JOIN "orders" o ON o."id" = oi."orderId" JOIN "products" p ON p."id" = oi."productId" JOIN "product_categories" c ON c."id" = p."categoryId"
       WHERE o."status" <> 'CANCELLED' AND o."createdAt" BETWEEN ${from} AND ${to}
       GROUP BY 1 ORDER BY sales DESC`;
  }

  async courierPerformance(from: Date, to: Date) {
    return this.prisma.$queryRaw<Array<{ courier: string; shipments: number; delivered: number; failed: number; returned: number }>>`
      SELECT cp."name" AS courier, COUNT(*)::int AS shipments,
             COUNT(*) FILTER (WHERE s."status" IN ('DELIVERED','PARTIAL_DELIVERED'))::int AS delivered,
             COUNT(*) FILTER (WHERE s."status" = 'DELIVERY_FAILED')::int AS failed,
             COUNT(*) FILTER (WHERE s."status" IN ('RETURNED','RETURNING'))::int AS returned
        FROM "shipments" s JOIN "courier_providers" cp ON cp."id" = s."providerId"
       WHERE s."bookedAt" BETWEEN ${from} AND ${to} AND s."status" NOT IN ('CANCELLED','BOOKING_FAILED')
       GROUP BY 1 ORDER BY shipments DESC`;
  }

  async recentActivity(limit = 10) {
    return this.prisma.orderStatusHistory.findMany({ orderBy: { createdAt: 'desc' }, take: limit, include: { order: { select: { id: true, orderNumber: true } } } });
  }
}
