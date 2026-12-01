import { Injectable } from '@nestjs/common';
import { Coupon, Prisma } from '@prisma/client';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { BadRequest, DomainError } from '../../common/utils/errors';
import { D, ZERO, applyDiscount, r2, sum, taxFor } from '../../common/utils/money';

export interface PriceLineInput {
  variantId: string;
  quantity: number;
}

export interface PricedLine {
  variantId: string;
  productId: string;
  productName: string;
  slug: string;
  sku: string;
  size: string;
  color: string;
  imageUrl: string | null;
  quantity: number;
  listPrice: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  lineSubtotal: Prisma.Decimal;
  lineDiscount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  available: number;
  purchasable: boolean;
  issue?: string;
}

export interface PriceResult {
  lines: PricedLine[];
  subtotal: Prisma.Decimal;
  itemDiscount: Prisma.Decimal;
  coupon: { code: string; discount: Prisma.Decimal; freeShipping: boolean } | null;
  couponError?: string;
  shippingCharge: Prisma.Decimal;
  shippingZone: string | null;
  taxTotal: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
}

/**
 * Server-side pricing. Client-submitted prices are never trusted: every total is recomputed here
 * from the database at the moment of checkout.
 */
@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  async availability(variantIds: string[], db: Tx | PrismaService = this.prisma) {
    // Single-warehouse fulfilment ⇒ a line is purchasable up to the best single warehouse's availability.
    const inv = await db.inventory.findMany({ where: { variantId: { in: variantIds }, warehouse: { isActive: true } } });
    const map = new Map<string, number>();
    for (const i of inv) map.set(i.variantId, Math.max(map.get(i.variantId) ?? 0, i.onHand - i.reserved));
    return map;
  }

  async price(
    items: PriceLineInput[],
    opts: { couponCode?: string | null; district?: string | null; customerId?: string | null; shippingOverride?: number | null; extraDiscount?: number | null },
    db: Tx | PrismaService = this.prisma,
  ): Promise<PriceResult> {
    const merged = new Map<string, number>();
    for (const it of items) merged.set(it.variantId, (merged.get(it.variantId) ?? 0) + it.quantity);
    const ids = [...merged.keys()];
    const variants = await db.productVariant.findMany({
      where: { id: { in: ids } },
      include: { product: { include: { images: { orderBy: { sortOrder: 'asc' } } } } },
    });
    const avail = await this.availability(ids, db);

    const lines: PricedLine[] = [];
    for (const [variantId, quantity] of merged) {
      const v = variants.find((x) => x.id === variantId);
      if (!v) throw BadRequest('A product in your bag is no longer available', 'VARIANT_NOT_FOUND');
      const p = v.product;
      const list = D(v.sellingPrice);
      const unit = applyDiscount(list, p.discountType, p.discountValue);
      const lineSubtotal = r2(list.times(quantity));
      const lineTotal = r2(unit.times(quantity));
      const available = avail.get(variantId) ?? 0;
      let issue: string | undefined;
      if (p.status !== 'ACTIVE' || p.deletedAt || !v.isActive || v.deletedAt) issue = 'No longer available';
      else if (available <= 0) issue = 'Out of stock';
      else if (available < quantity) issue = `Only ${available} left`;
      const image = p.images.find((i) => i.color && i.color.toLowerCase() === v.color.toLowerCase()) ?? p.images[0];
      lines.push({
        variantId,
        productId: p.id,
        productName: p.name,
        slug: p.slug,
        sku: v.sku,
        size: v.size,
        color: v.color,
        imageUrl: image?.url ?? null,
        quantity,
        listPrice: list,
        unitPrice: unit,
        unitCost: D(v.costPrice),
        lineSubtotal,
        lineDiscount: lineSubtotal.minus(lineTotal),
        taxAmount: taxFor(lineTotal, p.taxRate, p.taxInclusive),
        lineTotal,
        available,
        purchasable: !issue,
        issue,
      });
    }

    const subtotal = sum(lines.map((l) => l.lineSubtotal));
    const itemDiscount = sum(lines.map((l) => l.lineDiscount));
    const afterItems = subtotal.minus(itemDiscount);

    let coupon: PriceResult['coupon'] = null;
    let couponError: string | undefined;
    if (opts.couponCode) {
      try {
        const c = await this.validateCoupon(opts.couponCode, afterItems, opts.customerId ?? null, db);
        coupon = { code: c.code, freeShipping: c.type === 'FREE_SHIPPING', discount: this.couponDiscount(c, afterItems) };
      } catch (e) {
        couponError = (e as Error).message;
      }
    }

    let shippingCharge = ZERO;
    let shippingZone: string | null = null;
    if (opts.shippingOverride != null) shippingCharge = D(opts.shippingOverride);
    else if (opts.district) {
      const zone = await this.zoneFor(opts.district, db);
      if (zone) {
        shippingZone = zone.name;
        shippingCharge = zone.freeShippingThreshold && afterItems.gte(zone.freeShippingThreshold) ? ZERO : D(zone.charge);
      }
    }
    if (coupon?.freeShipping) shippingCharge = ZERO;

    const extra = D(opts.extraDiscount ?? 0);
    const couponDiscount = coupon?.discount ?? ZERO;
    const exclusiveTax = sum(lines.filter((l) => !variants.find((v) => v.id === l.variantId)!.product.taxInclusive).map((l) => l.taxAmount));
    const taxTotal = sum(lines.map((l) => l.taxAmount));
    let grand = afterItems.minus(couponDiscount).minus(extra).plus(exclusiveTax);
    if (grand.isNegative()) grand = ZERO;
    grand = r2(grand.plus(shippingCharge));

    return { lines, subtotal, itemDiscount: r2(itemDiscount.plus(extra)), coupon, couponError, shippingCharge, shippingZone, taxTotal, grandTotal: grand };
  }

  couponDiscount(c: Coupon, base: Prisma.Decimal) {
    if (c.type === 'FREE_SHIPPING') return ZERO;
    let d = c.type === 'PERCENT' ? base.times(c.value).dividedBy(100) : D(c.value);
    if (c.maxDiscount && d.gt(c.maxDiscount)) d = D(c.maxDiscount);
    if (d.gt(base)) d = base;
    return r2(d);
  }

  async validateCoupon(code: string, base: Prisma.Decimal, customerId: string | null, db: Tx | PrismaService = this.prisma) {
    const c = await db.coupon.findUnique({ where: { code: code.trim().toUpperCase() } });
    const now = new Date();
    if (!c || !c.isActive) throw new DomainError('This coupon code is not valid', 'COUPON_INVALID');
    if (c.startsAt && c.startsAt > now) throw new DomainError('This coupon is not active yet', 'COUPON_INVALID');
    if (c.endsAt && c.endsAt < now) throw new DomainError('This coupon has expired', 'COUPON_EXPIRED');
    if (c.usageLimit != null && c.usedCount >= c.usageLimit) throw new DomainError('This coupon has reached its usage limit', 'COUPON_EXHAUSTED');
    if (base.lt(c.minOrderAmount)) throw new DomainError(`Minimum order of Tk ${Number(c.minOrderAmount).toLocaleString()} required for this coupon`, 'COUPON_MIN');
    if (customerId && c.perCustomerLimit != null) {
      const used = await db.couponRedemption.count({ where: { couponId: c.id, customerId } });
      if (used >= c.perCustomerLimit) throw new DomainError('You have already used this coupon', 'COUPON_USED');
    }
    return c;
  }

  async zoneFor(district: string, db: Tx | PrismaService = this.prisma) {
    const zones = await db.shippingZone.findMany({ where: { isActive: true } });
    const d = district.trim().toLowerCase();
    return zones.find((z) => z.districts.some((x) => x.toLowerCase() === d)) ?? zones.find((z) => z.isDefault) ?? null;
  }
}
