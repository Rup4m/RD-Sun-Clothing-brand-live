import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { BadRequest, Conflict, NotFound } from '../../common/utils/errors';
import { sendExport } from '../../common/utils/export';
import { slugify } from '../../common/utils/misc';
import { PageQuery, paged } from '../../common/utils/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { CacheService } from '../cache/cache.service';
import { MAX_IMAGE_BYTES } from '../storage/storage.service';
import { BulkPriceInput, BulkStatusInput, CategoryInput, CollectionInput, CouponInput, ProductInput, ProductListQuery } from './catalog.schemas';
import { EXPORT_COLUMNS, IMPORT_COLUMNS, ImportExportService } from './import-export.service';
import { ProductsService } from './products.service';

const upload = (field: string, max = MAX_IMAGE_BYTES) => FileInterceptor(field, { limits: { fileSize: max, files: 1 } });

@Controller('admin/products')
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly io: ImportExportService,
  ) {}

  @Get()
  @Permissions('products.read')
  list(@Query(zod(ProductListQuery)) q: z.infer<typeof ProductListQuery>) {
    return this.products.list(q);
  }

  @Get('export')
  @Permissions('products.import')
  async export(@Query('format') format: 'csv' | 'xlsx' = 'xlsx', @Res() res: Response) {
    const rows = await this.io.exportRows();
    await sendExport(res, format === 'csv' ? 'csv' : 'xlsx', 'rdsun-products', rows, EXPORT_COLUMNS);
  }

  @Get('import/template')
  @Permissions('products.import')
  template(@Res() res: Response) {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="rdsun-product-import-template.csv"');
    res.send(IMPORT_COLUMNS.join(',') + '\r\nOversized Tee,oversized-tee,T-Shirts,Heavyweight cotton tee,UNISEX,100% Cotton 240GSM,ACTIVE,420,990,M,Black,#111111,,,,,5,20,DHK\r\n');
  }

  @Post('import')
  @Permissions('products.import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  import(@UploadedFile() file: Express.Multer.File, @Query('dryRun') dryRun: string, @CurrentUser() user: AuthUser) {
    if (!file) throw BadRequest('Upload a .csv or .xlsx file');
    if (!/\.(csv|xlsx)$/i.test(file.originalname)) throw BadRequest('Only .csv or .xlsx files are supported');
    return this.io.import(file.buffer, file.originalname, user, dryRun === 'true');
  }

  @Post('bulk/price')
  @Permissions('products.write', 'pricing.write')
  bulkPrice(@Body(zod(BulkPriceInput)) body: z.infer<typeof BulkPriceInput>, @CurrentUser() user: AuthUser) {
    return this.products.bulkPrice(body, user);
  }

  @Post('bulk/status')
  @Permissions('products.write')
  bulkStatus(@Body(zod(BulkStatusInput)) body: z.infer<typeof BulkStatusInput>, @CurrentUser() user: AuthUser) {
    return this.products.bulkStatus(body.productIds, body.status, user);
  }

  @Get(':id')
  @Permissions('products.read')
  get(@Param('id') id: string) {
    return this.products.get(id);
  }

  @Post()
  @Permissions('products.write', 'pricing.write')
  create(@Body(zod(ProductInput)) body: ProductInput, @CurrentUser() user: AuthUser) {
    return this.products.create(body, user);
  }

  @Put(':id')
  @Permissions('products.write')
  update(@Param('id') id: string, @Body(zod(ProductInput)) body: ProductInput, @CurrentUser() user: AuthUser) {
    return this.products.update(id, body, user);
  }

  @Delete(':id')
  @Permissions('products.delete')
  remove(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.products.remove(id, user);
  }

  @Post(':id/duplicate')
  @Permissions('products.write')
  duplicate(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.products.duplicate(id, user);
  }

  @Delete(':id/variants/:variantId')
  @Permissions('products.write')
  removeVariant(@Param('id') id: string, @Param('variantId') vid: string, @CurrentUser() user: AuthUser) {
    return this.products.removeVariant(id, vid, user);
  }

  @Post(':id/images')
  @Permissions('products.write')
  @UseInterceptors(upload('file'))
  addImage(@Param('id') id: string, @UploadedFile() file: Express.Multer.File, @Body() body: { alt?: string; color?: string }) {
    if (!file) throw BadRequest('Image file is required');
    return this.products.addImage(id, file.buffer, { alt: body.alt?.slice(0, 200), color: body.color?.slice(0, 40) });
  }

  @Put(':id/images/order')
  @Permissions('products.write')
  reorder(@Param('id') id: string, @Body(zod(z.object({ ids: z.array(z.string()).max(30) }))) body: { ids: string[] }) {
    return this.products.reorderImages(id, body.ids);
  }

  @Patch(':id/images/:imageId')
  @Permissions('products.write')
  updateImage(@Param('id') id: string, @Param('imageId') imageId: string, @Body(zod(z.object({ alt: z.string().max(200).optional(), color: z.string().max(40).nullable().optional() }))) body: { alt?: string; color?: string | null }) {
    return this.products.updateImage(id, imageId, body);
  }

  @Delete(':id/images/:imageId')
  @Permissions('products.write')
  removeImage(@Param('id') id: string, @Param('imageId') imageId: string) {
    return this.products.removeImage(id, imageId);
  }
}

