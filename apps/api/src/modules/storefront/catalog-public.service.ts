import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { NotFound } from '../../common/utils/errors';
import { D, applyDiscount } from '../../common/utils/money';
import { CacheService } from '../cache/cache.service';

export const ShopQuery = z.object({
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(24),
  q: z.string().trim().max(80).optional(),
  category: z.string().max(80).optional(),
  collection: z.string().max(80).optional(),
  gender: z.enum(['MEN', 'WOMEN', 'UNISEX', 'KIDS']).optional(),
  sizes: z.string().max(200).optional(),
  colors: z.string().max(300).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  inStock: z.enum(['true', 'false']).optional(),
  onSale: z.enum(['true', 'false']).optional(),
  sort: z.enum(['new', 'price_asc', 'price_desc', 'popular', 'rating']).default('new'),
});
export type ShopQuery = z.infer<typeof ShopQuery>;

type CardSource = Prisma.ProductGetPayload<{ include: { images: true; variants: { include: { inventory: true } }; category: { select: { name: true; slug: true } } } }>;

/** Public, cacheable catalog reads. Never exposes cost price, stock counts above a threshold, or internal ids beyond what's needed. */
@Injectable()
export class CatalogPublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  private card(p: CardSource) {
    const variants = p.variants.filter((v) => v.isActive && !v.deletedAt);
    const prices = variants.map((v) => ({ list: D(v.sellingPrice), sale: applyDiscount(D(v.sellingPrice), p.discountType, p.discountValue) }));
    const min = prices.reduce((a, b) => (b.sale.lt(a.sale) ? b : a), prices[0] ?? { list: D(p.basePrice), sale: applyDiscount(D(p.basePrice), p.discountType, p.discountValue) });
    const available = variants.reduce((a, v) => a + Math.max(0, Math.max(0, ...v.inventory.map((i) => i.onHand - i.reserved))), 0);
    const colors = [...new Map(variants.map((v) => [v.color, { name: v.color, hex: v.colorHex }])).values()];
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      category: p.category,
      price: min.sale,
      compareAt: min.list.gt(min.sale) ? min.list : null,
      images: p.images.slice(0, 2).map((i) => ({ url: i.url, alt: i.alt })),
      colors,
      sizes: [...new Set(variants.map((v) => v.size))],
      inStock: available > 0,
      lowStock: available > 0 && available <= 5,
      rating: Number(p.ratingAvg),
      ratingCount: p.ratingCount,
      isNew: !!p.publishedAt && Date.now() - p.publishedAt.getTime() < 30 * 86400_000,
    };
  }

  private cardInclude = {
    images: { orderBy: { sortOrder: 'asc' as const }, take: 2 },
    variants: { where: { deletedAt: null, isActive: true }, include: { inventory: { where: { warehouse: { isActive: true } } } } },
    category: { select: { name: true, slug: true } },
  };

  async list(q: ShopQuery) {
    return this.cache.wrap('catalog', `list:${JSON.stringify(q)}`, 60, async () => {
      const where: Prisma.ProductWhereInput = { status: 'ACTIVE', deletedAt: null };
      if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { tags: { has: q.q.toLowerCase() } }, { category: { name: { contains: q.q, mode: 'insensitive' } } }, { fabric: { contains: q.q, mode: 'insensitive' } }];
      if (q.category) where.category = { OR: [{ slug: q.category }, { parent: { slug: q.category } }] };
      if (q.collection) where.collection = { slug: q.collection };
      if (q.gender) where.gender = { in: [q.gender, 'UNISEX'] };
      if (q.onSale === 'true') where.discountType = { not: 'NONE' };
      const vFilter: Prisma.ProductVariantWhereInput = { isActive: true, deletedAt: null };
      if (q.sizes) vFilter.size = { in: q.sizes.split(',') };
      if (q.colors) vFilter.color = { in: q.colors.split(','), mode: 'insensitive' };
      if (q.minPrice != null || q.maxPrice != null) vFilter.sellingPrice = { gte: q.minPrice, lte: q.maxPrice };
      if (q.inStock === 'true') vFilter.inventory = { some: { onHand: { gt: 0 } } };
      where.variants = { some: vFilter };

      const orderBy: Prisma.ProductOrderByWithRelationInput[] =
        q.sort === 'price_asc' ? [{ basePrice: 'asc' }] : q.sort === 'price_desc' ? [{ basePrice: 'desc' }] : q.sort === 'popular' ? [{ soldCount: 'desc' }, { publishedAt: 'desc' }] : q.sort === 'rating' ? [{ ratingAvg: 'desc' }, { ratingCount: 'desc' }] : [{ publishedAt: 'desc' }, { createdAt: 'desc' }];
      const [rows, total] = await Promise.all([
        this.prisma.product.findMany({ where, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: this.cardInclude }),
        this.prisma.product.count({ where }),
      ]);
      let items = rows.map((r) => this.card(r));
      if (q.inStock === 'true') items = items.filter((i) => i.inStock);
      return { items, total, page: q.page, pageSize: q.pageSize, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) };
    });
  }

  async home() {
    return this.cache.wrap('catalog', 'home', 120, async () => {
      const base = { status: 'ACTIVE' as const, deletedAt: null };
      const [featured, arrivals, best, categories, collections] = await Promise.all([
        this.prisma.product.findMany({ where: { ...base, isFeatured: true }, take: 8, orderBy: { publishedAt: 'desc' }, include: this.cardInclude }),
        this.prisma.product.findMany({ where: base, take: 8, orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }], include: this.cardInclude }),
        this.prisma.product.findMany({ where: { ...base, soldCount: { gt: 0 } }, take: 8, orderBy: { soldCount: 'desc' }, include: this.cardInclude }),
        this.prisma.category.findMany({ where: { isActive: true, parentId: null, products: { some: base } }, orderBy: { sortOrder: 'asc' }, take: 8, include: { products: { where: base, take: 1, orderBy: { soldCount: 'desc' }, include: { images: { take: 1, orderBy: { sortOrder: 'asc' } } } } } }),
        this.prisma.collection.findMany({ where: { isActive: true, products: { some: base } }, take: 4, orderBy: { createdAt: 'desc' } }),
      ]);
      return {
        featured: featured.map((p) => this.card(p)),
        newArrivals: arrivals.map((p) => this.card(p)),
        bestSellers: best.map((p) => this.card(p)),
        categories: categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug, image: c.imageUrl ?? c.products[0]?.images[0]?.url ?? null })),
        collections,
      };
    });
  }

  async product(slug: string) {
    return this.cache.wrap('catalog', `p:${slug}`, 30, async () => {
      const p = await this.prisma.product.findFirst({
        where: { slug, status: 'ACTIVE', deletedAt: null },
        include: {
          images: { orderBy: { sortOrder: 'asc' } },
          category: { select: { id: true, name: true, slug: true } },
          collection: { select: { name: true, slug: true } },
          variants: { where: { deletedAt: null, isActive: true }, orderBy: [{ createdAt: 'asc' }], include: { inventory: { where: { warehouse: { isActive: true } } } } },
        },
      });
      if (!p) throw NotFound('Product');
      const variants = p.variants.map((v) => {
        const avail = Math.max(0, ...v.inventory.map((i) => i.onHand - i.reserved), 0);
        const sale = applyDiscount(D(v.sellingPrice), p.discountType, p.discountValue);
        return {
          id: v.id,
          sku: v.sku,
          size: v.size,
          color: v.color,
          colorHex: v.colorHex,
          price: sale,
          compareAt: D(v.sellingPrice).gt(sale) ? D(v.sellingPrice) : null,
          // Only reveal exact counts when low (urgency + accuracy) — never full inventory.
          stock: avail <= 0 ? 'out' : avail <= Math.min(5, v.reorderLevel || 5) ? 'low' : 'in',
          left: avail > 0 && avail <= 5 ? avail : null,
        };
      });
      const related = await this.prisma.product.findMany({ where: { status: 'ACTIVE', deletedAt: null, categoryId: p.categoryId, NOT: { id: p.id } }, take: 4, orderBy: { soldCount: 'desc' }, include: this.cardInclude });
      const reviews = await this.prisma.review.findMany({ where: { productId: p.id, status: 'APPROVED' }, orderBy: { createdAt: 'desc' }, take: 10, include: { customer: { select: { name: true } } } });
      return {
        id: p.id,
        name: p.name,
        slug: p.slug,
        description: p.description,
        brand: p.brand,
        gender: p.gender,
        fabric: p.fabric,
        careInstructions: p.careInstructions,
        category: p.category,
        collection: p.collection,
        sizeGuide: p.sizeGuide,
        tags: p.tags,
        images: p.images.map((i) => ({ id: i.id, url: i.url, alt: i.alt, color: i.color })),
        variants,
        rating: Number(p.ratingAvg),
        ratingCount: p.ratingCount,
        reviews: reviews.map((r) => ({ id: r.id, rating: r.rating, title: r.title, body: r.body, verified: r.verifiedPurchase, author: r.customer.name.split(' ')[0], createdAt: r.createdAt })),
        related: related.map((r) => this.card(r)),
      };
    });
  }

  async filters(category?: string) {
    return this.cache.wrap('catalog', `filters:${category ?? ''}`, 300, async () => {
      const where: Prisma.ProductVariantWhereInput = { isActive: true, deletedAt: null, product: { status: 'ACTIVE', deletedAt: null, ...(category ? { category: { slug: category } } : {}) } };
      const [sizes, colors, price] = await Promise.all([
        this.prisma.productVariant.findMany({ where, distinct: ['size'], select: { size: true } }),
        this.prisma.productVariant.findMany({ where, distinct: ['color'], select: { color: true, colorHex: true } }),
        this.prisma.productVariant.aggregate({ where, _min: { sellingPrice: true }, _max: { sellingPrice: true } }),
      ]);
      const order = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL'];
      return {
        sizes: sizes.map((s) => s.size).sort((a, b) => (order.indexOf(a) + 1 || 99 + Number(a) || 999) - (order.indexOf(b) + 1 || 99 + Number(b) || 999)),
        colors: colors.map((c) => ({ name: c.color, hex: c.colorHex })),
        minPrice: Number(price._min.sellingPrice ?? 0),
        maxPrice: Number(price._max.sellingPrice ?? 0),
      };
    });
  }

  categories() {
    return this.cache.wrap('catalog', 'categories', 300, () =>
      this.prisma.category.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], select: { id: true, name: true, slug: true, description: true, imageUrl: true, parentId: true, _count: { select: { products: { where: { status: 'ACTIVE', deletedAt: null } } } } } }),
    );
  }

  async suggest(q: string) {
    if (q.length < 2) return [];
    const rows = await this.prisma.product.findMany({ where: { status: 'ACTIVE', deletedAt: null, name: { contains: q, mode: 'insensitive' } }, take: 6, select: { name: true, slug: true, images: { take: 1, orderBy: { sortOrder: 'asc' }, select: { url: true } } } });
    return rows.map((r) => ({ name: r.name, slug: r.slug, image: r.images[0]?.url ?? null }));
  }
}
