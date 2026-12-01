import { Body, Controller, Get, Param, Patch, Post, Query, Res } from '@nestjs/common';
import { OrderStatus } from '@prisma/client';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions, hasPermission } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { Forbidden } from '../../common/utils/errors';
import { BdPhone } from '../../common/utils/misc';
import { sendExport } from '../../common/utils/export';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateOrderInput, OrderListQuery, OrdersService, actorOf } from './orders.service';
import { PricingService } from './pricing.service';

const Status = z.nativeEnum(OrderStatus);

@Controller('admin/orders')
export class OrdersController {
  constructor(
    private readonly orders: OrdersService,
    private readonly pricing: PricingService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @Permissions('orders.read')
  list(@Query(zod(OrderListQuery)) q: OrderListQuery) {
    return this.orders.list(q);
  }

  @Get('export')
  @Permissions('orders.export')
  async export(@Query(zod(OrderListQuery.extend({ format: z.enum(['csv', 'xlsx', 'pdf']).default('xlsx') }))) q: OrderListQuery & { format: 'csv' | 'xlsx' | 'pdf' }, @Res() res: Response) {
    const rows = await this.prisma.order.findMany({ where: this.orders.where(q), orderBy: { createdAt: 'desc' }, take: 20000, include: { items: { select: { sku: true, quantity: true } }, shipments: { where: { status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, include: { provider: { select: { name: true } } }, take: 1 } } });
    await sendExport(res, q.format, 'orders', rows, [
      { key: 'orderNumber', header: 'Order', width: 18 },
      { key: 'createdAt', header: 'Date', width: 18, value: (r) => r.createdAt.toISOString().slice(0, 16).replace('T', ' ') },
      { key: 'status', header: 'Status', width: 14 },
      { key: 'paymentMethod', header: 'Payment', width: 10 },
      { key: 'paymentStatus', header: 'Pay status', width: 12 },
      { key: 'shippingName', header: 'Customer', width: 20 },
      { key: 'shippingPhone', header: 'Phone', width: 14 },
      { key: 'shippingDistrict', header: 'District', width: 12 },
      { key: 'items', header: 'Items', width: 30, value: (r) => r.items.map((i) => `${i.sku}×${i.quantity}`).join(' ') },
      { key: 'subtotal', header: 'Subtotal', numeric: true, width: 10, value: (r) => Number(r.subtotal) },
      { key: 'discount', header: 'Discount', numeric: true, width: 10, value: (r) => Number(r.discountTotal) + Number(r.couponDiscount) },
      { key: 'shippingCharge', header: 'Delivery', numeric: true, width: 9, value: (r) => Number(r.shippingCharge) },
      { key: 'grandTotal', header: 'Total', numeric: true, width: 10, value: (r) => Number(r.grandTotal) },
      { key: 'courier', header: 'Courier', width: 14, value: (r) => r.shipments[0]?.provider.name ?? '' },
      { key: 'tracking', header: 'Tracking', width: 16, value: (r) => r.shipments[0]?.trackingCode ?? '' },
    ], 'Orders');
  }

  /** Price preview for manual/phone orders. */
  @Post('quote')
  @Permissions('orders.create')
  quote(@Body(zod(z.object({ items: CreateOrderInput.shape.items, couponCode: z.string().optional().nullable(), district: z.string().optional().nullable(), shippingOverride: z.coerce.number().min(0).optional().nullable(), extraDiscount: z.coerce.number().min(0).optional().nullable() }))) b: { items: Array<{ variantId: string; quantity: number }>; couponCode?: string | null; district?: string | null; shippingOverride?: number | null; extraDiscount?: number | null }) {
    return this.pricing.price(b.items, b);
  }

  @Post()
  @Permissions('orders.create')
  async create(@Body(zod(CreateOrderInput)) body: CreateOrderInput, @CurrentUser() user: AuthUser) {
    if ((body.extraDiscount || body.shippingOverride != null) && !hasPermission(user, 'pricing.write') && !hasPermission(user, 'orders.update')) throw Forbidden();
    const { order } = await this.orders.create(body, { staff: user, channel: body.channel && body.channel !== 'WEB' ? body.channel : 'ADMIN' });
    return order;
  }

  @Get(':id')
  @Permissions('orders.read')
  detail(@Param('id') id: string) {
    return this.orders.detail(id);
  }

  @Post(':id/status')
  @Permissions('orders.update')
  async status(@Param('id') id: string, @Body(zod(z.object({ status: Status, note: z.string().trim().max(500).optional(), force: z.boolean().optional() }))) b: { status: OrderStatus; note?: string; force?: boolean }, @CurrentUser() user: AuthUser) {
    if (b.status === 'CANCELLED' && !hasPermission(user, 'orders.cancel')) throw Forbidden('Cancelling orders requires orders.cancel');
    if (b.force && !hasPermission(user, 'payments.manage')) throw Forbidden('Only payment managers can force-confirm unpaid online orders');
    await this.orders.transition(id, b.status, actorOf(user), b.note, { force: b.force });
    return this.orders.detail(id);
  }

  @Post('bulk/status')
  @Permissions('orders.update')
  bulk(@Body(zod(z.object({ ids: z.array(z.string()).min(1).max(500), status: Status, note: z.string().max(500).optional() }))) b: { ids: string[]; status: OrderStatus; note?: string }, @CurrentUser() user: AuthUser) {
    if (b.status === 'CANCELLED' && !hasPermission(user, 'orders.cancel')) throw Forbidden();
    return this.orders.bulkTransition(b.ids, b.status, user, b.note);
  }

  @Post('assign')
  @Permissions('orders.assign')
  assign(@Body(zod(z.object({ ids: z.array(z.string()).min(1).max(500), userId: z.string().nullable() }))) b: { ids: string[]; userId: string | null }, @CurrentUser() user: AuthUser) {
    return this.orders.assign(b.ids, b.userId, user);
  }

  @Post(':id/notes')
  @Permissions('orders.read')
  note(@Param('id') id: string, @Body(zod(z.object({ type: z.enum(['INTERNAL', 'CUSTOMER']).default('INTERNAL'), body: z.string().trim().min(1).max(2000) }))) b: { type: 'INTERNAL' | 'CUSTOMER'; body: string }, @CurrentUser() user: AuthUser) {
    return this.orders.addNote(id, b.type, b.body, user);
  }

  @Patch(':id/shipping')
  @Permissions('orders.update')
  shipping(@Param('id') id: string, @Body(zod(z.object({ name: z.string().trim().min(2).max(80), phone: BdPhone, altPhone: z.union([BdPhone, z.literal('').transform(() => null)]).optional().nullable(), district: z.string().min(2).max(40), area: z.string().min(2).max(80), address: z.string().min(5).max(400), instructions: z.string().max(300).optional().nullable() }))) b: { name: string; phone: string; altPhone?: string | null; district: string; area: string; address: string; instructions?: string | null }, @CurrentUser() user: AuthUser) {
    return this.orders.updateShipping(id, b, user);
  }
}
