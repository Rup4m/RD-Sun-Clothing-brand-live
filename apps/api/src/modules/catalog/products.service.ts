import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuthUser, hasPermission } from '../../common/decorators';
import { BadRequest, Conflict, Forbidden, NotFound } from '../../common/utils/errors';
import { D, applyDiscount } from '../../common/utils/money';
import { nextSequence, randomToken, slugify } from '../../common/utils/misc';
import { paged } from '../../common/utils/pagination';
import { buildSku, internalEan13, isValidEan13 } from '../barcodes/barcode.util';
import { AuditService } from '../audit/audit.service';
import { StorageService } from '../storage/storage.service';
import { CacheService } from '../cache/cache.service';
import { BulkPriceInput, ProductInput, ProductListQuery, VariantInput } from './catalog.schemas';

export const productInclude = {
  category: { select: { id: true, name: true, slug: true } },
  collection: { select: { id: true, name: true, slug: true } },
  images: { orderBy: { sortOrder: 'asc' } },
  variants: {
    where: { deletedAt: null },
    orderBy: [{ color: 'asc' }, { createdAt: 'asc' }],
    include: { barcodes: true, inventory: { include: { warehouse: { select: { id: true, code: true, name: true } } } }, locations: { include: { bin: { select: { label: true } } } } },
  },
} satisfies Prisma.ProductInclude;

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly cache: CacheService,
  ) {}

  async list(q: z.infer<typeof ProductListQuery>) {
    const where: Prisma.ProductWhereInput = { deletedAt: null };
    if (q.status) where.status = q.status;
    if (q.categoryId) where.categoryId = q.categoryId;
    if (q.q) {
      where.OR = [
        { name: { contains: q.q, mode: 'insensitive' } },
        { variants: { some: { sku: { contains: q.q, mode: 'insensitive' } } } },
        { variants: { some: { barcodes: { some: { code: q.q } } } } },
      ];
    }
    if (q.stock) {
      const ids = await this.productIdsByStock(q.stock);
      where.id = { in: ids };
    }
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy: { [q.sort]: q.order },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          category: { select: { name: true } },
          images: { take: 1, orderBy: { sortOrder: 'asc' } },
          variants: { where: { deletedAt: null }, select: { id: true, sellingPrice: true, reorderLevel: true, inventory: { select: { onHand: true, reserved: true } } } },
        },
      }),
      this.prisma.product.count({ where }),
    ]);
    return paged(
      items.map(({ variants, images, ...p }) => {
        const stock = variants.reduce((a, v) => a + v.inventory.reduce((s, i) => s + i.onHand - i.reserved, 0), 0);
        const low = variants.filter((v) => {
          const av = v.inventory.reduce((s, i) => s + i.onHand - i.reserved, 0);
          return av > 0 && av <= v.reorderLevel;
        }).length;
        const prices = variants.map((v) => Number(v.sellingPrice));
        return { ...p, image: images[0]?.url ?? null, variantCount: variants.length, available: stock, lowVariants: low, minPrice: prices.length ? Math.min(...prices) : Number(p.basePrice), maxPrice: prices.length ? Math.max(...prices) : Number(p.basePrice) };
      }),
      total,
      q,
    );
  }

  private async productIdsByStock(kind: 'low' | 'out' | 'in') {
    const rows = await this.prisma.$queryRaw<{ productId: string }[]>`
      SELECT v."productId"
        FROM "product_variants" v
        LEFT JOIN "inventory" i ON i."variantId" = v."id"
       WHERE v."deletedAt" IS NULL
       GROUP BY v."id", v."productId", v."reorderLevel"
      HAVING CASE ${kind}
               WHEN 'out' THEN COALESCE(SUM(i."onHand" - i."reserved"), 0) <= 0
               WHEN 'low' THEN COALESCE(SUM(i."onHand" - i."reserved"), 0) BETWEEN 1 AND v."reorderLevel"
               ELSE COALESCE(SUM(i."onHand" - i."reserved"), 0) > 0
             END`;
    return [...new Set(rows.map((r) => r.productId))];
  }

  async get(id: string) {
    const p = await this.prisma.product.findFirst({ where: { id, deletedAt: null }, include: productInclude });
    if (!p) throw NotFound('Product');
    return p;
  }

  private assertPricing(user: AuthUser, touched: boolean) {
    if (touched && !hasPermission(user, 'pricing.write')) throw Forbidden('Changing prices requires the pricing.write permission');
  }

  private async uniqueSlug(tx: Tx, base: string, excludeId?: string) {
    const root = slugify(base) || 'product';
    let slug = root;
    for (let i = 2; ; i++) {
      const hit = await tx.product.findFirst({ where: { slug, ...(excludeId ? { NOT: { id: excludeId } } : {}) }, select: { id: true } });
      if (!hit) return slug;
      slug = `${root}-${i}`;
    }
  }

  private async skuPrefixFor(tx: Tx, productId?: string) {
    if (productId) {
      const v = await tx.productVariant.findFirst({ where: { productId }, orderBy: { createdAt: 'asc' }, select: { sku: true } });
      const m = v?.sku.match(/^([A-Z]+-\d{5})-/);
      if (m) return m[1];
    }
    const seq = await nextSequence(tx, 'product');
    return buildSku(seq, 'x', 'x').split('-').slice(0, 2).join('-');
  }

  private async createVariant(tx: Tx, productId: string, prefix: string, v: VariantInput, defaults: { costPrice: Prisma.Decimal.Value; sellingPrice: Prisma.Decimal.Value }) {
    const sku = v.sku?.trim().toUpperCase() || `${prefix}-${buildSku(0, v.color, v.size).split('-').slice(2).join('-')}`;
    let code = v.barcode?.trim();
    if (!code) code = internalEan13(await nextSequence(tx, 'barcode'));
    const dup = await tx.barcode.findUnique({ where: { code } });
    if (dup) throw Conflict(`Barcode ${code} is already assigned to another variant`, 'DUPLICATE_BARCODE');
    const skuDup = await tx.productVariant.findUnique({ where: { sku } });
    if (skuDup) throw Conflict(`SKU ${sku} already exists`, 'DUPLICATE_SKU');
    return tx.productVariant.create({
      data: {
        productId,
        sku,
        qrToken: randomToken(16),
        size: v.size,
        color: v.color,
        colorHex: v.colorHex ?? null,
        costPrice: v.costPrice ?? defaults.costPrice,
        sellingPrice: v.sellingPrice ?? defaults.sellingPrice,
        reorderLevel: v.reorderLevel ?? 5,
        weightGrams: v.weightGrams ?? 300,
        isActive: v.isActive ?? true,
        barcodes: { create: { code, symbology: isValidEan13(code) ? 'EAN13' : 'CODE128', isPrimary: true } },
      },
    });
  }

  private checkDuplicateCombos(variants: VariantInput[]) {
    const seen = new Set<string>();
    for (const v of variants) {
      const k = `${v.size.toLowerCase()}|${v.color.toLowerCase()}`;
      if (seen.has(k)) throw BadRequest(`Duplicate variant ${v.color} / ${v.size}`, 'DUPLICATE_VARIANT');
      seen.add(k);
    }
  }

  async create(input: ProductInput, user: AuthUser) {
    this.checkDuplicateCombos(input.variants);
    const product = await this.prisma.tx(async (tx) => {
      const { variants, ...data } = input;
      const slug = await this.uniqueSlug(tx, data.slug || data.name);
      const p = await tx.product.create({
        data: {
          ...data,
          slug,
          sizeGuide: data.sizeGuide ?? Prisma.JsonNull,
          publishedAt: data.status === 'ACTIVE' ? new Date() : null,
        },
      });
      const prefix = await this.skuPrefixFor(tx);
      for (const v of variants) await this.createVariant(tx, p.id, prefix, v, { costPrice: data.costPrice, sellingPrice: data.basePrice });
      await this.audit.log({ actorId: user.id, action: 'product.create', entityType: 'Product', entityId: p.id, summary: p.name }, tx);
      return p;
    });
    await this.cache.bump('catalog');
    return this.get(product.id);
  }

  async update(id: string, input: ProductInput, user: AuthUser) {
    this.checkDuplicateCombos(input.variants);
    const current = await this.get(id);
    const priceTouched =
      !D(current.costPrice).equals(input.costPrice) ||
      !D(current.basePrice).equals(input.basePrice) ||
      current.discountType !== input.discountType ||
      !D(current.discountValue).equals(input.discountValue) ||
      input.variants.some((v) => {
        const cv = current.variants.find((x) => x.id === v.id);
        if (!cv) return false;
        return (v.sellingPrice != null && !D(cv.sellingPrice).equals(v.sellingPrice)) || (v.costPrice != null && !D(cv.costPrice).equals(v.costPrice));
      });
    this.assertPricing(user, priceTouched);

    await this.prisma.tx(async (tx) => {
      const { variants, ...data } = input;
      const slug = data.slug ? await this.uniqueSlug(tx, data.slug, id) : current.slug;
      await tx.product.update({
        where: { id },
        data: {
          ...data,
          slug,
          sizeGuide: data.sizeGuide ?? Prisma.JsonNull,
          publishedAt: data.status === 'ACTIVE' && !current.publishedAt ? new Date() : current.publishedAt,
        },
      });
      const prefix = await this.skuPrefixFor(tx, id);
      for (const v of variants) {
        if (v.id) {
          const existing = current.variants.find((x) => x.id === v.id);
          if (!existing) throw BadRequest('Variant does not belong to this product');
          await tx.productVariant.update({
            where: { id: v.id },
            data: {
              size: v.size,
              color: v.color,
              colorHex: v.colorHex ?? null,
              costPrice: v.costPrice ?? existing.costPrice,
              sellingPrice: v.sellingPrice ?? existing.sellingPrice,
              reorderLevel: v.reorderLevel ?? existing.reorderLevel,
              weightGrams: v.weightGrams ?? existing.weightGrams,
              isActive: v.isActive ?? existing.isActive,
              ...(v.sku && v.sku.toUpperCase() !== existing.sku ? { sku: v.sku.toUpperCase() } : {}),
            },
          });
          const primary = existing.barcodes.find((b) => b.isPrimary);
          if (v.barcode && v.barcode !== primary?.code) {
            if (primary) await tx.barcode.update({ where: { id: primary.id }, data: { isPrimary: false } });
            await tx.barcode.create({ data: { variantId: v.id, code: v.barcode, symbology: isValidEan13(v.barcode) ? 'EAN13' : 'CODE128', isPrimary: true } });
          }
        } else {
          await this.createVariant(tx, id, prefix, v, { costPrice: data.costPrice, sellingPrice: data.basePrice });
        }
      }
      await this.audit.log({ actorId: user.id, action: 'product.update', entityType: 'Product', entityId: id, summary: input.name, before: { basePrice: current.basePrice, costPrice: current.costPrice, status: current.status }, after: { basePrice: input.basePrice, costPrice: input.costPrice, status: input.status } }, tx);
    });
    await this.cache.bump('catalog');
    return this.get(id);
  }

  /** Removes a variant. Variants with any history are deactivated (soft-deleted) instead. */
  async removeVariant(productId: string, variantId: string, user: AuthUser) {
    const v = await this.prisma.productVariant.findFirst({ where: { id: variantId, productId }, include: { _count: { select: { movements: true, orderItems: true } }, inventory: true } });
    if (!v) throw NotFound('Variant');
    const stock = v.inventory.reduce((a, i) => a + i.onHand + i.damaged, 0);
    if (stock > 0) throw Conflict('Variant still has stock. Adjust stock to zero first.', 'HAS_STOCK');
    if (v._count.movements + v._count.orderItems > 0) {
      await this.prisma.productVariant.update({ where: { id: variantId }, data: { isActive: false, deletedAt: new Date() } });
    } else {
      await this.prisma.productVariant.delete({ where: { id: variantId } });
    }
    await this.audit.log({ actorId: user.id, action: 'variant.remove', entityType: 'ProductVariant', entityId: variantId, summary: v.sku });
    await this.cache.bump('catalog');
    return { ok: true };
  }

  async remove(id: string, user: AuthUser) {
    const p = await this.prisma.product.findUnique({ where: { id }, include: { _count: { select: { orderItems: true } }, variants: { select: { id: true, _count: { select: { movements: true } } } } } });
    if (!p) throw NotFound('Product');
    const hasHistory = p._count.orderItems > 0 || p.variants.some((v) => v._count.movements > 0);
    if (hasHistory) {
      await this.prisma.product.update({ where: { id }, data: { status: 'ARCHIVED' } });
      await this.audit.log({ actorId: user.id, action: 'product.archive', entityType: 'Product', entityId: id, summary: p.name });
      await this.cache.bump('catalog');
      return { archived: true };
    }
    const images = await this.prisma.productImage.findMany({ where: { productId: id } });
    await this.prisma.product.delete({ where: { id } });
    await Promise.all(images.map((i) => this.storage.remove(i.storageKey)));
    await this.audit.log({ actorId: user.id, action: 'product.delete', entityType: 'Product', entityId: id, summary: p.name });
    await this.cache.bump('catalog');
    return { deleted: true };
  }

  async duplicate(id: string, user: AuthUser) {
    const src = await this.get(id);
    const copy = await this.prisma.tx(async (tx) => {
      const slug = await this.uniqueSlug(tx, `${src.slug}-copy`);
      const p = await tx.product.create({
        data: {
          name: `${src.name} (Copy)`,
          slug,
          description: src.description,
          categoryId: src.categoryId,
          collectionId: src.collectionId,
          brand: src.brand,
          gender: src.gender,
          fabric: src.fabric,
          careInstructions: src.careInstructions,
          costPrice: src.costPrice,
          basePrice: src.basePrice,
          discountType: src.discountType,
          discountValue: src.discountValue,
          taxRate: src.taxRate,
          taxInclusive: src.taxInclusive,
          status: 'DRAFT',
          tags: src.tags,
          sizeGuide: src.sizeGuide ?? Prisma.JsonNull,
          images: { create: src.images.map((i) => ({ url: i.url, alt: i.alt, color: i.color, sortOrder: i.sortOrder })) },
        },
      });
      const prefix = await this.skuPrefixFor(tx);
      for (const v of src.variants.filter((x) => x.isActive)) {
        await this.createVariant(tx, p.id, prefix, { size: v.size, color: v.color, colorHex: v.colorHex, costPrice: Number(v.costPrice), sellingPrice: Number(v.sellingPrice), reorderLevel: v.reorderLevel, weightGrams: v.weightGrams }, { costPrice: src.costPrice, sellingPrice: src.basePrice });
      }
      await this.audit.log({ actorId: user.id, action: 'product.duplicate', entityType: 'Product', entityId: p.id, summary: `from ${src.id}` }, tx);
      return p;
    });
    return this.get(copy.id);
  }

  async bulkPrice(input: z.infer<typeof BulkPriceInput>, user: AuthUser) {
    if (!input.variantIds?.length && !input.productIds?.length) throw BadRequest('Select at least one product or variant');
    const variants = await this.prisma.productVariant.findMany({
      where: { deletedAt: null, OR: [{ id: { in: input.variantIds ?? [] } }, { productId: { in: input.productIds ?? [] } }] },
      select: { id: true, sku: true, sellingPrice: true, costPrice: true },
    });
    const f = input.field;
    await this.prisma.tx(async (tx) => {
      for (const v of variants) {
        const cur = D(v[f]);
        let next = cur;
        switch (input.mode) {
          case 'set': next = D(input.value); break;
          case 'increase_percent': next = cur.times(1 + input.value / 100); break;
          case 'decrease_percent': next = cur.times(1 - input.value / 100); break;
          case 'increase_amount': next = cur.plus(input.value); break;
          case 'decrease_amount': next = cur.minus(input.value); break;
        }
        if (next.isNegative()) next = D(0);
        await tx.productVariant.update({ where: { id: v.id }, data: { [f]: next.toDecimalPlaces(2) } });
      }
      await this.audit.log({ actorId: user.id, action: 'pricing.bulk_update', entityType: 'ProductVariant', summary: `${input.mode} ${input.value} on ${f} for ${variants.length} variants` }, tx);
    });
    await this.cache.bump('catalog');
    return { updated: variants.length };
  }

  async bulkStatus(productIds: string[], status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED', user: AuthUser) {
    const r = await this.prisma.product.updateMany({ where: { id: { in: productIds }, deletedAt: null }, data: { status, ...(status === 'ACTIVE' ? { publishedAt: new Date() } : {}) } });
    await this.audit.log({ actorId: user.id, action: 'product.bulk_status', entityType: 'Product', summary: `${status} × ${r.count}` });
    await this.cache.bump('catalog');
    return { updated: r.count };
  }

  // ───── images ─────

  async addImage(productId: string, file: Buffer, meta: { alt?: string; color?: string }) {
    const p = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true, name: true, _count: { select: { images: true } } } });
    if (!p) throw NotFound('Product');
    if (p._count.images >= 15) throw BadRequest('A product can have at most 15 images');
    const stored = await this.storage.putImage(file);
    const img = await this.prisma.productImage.create({ data: { productId, url: stored.url, storageKey: stored.key, alt: meta.alt ?? p.name, color: meta.color || null, sortOrder: p._count.images } });
    await this.cache.bump('catalog');
    return img;
  }

  async reorderImages(productId: string, ids: string[]) {
    await this.prisma.$transaction(ids.map((id, i) => this.prisma.productImage.updateMany({ where: { id, productId }, data: { sortOrder: i } })));
    await this.cache.bump('catalog');
    return { ok: true };
  }

  async updateImage(productId: string, imageId: string, data: { alt?: string; color?: string | null }) {
    await this.prisma.productImage.updateMany({ where: { id: imageId, productId }, data });
    await this.cache.bump('catalog');
    return { ok: true };
  }

  async removeImage(productId: string, imageId: string) {
    const img = await this.prisma.productImage.findFirst({ where: { id: imageId, productId } });
    if (!img) throw NotFound('Image');
    await this.prisma.productImage.delete({ where: { id: imageId } });
    // Only delete the file if no other product (e.g. a duplicate) references it.
    const shared = await this.prisma.productImage.count({ where: { url: img.url } });
    if (!shared) await this.storage.remove(img.storageKey);
    await this.cache.bump('catalog');
    return { ok: true };
  }

  /** Price a variant would sell for right now (after product-level discount). */
  static effectivePrice(variant: { sellingPrice: Prisma.Decimal }, product: { discountType: 'NONE' | 'PERCENT' | 'FIXED'; discountValue: Prisma.Decimal }) {
    return applyDiscount(D(variant.sellingPrice), product.discountType, product.discountValue);
  }
}