@Controller('admin')
export class TaxonomyController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  // ─── categories ───
  @Get('categories')
  @Permissions('products.read')
  categories() {
    return this.prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }], include: { _count: { select: { products: true } }, parent: { select: { name: true } } } });
  }

  @Post('categories')
  @Permissions('categories.manage')
  async createCategory(@Body(zod(CategoryInput)) b: z.infer<typeof CategoryInput>) {
    const r = await this.prisma.category.create({ data: { ...b, slug: b.slug || slugify(b.name) } });
    await this.cache.bump('catalog');
    return r;
  }

  @Put('categories/:id')
  @Permissions('categories.manage')
  async updateCategory(@Param('id') id: string, @Body(zod(CategoryInput)) b: z.infer<typeof CategoryInput>) {
    if (b.parentId === id) throw BadRequest('A category cannot be its own parent');
    const r = await this.prisma.category.update({ where: { id }, data: { ...b, slug: b.slug || slugify(b.name) } });
    await this.cache.bump('catalog');
    return r;
  }

  @Delete('categories/:id')
  @Permissions('categories.manage')
  async deleteCategory(@Param('id') id: string) {
    const used = await this.prisma.product.count({ where: { categoryId: id } });
    if (used) throw Conflict(`Category has ${used} products. Move them first.`, 'IN_USE');
    await this.prisma.category.updateMany({ where: { parentId: id }, data: { parentId: null } });
    await this.prisma.category.delete({ where: { id } });
    await this.cache.bump('catalog');
    return { ok: true };
  }

  // ─── collections ───
  @Get('collections')
  @Permissions('products.read')
  collections() {
    return this.prisma.collection.findMany({ orderBy: { createdAt: 'desc' }, include: { _count: { select: { products: true } } } });
  }

  @Post('collections')
  @Permissions('categories.manage')
  async createCollection(@Body(zod(CollectionInput)) b: z.infer<typeof CollectionInput>) {
    const r = await this.prisma.collection.create({ data: { ...b, slug: b.slug || slugify(b.name) } });
    await this.cache.bump('catalog');
    return r;
  }

  @Put('collections/:id')
  @Permissions('categories.manage')
  async updateCollection(@Param('id') id: string, @Body(zod(CollectionInput)) b: z.infer<typeof CollectionInput>) {
    const r = await this.prisma.collection.update({ where: { id }, data: { ...b, slug: b.slug || slugify(b.name) } });
    await this.cache.bump('catalog');
    return r;
  }

  @Delete('collections/:id')
  @Permissions('categories.manage')
  async deleteCollection(@Param('id') id: string) {
    await this.prisma.product.updateMany({ where: { collectionId: id }, data: { collectionId: null } });
    await this.prisma.collection.delete({ where: { id } });
    await this.cache.bump('catalog');
    return { ok: true };
  }

  // ─── coupons ───
  @Get('coupons')
  @Permissions('coupons.manage')
  async coupons(@Query(zod(PageQuery)) q: PageQuery) {
    const where = q.q ? { code: { contains: q.q.toUpperCase() } } : {};
    const [items, total] = await Promise.all([
      this.prisma.coupon.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.coupon.count({ where }),
    ]);
    return paged(items, total, q);
  }

  @Post('coupons')
  @Permissions('coupons.manage')
  createCoupon(@Body(zod(CouponInput)) b: z.infer<typeof CouponInput>) {
    return this.prisma.coupon.create({ data: b });
  }

  @Put('coupons/:id')
  @Permissions('coupons.manage')
  updateCoupon(@Param('id') id: string, @Body(zod(CouponInput)) b: z.infer<typeof CouponInput>) {
    return this.prisma.coupon.update({ where: { id }, data: b });
  }

  @Delete('coupons/:id')
  @Permissions('coupons.manage')
  async deleteCoupon(@Param('id') id: string) {
    const used = await this.prisma.couponRedemption.count({ where: { couponId: id } });
    if (used) {
      await this.prisma.coupon.update({ where: { id }, data: { isActive: false } });
      return { deactivated: true };
    }
    await this.prisma.coupon.delete({ where: { id } });
    return { deleted: true };
  }

  // ─── reviews ───
  @Get('reviews')
  @Permissions('reviews.moderate')
  async reviews(@Query(zod(PageQuery.extend({ status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional() }))) q: PageQuery & { status?: 'PENDING' | 'APPROVED' | 'REJECTED' }) {
    const where = q.status ? { status: q.status } : {};
    const [items, total] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize, include: { product: { select: { name: true, slug: true } }, customer: { select: { name: true } } } }),
      this.prisma.review.count({ where }),
    ]);
    return paged(items, total, q);
  }

  @Patch('reviews/:id')
  @Permissions('reviews.moderate')
  async moderate(@Param('id') id: string, @Body(zod(z.object({ status: z.enum(['APPROVED', 'REJECTED']) }))) b: { status: 'APPROVED' | 'REJECTED' }) {
    const r = await this.prisma.review.update({ where: { id }, data: { status: b.status } }).catch(() => {
      throw NotFound('Review');
    });
    const agg = await this.prisma.review.aggregate({ where: { productId: r.productId, status: 'APPROVED' }, _avg: { rating: true }, _count: true });
    await this.prisma.product.update({ where: { id: r.productId }, data: { ratingAvg: agg._avg.rating ?? 0, ratingCount: agg._count } });
    await this.cache.bump('catalog');
    return r;
  }
}
