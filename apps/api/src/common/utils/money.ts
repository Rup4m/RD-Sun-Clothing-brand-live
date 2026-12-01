import { Prisma } from '@prisma/client';

export type Dec = Prisma.Decimal;
export const D = (v: Prisma.Decimal.Value | null | undefined) => new Prisma.Decimal(v ?? 0);
export const ZERO = new Prisma.Decimal(0);

/** Round half-up to 2 decimals (BDT poisha). */
export const r2 = (v: Prisma.Decimal) => v.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

export const sum = (vals: Array<Prisma.Decimal.Value>) => vals.reduce<Prisma.Decimal>((a, b) => a.plus(D(b)), ZERO);

export const max0 = (v: Prisma.Decimal) => (v.isNegative() ? ZERO : v);

/** Apply a product-level discount to a unit price. */
export function applyDiscount(price: Prisma.Decimal, type: 'NONE' | 'PERCENT' | 'FIXED', value: Prisma.Decimal.Value) {
  const v = D(value);
  if (type === 'PERCENT') return r2(max0(price.minus(price.times(v).dividedBy(100))));
  if (type === 'FIXED') return r2(max0(price.minus(v)));
  return r2(price);
}

/** VAT portion of a price (inclusive) or VAT to add (exclusive). */
export function taxFor(amount: Prisma.Decimal, rate: Prisma.Decimal.Value, inclusive: boolean) {
  const r = D(rate);
  if (r.isZero()) return ZERO;
  return inclusive ? r2(amount.times(r).dividedBy(r.plus(100))) : r2(amount.times(r).dividedBy(100));
}

export const num = (v: Prisma.Decimal.Value | null | undefined) => Number(D(v).toFixed(2));
