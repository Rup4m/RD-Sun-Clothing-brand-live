import { Body, Controller, Delete, Get, Param, Post, Put, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions, hasPermission } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { Forbidden } from '../../common/utils/errors';
import { sendExport } from '../../common/utils/export';
import { PageQuery, paged, resolveRange } from '../../common/utils/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FinanceService } from '../finance/finance.service';
import { DashboardService } from './dashboard.service';
import { REPORTS, ReportsService } from './reports.service';

const RangeQ = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  categoryId: z.string().optional(),
  productId: z.string().optional(),
  staffId: z.string().optional(),
  status: z.string().optional(),
  days: z.coerce.number().int().min(7).max(730).optional(),
  bucket: z.enum(['day', 'month', 'year']).default('day'),
  format: z.enum(['json', 'csv', 'xlsx', 'pdf']).default('json'),
});
type RangeQ = z.infer<typeof RangeQ>;

const FINANCE_REPORTS = new Set(['profit-loss', 'expenses', 'courier-expenses', 'inventory-valuation']);

@Controller('admin')
export class ReportsController {
  constructor(
    private readonly reports: ReportsService,
    private readonly dashboard: DashboardService,
    private readonly finance: FinanceService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ─── dashboard ───
  @Get('dashboard')
  @Permissions('dashboard.view')
  async overview(@Query(zod(RangeQ)) q: RangeQ, @CurrentUser() user: AuthUser) {
    const { from, to } = resolveRange(q.from, q.to, 30);
    const fin = hasPermission(user, 'dashboard.finance');
    const [overview, series, best, categories, couriers, activity] = await Promise.all([
      this.dashboard.overview(from, to, { finance: fin, categoryId: q.categoryId, staffId: q.staffId }),
      this.dashboard.salesSeries(from, to, q.bucket, q.categoryId),
      this.dashboard.bestSellers(from, to, 5),
      this.dashboard.categoryPerformance(from, to),
      this.dashboard.courierPerformance(from, to),
      this.dashboard.recentActivity(10),
    ]);
    const strip = <T extends { sales?: unknown }>(rows: T[]) => (fin ? rows : rows.map(({ sales: _s, ...r }) => r));
    return { range: { from, to }, ...overview, series: fin ? series : series.map(({ sales: _s, ...r }) => r), bestSellers: strip(best), categories: strip(categories), couriers, activity, financeVisible: fin };
  }

  @Get('dashboard/series')
  @Permissions('dashboard.view')
  async series(@Query(zod(RangeQ)) q: RangeQ, @CurrentUser() user: AuthUser) {
    const def = q.bucket === 'year' ? 365 * 5 : q.bucket === 'month' ? 365 : 30;
    const { from, to } = resolveRange(q.from, q.to, def);
    const s = await this.dashboard.salesSeries(from, to, q.bucket, q.categoryId);
    return hasPermission(user, 'dashboard.finance') ? s : s.map(({ sales: _s, ...r }) => r);
  }

  // ─── reports ───
  @Get('reports')
  @Permissions('reports.view')
  catalogue(@CurrentUser() user: AuthUser) {
    return REPORTS.filter((r) => !FINANCE_REPORTS.has(r.key) || hasPermission(user, 'finance.read'));
  }

  @Get('reports/:key')
  @Permissions('reports.view')
  async run(@Param('key') key: string, @Query(zod(RangeQ)) q: RangeQ, @CurrentUser() user: AuthUser, @Res() res: Response) {
    if (FINANCE_REPORTS.has(key) && !hasPermission(user, 'finance.read')) throw Forbidden('Financial reports require finance.read');
    if (q.format !== 'json' && !hasPermission(user, 'reports.export')) throw Forbidden('Exporting requires reports.export');
    const { from, to } = resolveRange(q.from, q.to, 30);
    const r = await this.reports.run(key, { from, to, categoryId: q.categoryId, productId: q.productId, staffId: q.staffId, days: q.days });
    if (q.format === 'json') return res.json({ ...r, columns: r.columns.map((c) => ({ key: c.key, header: c.header, numeric: !!c.numeric })), range: { from, to } });
    await this.audit.log({ actorId: user.id, action: 'report.export', entityType: 'Report', entityId: key, summary: `${q.format} ${from.toISOString().slice(0, 10)}..${to.toISOString().slice(0, 10)}` });
    await sendExport(res, q.format, key, r.rows, r.columns, `${r.title} · ${from.toISOString().slice(0, 10)} – ${to.toISOString().slice(0, 10)}`);
  }

  // ─── finance ───
  @Get('finance/summary')
  @Permissions('finance.read')
  async summary(@Query(zod(RangeQ)) q: RangeQ) {
    const { from, to } = resolveRange(q.from, q.to, 30);
    const [pl, series, outstanding] = await Promise.all([this.finance.profitAndLoss(from, to), this.finance.series(from, to, q.bucket === 'year' ? 'month' : q.bucket), this.finance.outstanding()]);
    return { pl, series, outstanding };
  }

  @Get('finance/expenses')
  @Permissions('finance.read')
  async expenses(@Query(zod(PageQuery.extend({ category: z.string().optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional() }))) q: PageQuery & { category?: string; from?: Date; to?: Date }) {
    const where = { deletedAt: null, ...(q.category ? { category: q.category as never } : {}), ...(q.from || q.to ? { date: { gte: q.from, lte: q.to } } : {}), ...(q.q ? { description: { contains: q.q, mode: 'insensitive' as const } } : {}) };
    const [items, total, sum] = await Promise.all([
      this.prisma.expense.findMany({ where, orderBy: { date: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.expense.count({ where }),
      this.prisma.expense.aggregate({ where, _sum: { amount: true } }),
    ]);
    return { ...paged(items, total, q), total_amount: Number(sum._sum.amount ?? 0) };
  }

  private ExpenseInput = z.object({
    category: z.enum(['MARKETING', 'PACKAGING', 'STAFF', 'RENT', 'UTILITIES', 'COURIER', 'PAYMENT_FEES', 'SOFTWARE', 'LOGISTICS', 'OTHER']),
    amount: z.coerce.number().positive().max(100_000_000),
    date: z.coerce.date(),
    description: z.string().trim().min(2).max(300),
    vendor: z.string().max(120).optional().nullable(),
    reference: z.string().max(80).optional().nullable(),
    paymentMethod: z.string().max(30).optional().nullable(),
  });

  @Post('finance/expenses')
  @Permissions('expenses.manage')
  async createExpense(@Body() body: unknown, @CurrentUser() user: AuthUser) {
    const b = this.ExpenseInput.parse(body);
    const e = await this.prisma.expense.create({ data: { ...b, createdById: user.id } });
    await this.audit.log({ actorId: user.id, action: 'expense.create', entityType: 'Expense', entityId: e.id, summary: `${b.category} ${b.amount}` });
    return e;
  }

  @Put('finance/expenses/:id')
  @Permissions('expenses.manage')
  async updateExpense(@Param('id') id: string, @Body() body: unknown, @CurrentUser() user: AuthUser) {
    const b = this.ExpenseInput.parse(body);
    const before = await this.prisma.expense.findUniqueOrThrow({ where: { id } });
    const e = await this.prisma.expense.update({ where: { id }, data: b });
    await this.audit.log({ actorId: user.id, action: 'expense.update', entityType: 'Expense', entityId: id, before: { amount: before.amount, category: before.category }, after: { amount: e.amount, category: e.category } });
    return e;
  }

  @Delete('finance/expenses/:id')
  @Permissions('expenses.manage')
  async deleteExpense(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    await this.prisma.expense.update({ where: { id }, data: { deletedAt: new Date() } });
    await this.audit.log({ actorId: user.id, action: 'expense.delete', entityType: 'Expense', entityId: id });
    return { ok: true };
  }
}
