import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, CustomerOnly, OptionalAuth, Public } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { BadRequest, Conflict, NotFound } from '../../common/utils/errors';
import { BdPhone, maskPhone, nextNumber, normalizeBdPhone } from '../../common/utils/misc';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateOrderInput, OrdersService, actorOf } from '../orders/orders.service';
import { PricingService } from '../orders/pricing.service';
import { PaymentsService } from '../payments/payments.service';
import { SettingsService } from '../settings/settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CartService } from './cart.service';
import { CatalogPublicService, ShopQuery } from './catalog-public.service';
import { BD_DISTRICTS } from './districts';

@Controller('store')
@Public()
export class StoreController {
  constructor(
    private readonly catalog: CatalogPublicService,
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly payments: PaymentsService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get('home')
  home() {
    return this.catalog.home();
  }

  @Get('config')
  async config() {
    const [brand, store, methods] = await Promise.all([this.settings.get('brand'), this.settings.get('store'), this.payments.enabledMethods()]);
    return { brand, guestCheckout: store.guestCheckout, returnWindowDays: store.returnWindowDays, maxQtyPerItem: store.maxQtyPerItem, paymentMethods: methods.filter((m) => m.enabled), districts: BD_DISTRICTS };
  }

  @Get('products')
  products(@Query(zod(ShopQuery)) q: ShopQuery) {
    return this.catalog.list(q);
  }

  @Get('products/:slug')
  product(@Param('slug') slug: string) {
    return this.catalog.product(slug);
  }

  @Get('products/:slug/reviews')
  async reviews(@Param('slug') slug: string, @Query('page') page = '1') {
    const p = await this.prisma.product.findUnique({ where: { slug }, select: { id: true } });
    if (!p) throw NotFound('Product');
    const take = 10;
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;
    const [items, total] = await Promise.all([
      this.prisma.review.findMany({ where: { productId: p.id, status: 'APPROVED' }, orderBy: { createdAt: 'desc' }, skip, take, include: { customer: { select: { name: true } } } }),
      this.prisma.review.count({ where: { productId: p.id, status: 'APPROVED' } }),
    ]);
    return { items: items.map((r) => ({ id: r.id, rating: r.rating, title: r.title, body: r.body, verified: r.verifiedPurchase, author: r.customer.name.split(' ')[0], createdAt: r.createdAt })), total };
  }

  @Get('filters')
  filters(@Query('category') category?: string) {
    return this.catalog.filters(category);
  }

  @Get('categories')
  categories() {
    return this.catalog.categories();
  }

  @Get('collections')
  collections() {
    return this.prisma.collection.findMany({ where: { isActive: true }, orderBy: { createdAt: 'desc' }, select: { id: true, name: true, slug: true, description: true, imageUrl: true } });
  }

  @Get('suggest')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  suggest(@Query('q') q = '') {
    return this.catalog.suggest(q.trim().slice(0, 60));
  }

  @Post('shipping/quote')
  @HttpCode(200)
  async quote(@Body(zod(z.object({ district: z.string().min(2).max(40), amount: z.coerce.number().min(0) }))) b: { district: string; amount: number }) {
    const zone = await this.pricing.zoneFor(b.district);
    if (!zone) return { charge: null, zone: null };
    const free = zone.freeShippingThreshold && b.amount >= Number(zone.freeShippingThreshold);
    return { charge: free ? 0 : Number(zone.charge), zone: zone.name, estimatedDays: zone.estimatedDays, freeShippingThreshold: zone.freeShippingThreshold ? Number(zone.freeShippingThreshold) : null };
  }

  @Post('contact')
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  async contact(@Body(zod(z.object({ name: z.string().trim().min(2).max(80), phone: z.string().trim().max(20).optional(), email: z.string().trim().email().max(120).optional(), orderNumber: z.string().trim().max(30).optional(), subject: z.string().trim().min(3).max(120), message: z.string().trim().min(10).max(3000) }))) b: { name: string; phone?: string; email?: string; orderNumber?: string; subject: string; message: string }) {
    const phone = b.phone ? normalizeBdPhone(b.phone) : null;
    const customer = phone ? await this.prisma.customer.findUnique({ where: { phone } }) : null;
    const order = b.orderNumber ? await this.prisma.order.findUnique({ where: { orderNumber: b.orderNumber.toUpperCase() }, select: { id: true } }) : null;
    const t = await this.prisma.supportTicket.create({ data: { name: b.name, phone, email: b.email, subject: b.subject, body: b.message, channel: 'WEB', customerId: customer?.id, orderId: order?.id } });
    await this.notifications.notifyPermission('support.manage', { type: 'support.new', title: `New message: ${b.subject}`, body: b.name, link: '/admin/customers/support' });
    return { ok: true, id: t.id };
  }

  @Post('stock-alerts')
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async stockAlert(@Body(zod(z.object({ variantId: z.string(), email: z.string().email().max(120).optional(), phone: BdPhone.optional() }).refine((b) => b.email || b.phone, 'Enter phone or email'))) b: { variantId: string; email?: string; phone?: string }) {
    const exists = await this.prisma.stockSubscription.findFirst({ where: { variantId: b.variantId, notifiedAt: null, OR: [{ email: b.email ?? '__' }, { phone: b.phone ?? '__' }] } });
    if (!exists) await this.prisma.stockSubscription.create({ data: { variantId: b.variantId, email: b.email, phone: b.phone } });
    return { ok: true };
  }
}

const CartAdd = z.object({ variantId: z.string().min(1), quantity: z.coerce.number().int().min(1).max(50).default(1) });

@Controller('store/cart')
@OptionalAuth()
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  async get(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentUser() user: AuthUser | undefined, @Query('district') district?: string) {
    const c = await this.cart.resolve(req, res, user, false);
    return this.cart.view(c?.id ?? null, district);
  }

