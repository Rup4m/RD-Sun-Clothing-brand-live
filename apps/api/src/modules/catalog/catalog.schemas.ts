import { z } from 'zod';

const money = z.coerce.number().min(0).max(10_000_000).multipleOf(0.01);
const optMoney = z.union([money, z.null()]).optional();

export const VariantInput = z.object({
  id: z.string().optional(),
  size: z.string().trim().min(1).max(20),
  color: z.string().trim().min(1).max(40),
  colorHex: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().nullable(),
  sku: z.string().trim().max(60).optional().nullable(),
  barcode: z.string().trim().max(40).optional().nullable(),
  costPrice: optMoney,
  sellingPrice: optMoney,
  reorderLevel: z.coerce.number().int().min(0).max(100000).optional(),
  weightGrams: z.coerce.number().int().min(0).max(50000).optional(),
  isActive: z.boolean().optional(),
});
export type VariantInput = z.infer<typeof VariantInput>;

export const ProductInput = z.object({
  name: z.string().trim().min(2).max(140),
  slug: z.string().trim().max(90).regex(/^[a-z0-9-]*$/, 'Lowercase letters, numbers and dashes only').optional().nullable(),
  description: z.string().trim().max(10000).default(''),
  categoryId: z.string().min(1),
  collectionId: z.string().optional().nullable(),
  brand: z.string().trim().max(60).default('RD-Sun'),
  gender: z.enum(['MEN', 'WOMEN', 'UNISEX', 'KIDS']).default('UNISEX'),
  fabric: z.string().trim().max(120).optional().nullable(),
  careInstructions: z.string().trim().max(1000).optional().nullable(),
  costPrice: money,
  basePrice: money,
  discountType: z.enum(['NONE', 'PERCENT', 'FIXED']).default('NONE'),
  discountValue: money.default(0),
  taxRate: z.coerce.number().min(0).max(100).default(0),
  taxInclusive: z.boolean().default(true),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).default('DRAFT'),
  isFeatured: z.boolean().default(false),
  tags: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
  sizeGuide: z
    .object({ unit: z.enum(['in', 'cm']).default('in'), columns: z.array(z.string().max(30)).max(8), rows: z.array(z.object({ size: z.string().max(20), values: z.array(z.string().max(20)).max(8) })).max(20) })
    .optional()
    .nullable(),
  variants: z.array(VariantInput).min(1, 'Add at least one size / colour variant').max(200),
}).refine((p) => p.discountType !== 'PERCENT' || p.discountValue <= 90, { message: 'Percent discount cannot exceed 90%', path: ['discountValue'] });
export type ProductInput = z.infer<typeof ProductInput>;

export const ProductListQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  q: z.string().trim().max(120).optional(),
  categoryId: z.string().optional(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
  stock: z.enum(['low', 'out', 'in']).optional(),
  sort: z.enum(['createdAt', 'name', 'basePrice', 'soldCount', 'updatedAt']).default('createdAt'),
  order: z.enum(['asc', 'desc']).default('desc'),
});

export const BulkPriceInput = z.object({
  variantIds: z.array(z.string()).max(2000).optional(),
  productIds: z.array(z.string()).max(1000).optional(),
  field: z.enum(['sellingPrice', 'costPrice']).default('sellingPrice'),
  mode: z.enum(['set', 'increase_percent', 'decrease_percent', 'increase_amount', 'decrease_amount']),
  value: z.coerce.number().min(0).max(10_000_000),
});

export const BulkStatusInput = z.object({ productIds: z.array(z.string()).min(1).max(1000), status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']) });

export const CategoryInput = z.object({
  name: z.string().trim().min(2).max(60),
  slug: z.string().trim().max(70).regex(/^[a-z0-9-]*$/).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  parentId: z.string().optional().nullable(),
  sortOrder: z.coerce.number().int().default(0),
  isActive: z.boolean().default(true),
});

export const CollectionInput = z.object({
  name: z.string().trim().min(2).max(60),
  slug: z.string().trim().max(70).regex(/^[a-z0-9-]*$/).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  imageUrl: z.string().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
});

export const CouponInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/),
  description: z.string().max(200).optional().nullable(),
  type: z.enum(['PERCENT', 'FIXED', 'FREE_SHIPPING']),
  value: money,
  minOrderAmount: money.default(0),
  maxDiscount: optMoney,
  startsAt: z.coerce.date().optional().nullable(),
  endsAt: z.coerce.date().optional().nullable(),
  usageLimit: z.coerce.number().int().min(1).optional().nullable(),
  perCustomerLimit: z.coerce.number().int().min(1).optional().nullable(),
  isActive: z.boolean().default(true),
}).refine((c) => c.type !== 'PERCENT' || c.value <= 100, { message: 'Percent cannot exceed 100', path: ['value'] });
