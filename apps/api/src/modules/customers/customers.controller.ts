import { Body, Controller, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { BadRequest, NotFound } from '../../common/utils/errors';
import { sendExport } from '../../common/utils/export';
import { BdPhone, normalizeBdPhone } from '../../common/utils/misc';
import { paged } from '../../common/utils/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

const CustomerQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  q: z.string().trim().max(80).optional(),
  segment: z.enum(['new', 'repeat', 'vip', 'at_risk', 'high_return', 'blocked']).optional(),
  sort: z.enum(['createdAt', 'totalSpent', 'orderCount', 'lastOrderAt', 'name']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

/** Rule-based segmentation (transparent, no black box). */
function segmentWhere(s?: string): Prisma.CustomerWhereInput {
  const d90 = new Date(Date.now() - 90 * 86400_000);
  switch (s) {
    case 'new': return { orderCount: { lte: 1 } };
    case 'repeat': return { deliveredCount: { gte: 2 } };
    case 'vip': return { totalSpent: { gte: 20000 } };
    case 'at_risk': return { deliveredCount: { gte: 1 }, lastOrderAt: { lt: d90 } };
    case 'high_return': return { returnedCount: { gte: 2 } };
    case 'blocked': return { isBlocked: true };
    default: return {};
  }
}

export function segmentsOf(c: { orderCount: number; deliveredCount: number; totalSpent: Prisma.Decimal; lastOrderAt: Date | null; returnedCount: number; cancelledCount: number; isBlocked: boolean }) {
  const s: string[] = [];
  if (c.isBlocked) s.push('Blocked');
  if (Number(c.totalSpent) >= 20000) s.push('VIP');
  if (c.deliveredCount >= 2) s.push('Repeat');
  if (c.orderCount <= 1) s.push('New');
  if (c.deliveredCount >= 1 && c.lastOrderAt && Date.now() - c.lastOrderAt.getTime() > 90 * 86400_000) s.push('At risk');
  if (c.returnedCount >= 2 || c.cancelledCount >= 3) s.push('High return / cancel');
  return s;
}

@Controller('admin/customers')
export class CustomersController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private where(q: z.infer<typeof CustomerQuery>): Prisma.CustomerWhereInput {
    const w: Prisma.CustomerWhereInput = { ...segmentWhere(q.segment) };
    if (q.q) {
      const phone = normalizeBdPhone(q.q);
      w.OR = [
        { name: { contains: q.q, mode: 'insensitive' } },
        { email: { contains: q.q, mode: 'insensitive' } },
        { phone: { contains: phone ?? (q.q.replace(/\D/g, '') || q.q) } },
        { orders: { some: { orderNumber: q.q.toUpperCase() } } },
      ];
    }
    return w;
  }

  @Get()
  @Permissions('customers.read')
  async list(@Query(zod(CustomerQuery)) q: z.infer<typeof CustomerQuery>) {
    const where = this.where(q);
    const [items, total] = await Promise.all([
      this.prisma.customer.findMany({ where, orderBy: { [q.sort]: q.sort === 'lastOrderAt' ? { sort: q.order, nulls: 'last' } : q.order }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.customer.count({ where }),
    ]);
    return paged(items.map((c) => ({ ...c, segments: segmentsOf(c) })), total, q);
  }

  @Get('export')
  @Permissions('customers.read', 'reports.export')
  async export(@Query(zod(CustomerQuery.extend({ format: z.enum(['csv', 'xlsx', 'pdf']).default('xlsx') }))) q: z.infer<typeof CustomerQuery> & { format: 'csv' | 'xlsx' | 'pdf' }, @Res() res: Response, @CurrentUser() user: AuthUser) {
    const rows = await this.prisma.customer.findMany({ where: this.where(q), orderBy: { createdAt: 'desc' }, take: 50000 });
    await this.audit.log({ actorId: user.id, action: 'customers.export', entityType: 'Customer', summary: `${rows.length} rows` });
    await sendExport(res, q.format, 'customers', rows, [
      { key: 'name', header: 'Name', width: 20 },
      { key: 'phone', header: 'Phone', width: 14 },
      { key: 'email', header: 'Email', width: 22 },
      { key: 'orderCount', header: 'Orders', numeric: true, width: 8 },
      { key: 'deliveredCount', header: 'Delivered', numeric: true, width: 9 },
      { key: 'cancelledCount', header: 'Cancelled', numeric: true, width: 9 },
      { key: 'returnedCount', header: 'Returned', numeric: true, width: 9 },
      { key: 'totalSpent', header: 'Total spent', numeric: true, width: 12, value: (r) => Number(r.totalSpent) },
      { key: 'loyaltyPoints', header: 'Points', numeric: true, width: 8 },
      { key: 'segments', header: 'Segments', width: 20, value: (r) => segmentsOf(r).join(', ') },
      { key: 'createdAt', header: 'Since', width: 12, value: (r) => r.createdAt.toISOString().slice(0, 10) },
    ], 'Customers');
  }

  @Get('support')
  @Permissions('support.manage')
  async tickets(@Query(zod(z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(25), status: z.enum(['OPEN', 'RESOLVED']).optional() }))) q: { page: number; pageSize: number; status?: 'OPEN' | 'RESOLVED' }) {
    const where = q.status ? { status: q.status } : {};
    const [items, total] = await Promise.all([
      this.prisma.supportTicket.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { customer: { select: { id: true, name: true } } } }),
      this.prisma.supportTicket.count({ where }),
    ]);
    return paged(items, total, q);
  }

  @Post('support')
  @Permissions('support.manage')
  async createTicket(@Body(zod(z.object({ customerId: z.string().optional().nullable(), orderId: z.string().optional().nullable(), subject: z.string().trim().min(3).max(120), body: z.string().trim().min(3).max(3000), channel: z.enum(['WEB', 'PHONE', 'EMAIL', 'CHAT', 'WHATSAPP', 'SOCIAL', 'IN_PERSON']).default('PHONE') }))) b: { customerId?: string | null; orderId?: string | null; subject: string; body: string; channel: 'PHONE' }, @CurrentUser() user: AuthUser) {
    return this.prisma.supportTicket.create({ data: { ...b, createdById: user.id } });
  }

  @Patch('support/:id')
  @Permissions('support.manage')
  resolve(@Param('id') id: string, @Body(zod(z.object({ status: z.enum(['OPEN', 'RESOLVED']), resolution: z.string().max(2000).optional() }))) b: { status: 'OPEN' | 'RESOLVED'; resolution?: string }) {
    return this.prisma.supportTicket.update({ where: { id }, data: { status: b.status, resolution: b.resolution, resolvedAt: b.status === 'RESOLVED' ? new Date() : null } });
  }

  @Get(':id')
  @Permissions('customers.read')
  async get(@Param('id') id: string) {
    const c = await this.prisma.customer.findUnique({
      where: { id },
      include: {
        addresses: true,
        customerNotes: { orderBy: { createdAt: 'desc' } },
        tickets: { orderBy: { createdAt: 'desc' }, take: 50 },
        loyalty: { orderBy: { createdAt: 'desc' }, take: 50 },
        orders: { orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, orderNumber: true, status: true, paymentStatus: true, paymentMethod: true, grandTotal: true, createdAt: true } },
        returns: { orderBy: { createdAt: 'desc' }, select: { id: true, returnNo: true, status: true, type: true, createdAt: true } },
        user: { select: { email: true, phoneVerifiedAt: true, lastLoginAt: true } },
      },
    });
    if (!c) throw NotFound('Customer');
    const authorIds = [...new Set(c.customerNotes.map((n) => n.authorId).filter(Boolean))] as string[];
    const authors = await this.prisma.user.findMany({ where: { id: { in: authorIds } }, select: { id: true, name: true } });
    const aov = c.deliveredCount ? Number(c.totalSpent) / c.deliveredCount : 0;
    return { ...c, segments: segmentsOf(c), averageOrderValue: aov, customerNotes: c.customerNotes.map((n) => ({ ...n, authorName: authors.find((a) => a.id === n.authorId)?.name ?? null })) };
  }

  @Patch(':id')
  @Permissions('customers.write')
  async update(@Param('id') id: string, @Body(zod(z.object({ name: z.string().trim().min(2).max(80).optional(), email: z.string().email().max(120).nullable().optional(), altPhone: z.union([BdPhone, z.literal('').transform(() => null)]).nullable().optional(), tags: z.array(z.string().max(30)).max(20).optional(), notes: z.string().max(2000).nullable().optional(), isBlocked: z.boolean().optional() }))) b: { name?: string; email?: string | null; altPhone?: string | null; tags?: string[]; notes?: string | null; isBlocked?: boolean }, @CurrentUser() user: AuthUser) {
    const before = await this.prisma.customer.findUniqueOrThrow({ where: { id } });
    const c = await this.prisma.customer.update({ where: { id }, data: b });
    await this.audit.log({ actorId: user.id, action: 'customer.update', entityType: 'Customer', entityId: id, before: { isBlocked: before.isBlocked, name: before.name }, after: { isBlocked: c.isBlocked, name: c.name } });
    return c;
  }

  @Post(':id/notes')
  @Permissions('customers.write')
  note(@Param('id') id: string, @Body(zod(z.object({ body: z.string().trim().min(1).max(2000) }))) b: { body: string }, @CurrentUser() user: AuthUser) {
    return this.prisma.customerNote.create({ data: { customerId: id, body: b.body, authorId: user.id } });
  }

  @Post(':id/loyalty')
  @Permissions('customers.write')
  async loyalty(@Param('id') id: string, @Body(zod(z.object({ points: z.coerce.number().int().min(-100000).max(100000).refine((v) => v !== 0), reason: z.string().trim().min(3).max(120) }))) b: { points: number; reason: string }, @CurrentUser() user: AuthUser) {
    return this.prisma.tx(async (tx) => {
      const c = await tx.customer.findUniqueOrThrow({ where: { id } });
      if (c.loyaltyPoints + b.points < 0) throw BadRequest('Not enough points');
      await tx.customer.update({ where: { id }, data: { loyaltyPoints: { increment: b.points } } });
      await this.audit.log({ actorId: user.id, action: 'customer.loyalty', entityType: 'Customer', entityId: id, summary: `${b.points} ${b.reason}` }, tx);
      return tx.loyaltyTransaction.create({ data: { customerId: id, points: b.points, reason: `manual:${b.reason}:${Date.now()}` } });
    });
  }
}