  @Post('items')
  async add(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentUser() user: AuthUser | undefined, @Body(zod(CartAdd)) b: z.infer<typeof CartAdd>) {
    const c = (await this.cart.resolve(req, res, user, true))!;
    await this.cart.add(c.id, b.variantId, b.quantity);
    return this.cart.view(c.id);
  }

  @Patch('items/:id')
  async qty(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentUser() user: AuthUser | undefined, @Param('id') id: string, @Body(zod(z.object({ quantity: z.coerce.number().int().min(0).max(50) }))) b: { quantity: number }) {
    const c = await this.cart.resolve(req, res, user, false);
    if (!c) throw NotFound('Cart');
    await this.cart.setQty(c.id, id, b.quantity);
    return this.cart.view(c.id);
  }

  @Delete('items/:id')
  async remove(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentUser() user: AuthUser | undefined, @Param('id') id: string) {
    const c = await this.cart.resolve(req, res, user, false);
    if (!c) throw NotFound('Cart');
    await this.cart.remove(c.id, id);
    return this.cart.view(c.id);
  }

  @Put('coupon')
  async coupon(@Req() req: Request, @Res({ passthrough: true }) res: Response, @CurrentUser() user: AuthUser | undefined, @Body(zod(z.object({ code: z.string().trim().max(30).nullable() }))) b: { code: string | null }) {
    const c = (await this.cart.resolve(req, res, user, true))!;
    await this.cart.setCoupon(c.id, b.code || null);
    return this.cart.view(c.id);
  }
}

@Controller('store')
export class CheckoutController {
  constructor(
    private readonly orders: OrdersService,
    private readonly payments: PaymentsService,
    private readonly prisma: PrismaService,
  ) {}

