import { Injectable } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser } from '../../common/decorators';
import { BadRequest, NotFound } from '../../common/utils/errors';
import { randomToken } from '../../common/utils/misc';
import { D } from '../../common/utils/money';
import { env } from '../../config/env';
import { PricingService } from '../orders/pricing.service';
import { SettingsService } from '../settings/settings.service';

const CART_COOKIE = 'rd_cart';

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly settings: SettingsService,
  ) {}

  private cookieOpts() {
    return { httpOnly: true, sameSite: 'lax' as const, secure: env().COOKIE_SECURE || env().NODE_ENV === 'production', path: '/', maxAge: 60 * 86400_000 };
  }

  async resolve(req: Request, res: Response, user: AuthUser | undefined, create: boolean) {
    if (user?.type === 'CUSTOMER' && user.customerId) {
      const c = await this.prisma.cart.findUnique({ where: { customerId: user.customerId } });
      if (c || !create) return c;
      return this.prisma.cart.create({ data: { customerId: user.customerId } });
    }
    const token = req.cookies?.[CART_COOKIE] as string | undefined;
    if (token) {
      const c = await this.prisma.cart.findUnique({ where: { guestToken: token } });
      if (c) return c;
    }
    if (!create) return null;
    const t = randomToken(24);
    res.cookie(CART_COOKIE, t, this.cookieOpts());
    return this.prisma.cart.create({ data: { guestToken: t } });
  }

  async view(cartId: string | null, district?: string) {
    if (!cartId) return this.empty();
    const cart = await this.prisma.cart.findUnique({ where: { id: cartId }, include: { items: { orderBy: { createdAt: 'asc' } } } });
    if (!cart || !cart.items.length) return { ...this.empty(), couponCode: cart?.couponCode ?? null };
    const priced = await this.pricing.price(cart.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })), { couponCode: cart.couponCode, district: district ?? null, customerId: cart.customerId });
    return {
      id: cart.id,
      couponCode: cart.couponCode,
      couponError: priced.couponError ?? null,
      items: cart.items.map((ci) => {
        const l = priced.lines.find((x) => x.variantId === ci.variantId)!;
        return { id: ci.id, variantId: ci.variantId, productId: l.productId, slug: l.slug, name: l.productName, sku: l.sku, size: l.size, color: l.color, image: l.imageUrl, quantity: ci.quantity, listPrice: l.listPrice, unitPrice: l.unitPrice, lineTotal: l.lineTotal, available: l.available, purchasable: l.purchasable, issue: l.issue ?? null };
      }),
      subtotal: priced.subtotal,
      itemDiscount: priced.itemDiscount,
      couponDiscount: priced.coupon?.discount ?? 0,
      freeShipping: priced.coupon?.freeShipping ?? false,
      shippingCharge: priced.shippingCharge,
      shippingZone: priced.shippingZone,
      grandTotal: priced.grandTotal,
      count: cart.items.reduce((a, i) => a + i.quantity, 0),
    };
  }

  private empty() {
    return { id: null, couponCode: null, couponError: null, items: [], subtotal: 0, itemDiscount: 0, couponDiscount: 0, freeShipping: false, shippingCharge: 0, shippingZone: null, grandTotal: 0, count: 0 };
  }

  async add(cartId: string, variantId: string, quantity: number) {
    const v = await this.prisma.productVariant.findUnique({ where: { id: variantId }, include: { product: { select: { status: true, deletedAt: true } } } });
    if (!v || !v.isActive || v.deletedAt || v.product.status !== 'ACTIVE' || v.product.deletedAt) throw NotFound('Product');
    const max = (await this.settings.get('store')).maxQtyPerItem;
    const avail = (await this.pricing.availability([variantId])).get(variantId) ?? 0;
    const existing = await this.prisma.cartItem.findUnique({ where: { cartId_variantId: { cartId, variantId } } });
    const next = (existing?.quantity ?? 0) + quantity;
    if (avail <= 0) throw BadRequest('Sorry, this size is out of stock', 'OUT_OF_STOCK');
    if (next > avail) throw BadRequest(`Only ${avail} left in stock`, 'INSUFFICIENT_STOCK');
    if (next > max) throw BadRequest(`Maximum ${max} per item`, 'MAX_QTY');
    await this.prisma.cartItem.upsert({ where: { cartId_variantId: { cartId, variantId } }, create: { cartId, variantId, quantity }, update: { quantity: next } });
    await this.prisma.cart.update({ where: { id: cartId }, data: { updatedAt: new Date() } });
  }

  async setQty(cartId: string, itemId: string, quantity: number) {
    const it = await this.prisma.cartItem.findFirst({ where: { id: itemId, cartId } });
    if (!it) throw NotFound('Cart item');
    if (quantity <= 0) return this.prisma.cartItem.delete({ where: { id: itemId } });
    const max = (await this.settings.get('store')).maxQtyPerItem;
    const avail = (await this.pricing.availability([it.variantId])).get(it.variantId) ?? 0;
    if (quantity > avail) throw BadRequest(`Only ${avail} left in stock`, 'INSUFFICIENT_STOCK');
    if (quantity > max) throw BadRequest(`Maximum ${max} per item`, 'MAX_QTY');
    return this.prisma.cartItem.update({ where: { id: itemId }, data: { quantity } });
  }

  async remove(cartId: string, itemId: string) {
    await this.prisma.cartItem.deleteMany({ where: { id: itemId, cartId } });
  }

  async setCoupon(cartId: string, code: string | null) {
    if (code) {
      const cart = await this.view(cartId);
      await this.pricing.validateCoupon(code, D(cart.subtotal).minus(cart.itemDiscount), (await this.prisma.cart.findUnique({ where: { id: cartId } }))?.customerId ?? null);
    }
    await this.prisma.cart.update({ where: { id: cartId }, data: { couponCode: code ? code.trim().toUpperCase() : null } });
  }

  /** On login/register: move guest cart lines into the customer's cart. */
  async mergeGuestCart(req: Request, res: Response, customerId: string) {
    const token = req.cookies?.[CART_COOKIE] as string | undefined;
    if (!token) return;
    const guest = await this.prisma.cart.findUnique({ where: { guestToken: token }, include: { items: true } });
    res.clearCookie(CART_COOKIE, { path: '/' });
    if (!guest || !guest.items.length) return;
    const mine = (await this.prisma.cart.findUnique({ where: { customerId } })) ?? (await this.prisma.cart.create({ data: { customerId } }));
    for (const it of guest.items) {
      await this.prisma.cartItem.upsert({ where: { cartId_variantId: { cartId: mine.id, variantId: it.variantId } }, create: { cartId: mine.id, variantId: it.variantId, quantity: it.quantity }, update: { quantity: { increment: 0 } } });
    }
    if (guest.couponCode && !mine.couponCode) await this.prisma.cart.update({ where: { id: mine.id }, data: { couponCode: guest.couponCode } });
    await this.prisma.cart.delete({ where: { id: guest.id } });
  }
}