  @OptionalAuth()
  @Post('checkout')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async checkout(@Body(zod(CreateOrderInput)) body: CreateOrderInput, @CurrentUser() user: AuthUser | undefined, @Req() req: Request) {
    // Strip admin-only fields from storefront requests.
    const { channel: _c, shippingOverride: _s, extraDiscount: _e, warehouseId: _w, ...clean } = body;
    const { order, replay } = await this.orders.create(clean as CreateOrderInput, { customerUserId: user?.type === 'CUSTOMER' ? user.id : null, channel: 'WEB' });
    let payment: { redirectUrl: string } | null = null;
    let paymentError: string | null = null;
    if (['BKASH', 'NAGAD', 'CARD'].includes(order.paymentMethod) && order.paymentStatus !== 'PAID') {
      try {
        payment = await this.payments.initiate(order.id, req.ip ?? '127.0.0.1');
      } catch (e) {
        paymentError = (e as Error).message;
      }
    }
    return { orderNumber: order.orderNumber, trackingToken: order.trackingToken, grandTotal: order.grandTotal, paymentMethod: order.paymentMethod, payment, paymentError, replay };
  }

  /** Retry / resume online payment. Requires the order's private tracking token. */
  @Public()
  @Post('orders/:orderNumber/pay')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async pay(@Param('orderNumber') orderNumber: string, @Body(zod(z.object({ token: z.string().min(10).max(64) }))) b: { token: string }, @Req() req: Request) {
    const o = await this.prisma.order.findUnique({ where: { orderNumber: orderNumber.toUpperCase() } });
    if (!o || o.trackingToken !== b.token) throw NotFound('Order');
    return this.payments.initiate(o.id, req.ip ?? '127.0.0.1');
  }

  /** Public tracking — either the private token (from the confirmation page / SMS) or order number + phone. */
  @Public()
  @Get('track')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async track(@Query('order') orderNumber?: string, @Query('phone') phone?: string, @Query('token') token?: string) {
    let o;
    if (token) o = await this.prisma.order.findUnique({ where: { trackingToken: token } });
    else if (orderNumber && phone) {
      const p = normalizeBdPhone(phone);
      o = await this.prisma.order.findUnique({ where: { orderNumber: orderNumber.trim().toUpperCase() } });
      if (o && o.shippingPhone !== p && o.shippingAltPhone !== p) o = null;
    } else throw BadRequest('Enter your order number and phone number');
    if (!o) throw NotFound('No order matches these details');
    const full = await this.prisma.order.findUniqueOrThrow({
      where: { id: o.id },
      include: {
        items: { select: { productName: true, variantLabel: true, quantity: true, lineTotal: true, imageUrl: true } },
        history: { orderBy: { createdAt: 'asc' }, select: { toStatus: true, createdAt: true } },
        shipments: { where: { status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, include: { provider: { select: { name: true, trackingUrl: true } }, events: { orderBy: { occurredAt: 'desc' }, select: { status: true, message: true, occurredAt: true } } } },
      },
    });
    const s = full.shipments[0];
    return {
      orderNumber: full.orderNumber,
      status: full.status,
      paymentStatus: full.paymentStatus,
      paymentMethod: full.paymentMethod,
      placedAt: full.createdAt,
      grandTotal: full.grandTotal,
      due: Math.max(0, Number(full.grandTotal) - Number(full.paidAmount)),
      shipTo: { name: full.shippingName, phone: maskPhone(full.shippingPhone), area: full.shippingArea, district: full.shippingDistrict },
      items: full.items,
      timeline: full.history.map((h) => ({ status: h.toStatus, at: h.createdAt })),
      shipment: s ? { courier: s.provider.name, trackingCode: s.trackingCode, trackingUrl: s.provider.trackingUrl && s.trackingCode ? s.provider.trackingUrl.replace('{code}', s.trackingCode) : null, status: s.status, events: s.events } : null,
      canPay: ['BKASH', 'NAGAD', 'CARD'].includes(full.paymentMethod) && full.paymentStatus !== 'PAID' && full.status === 'PENDING' && !!token,
    };
  }
}

const AddressInput = z.object({
  label: z.string().max(30).optional().nullable(),
  name: z.string().trim().min(2).max(80),
  phone: BdPhone,
  altPhone: z.union([BdPhone, z.literal('').transform(() => null)]).optional().nullable(),
  district: z.string().trim().min(2).max(40),
  area: z.string().trim().min(2).max(80),
  address: z.string().trim().min(8).max(400),
  instructions: z.string().max(300).optional().nullable(),
  isDefault: z.boolean().default(false),
});

const ReturnRequestInput = z.object({
  orderNumber: z.string(),
  type: z.enum(['RETURN', 'EXCHANGE']),
  reason: z.string().trim().min(3).max(200),
  note: z.string().max(1000).optional(),
  items: z.array(z.object({ orderItemId: z.string(), quantity: z.coerce.number().int().min(1), condition: z.string().max(100).optional(), exchangeVariantId: z.string().optional() })).min(1),
});

@Controller('account')
@CustomerOnly()
export class AccountController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
    private readonly settings: SettingsService,
    private readonly notifications: NotificationsService,
  ) {}

  private async customer(user: AuthUser) {
    if (!user.customerId) throw Conflict('Verify your phone number to activate your customer profile', 'PHONE_UNVERIFIED');
    return user.customerId;
  }

  @Get('profile')
  async profile(@CurrentUser() user: AuthUser) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { name: true, email: true, phone: true, emailVerifiedAt: true, phoneVerifiedAt: true, customer: { select: { loyaltyPoints: true, orderCount: true, totalSpent: true } } } });
    return u;
  }

  @Patch('profile')
  async updateProfile(@CurrentUser() user: AuthUser, @Body(zod(z.object({ name: z.string().trim().min(2).max(80), email: z.string().trim().email().max(120).optional().nullable() }))) b: { name: string; email?: string | null }) {
    const email = b.email?.toLowerCase() || null;
    const cur = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    if (email && email !== cur.email && (await this.prisma.user.findUnique({ where: { email } }))) throw Conflict('Email already in use', 'DUPLICATE');
    await this.prisma.user.update({ where: { id: user.id }, data: { name: b.name, email, ...(email !== cur.email ? { emailVerifiedAt: null } : {}) } });
    if (user.customerId) await this.prisma.customer.update({ where: { id: user.customerId }, data: { name: b.name, email } });
    return { ok: true };
  }

  @Get('addresses')
  async addresses(@CurrentUser() user: AuthUser) {
    return this.prisma.customerAddress.findMany({ where: { customerId: await this.customer(user) }, orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] });
  }

  @Post('addresses')
  async addAddress(@CurrentUser() user: AuthUser, @Body(zod(AddressInput)) b: z.infer<typeof AddressInput>) {
    const cid = await this.customer(user);
    if ((await this.prisma.customerAddress.count({ where: { customerId: cid } })) >= 10) throw BadRequest('Maximum 10 addresses');
    if (b.isDefault) await this.prisma.customerAddress.updateMany({ where: { customerId: cid }, data: { isDefault: false } });
    return this.prisma.customerAddress.create({ data: { ...b, customerId: cid } });
  }

  @Put('addresses/:id')
  async updateAddress(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body(zod(AddressInput)) b: z.infer<typeof AddressInput>) {
    const cid = await this.customer(user);
    if (b.isDefault) await this.prisma.customerAddress.updateMany({ where: { customerId: cid }, data: { isDefault: false } });
    const r = await this.prisma.customerAddress.updateMany({ where: { id, customerId: cid }, data: b });
    if (!r.count) throw NotFound('Address');
    return { ok: true };
  }

  @Delete('addresses/:id')
  async deleteAddress(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    await this.prisma.customerAddress.deleteMany({ where: { id, customerId: await this.customer(user) } });
    return { ok: true };
  }

  @Get('orders')
  async myOrders(@CurrentUser() user: AuthUser, @Query('page') page = '1') {
    const cid = await this.customer(user);
    const take = 10;
    const skip = (Math.max(1, Number(page) || 1) - 1) * take;
    const [items, total] = await Promise.all([
      this.prisma.order.findMany({ where: { customerId: cid }, orderBy: { createdAt: 'desc' }, skip, take, select: { id: true, orderNumber: true, status: true, paymentStatus: true, paymentMethod: true, grandTotal: true, createdAt: true, trackingToken: true, items: { select: { productName: true, imageUrl: true, quantity: true }, take: 3 } } }),
      this.prisma.order.count({ where: { customerId: cid } }),
    ]);
    return { items, total, page: Number(page), pageSize: take };
  }

  @Get('orders/:orderNumber')
  async myOrder(@CurrentUser() user: AuthUser, @Param('orderNumber') orderNumber: string) {
    const cid = await this.customer(user);
    const o = await this.prisma.order.findFirst({
      where: { orderNumber: orderNumber.toUpperCase(), customerId: cid },
      include: {
        items: { include: { product: { select: { slug: true } } } },
        history: { orderBy: { createdAt: 'asc' }, select: { toStatus: true, createdAt: true } },
        notes: { where: { type: 'CUSTOMER' }, orderBy: { createdAt: 'desc' } },
        shipments: { where: { status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, include: { provider: { select: { name: true, trackingUrl: true } }, events: { orderBy: { occurredAt: 'desc' } } } },
        returns: { select: { returnNo: true, status: true, type: true, createdAt: true } },
      },
    });
    if (!o) throw NotFound('Order');
    const { idempotencyKey: _k, assignedToId: _a, ...safe } = o;
    const window = (await this.settings.get('store')).returnWindowDays;
    const returnable = o.status === 'DELIVERED' && !!o.deliveredAt && Date.now() - o.deliveredAt.getTime() < window * 86400_000;
    return { ...safe, returnable, cancellable: ['PENDING', 'CONFIRMED'].includes(o.status) };
  }

  @Post('orders/:orderNumber/cancel')
  async cancel(@CurrentUser() user: AuthUser, @Param('orderNumber') orderNumber: string, @Body(zod(z.object({ reason: z.string().trim().min(3).max(200) }))) b: { reason: string }) {
    const cid = await this.customer(user);
    const o = await this.prisma.order.findFirst({ where: { orderNumber: orderNumber.toUpperCase(), customerId: cid } });
    if (!o) throw NotFound('Order');
    if (!['PENDING', 'CONFIRMED'].includes(o.status)) throw Conflict('This order is already being processed and can no longer be cancelled online. Please contact support.', 'NOT_CANCELLABLE');
    await this.orders.transition(o.id, 'CANCELLED', actorOf(user), `Cancelled by customer: ${b.reason}`);
    return { ok: true };
  }

  // returns
  @Get('returns')
  async returns(@CurrentUser() user: AuthUser) {
    return this.prisma.returnRequest.findMany({ where: { customerId: await this.customer(user) }, orderBy: { createdAt: 'desc' }, include: { order: { select: { orderNumber: true } }, items: { include: { orderItem: { select: { productName: true, variantLabel: true, imageUrl: true } } } } } });
  }

  @Post('returns')
  async requestReturn(@CurrentUser() user: AuthUser, @Body(zod(ReturnRequestInput)) b: z.infer<typeof ReturnRequestInput>) {
    const cid = await this.customer(user);
    const o = await this.prisma.order.findFirst({ where: { orderNumber: b.orderNumber.toUpperCase(), customerId: cid }, include: { items: true, returns: { where: { status: { notIn: ['REJECTED', 'CANCELLED'] } }, include: { items: true } } } });
    if (!o) throw NotFound('Order');
    const window = (await this.settings.get('store')).returnWindowDays;
    if (!['DELIVERED', 'PARTIALLY_RETURNED'].includes(o.status) || !o.deliveredAt) throw Conflict('Only delivered orders can be returned', 'NOT_RETURNABLE');
    if (Date.now() - o.deliveredAt.getTime() > window * 86400_000) throw Conflict(`The ${window}-day return window has passed`, 'WINDOW_CLOSED');
    for (const it of b.items) {
      const oi = o.items.find((x) => x.id === it.orderItemId);
      if (!oi) throw BadRequest('Item not in order');
      const already = o.returns.flatMap((r) => r.items).filter((ri) => ri.orderItemId === oi.id).reduce((a, ri) => a + ri.quantity, 0);
      if (it.quantity > oi.quantity - already) throw BadRequest(`You can return at most ${oi.quantity - already} of ${oi.productName}`);
      if (b.type === 'EXCHANGE' && !it.exchangeVariantId) throw BadRequest('Choose the replacement size / colour');
    }
    const r = await this.prisma.tx(async (tx) => {
      const returnNo = await nextNumber(tx, 'RET', { pad: 5 });
      return tx.returnRequest.create({
        data: { returnNo, orderId: o.id, customerId: cid, type: b.type, reason: b.reason, customerNote: b.note, items: { create: b.items.map((it) => ({ orderItemId: it.orderItemId, variantId: o.items.find((x) => x.id === it.orderItemId)!.variantId, quantity: it.quantity, condition: it.condition, exchangeVariantId: it.exchangeVariantId })) } },
      });
    });
    await this.notifications.notifyPermission('returns.manage', { type: 'return.requested', title: `Return request ${r.returnNo}`, body: `${o.orderNumber} · ${b.reason}`, link: `/admin/returns/${r.id}` });
    return r;
  }

  // wishlist
  @Get('wishlist')
  async wishlist(@CurrentUser() user: AuthUser) {
    const items = await this.prisma.wishlistItem.findMany({ where: { customerId: await this.customer(user) }, orderBy: { createdAt: 'desc' }, include: { product: { select: { id: true, name: true, slug: true, basePrice: true, status: true, images: { take: 1, orderBy: { sortOrder: 'asc' } } } } } });
    return items.filter((i) => i.product.status === 'ACTIVE').map((i) => ({ id: i.id, productId: i.product.id, name: i.product.name, slug: i.product.slug, price: i.product.basePrice, image: i.product.images[0]?.url ?? null }));
  }

  @Post('wishlist')
  async addWish(@CurrentUser() user: AuthUser, @Body(zod(z.object({ productId: z.string() }))) b: { productId: string }) {
    const cid = await this.customer(user);
    await this.prisma.wishlistItem.upsert({ where: { customerId_productId: { customerId: cid, productId: b.productId } }, create: { customerId: cid, productId: b.productId }, update: {} });
    return { ok: true };
  }

  @Delete('wishlist/:productId')
  async removeWish(@CurrentUser() user: AuthUser, @Param('productId') productId: string) {
    await this.prisma.wishlistItem.deleteMany({ where: { customerId: await this.customer(user), productId } });
    return { ok: true };
  }

  @Post('reviews')
  async review(@CurrentUser() user: AuthUser, @Body(zod(z.object({ productId: z.string(), rating: z.coerce.number().int().min(1).max(5), title: z.string().trim().max(100).optional(), body: z.string().trim().max(2000).optional() }))) b: { productId: string; rating: number; title?: string; body?: string }) {
    const cid = await this.customer(user);
    const bought = await this.prisma.orderItem.count({ where: { productId: b.productId, order: { customerId: cid, status: { in: ['DELIVERED', 'PARTIALLY_RETURNED'] } } } });
    if (!bought) throw Conflict('You can review products after they are delivered to you', 'NOT_PURCHASED');
    return this.prisma.review.upsert({ where: { productId_customerId: { productId: b.productId, customerId: cid } }, create: { productId: b.productId, customerId: cid, rating: b.rating, title: b.title, body: b.body, verifiedPurchase: true }, update: { rating: b.rating, title: b.title, body: b.body, status: 'PENDING' } });
  }
}
