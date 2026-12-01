import { Body, Controller, Get, Param, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { AuthUser, CurrentUser, Permissions, Public, hasPermission } from '../../common/decorators';
import { zod } from '../../common/pipes/zod.pipe';
import { BadRequest, Conflict, NotFound } from '../../common/utils/errors';
import { nextSequence } from '../../common/utils/misc';
import { applyDiscount, D } from '../../common/utils/money';
import { PrismaService } from '../../prisma/prisma.service';
import { SettingsService } from '../settings/settings.service';
import { barcodePng, barcodeSvg, internalEan13, isValidEan13, qrPng } from './barcode.util';
import { LabelsService } from './labels.service';
import { env } from '../../config/env';

const LabelsInput = z.object({
  items: z.array(z.object({ variantId: z.string(), copies: z.coerce.number().int().min(1).max(500).default(1) })).min(1).max(1000),
  template: z.enum(['thermal-50x30', 'thermal-38x25', 'a4-3x8']).optional(),
  format: z.enum(['pdf', 'zpl']).default('pdf'),
  showPrice: z.boolean().optional(),
  withQr: z.boolean().default(true),
});

@Controller('admin/barcodes')
export class BarcodesController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly labels: LabelsService,
    private readonly settings: SettingsService,
  ) {}

  @Post('labels')
  @Permissions('barcodes.print')
  async print(@Body(zod(LabelsInput)) b: z.infer<typeof LabelsInput>, @Res() res: Response) {
    const s = await this.settings.get('labels');
    const showPrice = b.showPrice ?? s.showPrice;
    if (b.format === 'zpl') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="labels.zpl"');
      return res.send(await this.labels.zpl(b.items, { showPrice }));
    }
    const pdf = await this.labels.pdf(b.items, b.template ?? s.template, { showPrice, withQr: b.withQr });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="labels.pdf"');
    res.send(pdf);
  }

  /** Assigns internal EAN-13 codes to variants that have no primary barcode. */
  @Post('generate')
  @Permissions('barcodes.print', 'products.write')
  async generate(@Body(zod(z.object({ variantIds: z.array(z.string()).max(2000).optional() }))) b: { variantIds?: string[] }) {
    const missing = await this.prisma.productVariant.findMany({ where: { deletedAt: null, ...(b.variantIds?.length ? { id: { in: b.variantIds } } : {}), barcodes: { none: { isPrimary: true } } }, select: { id: true } });
    await this.prisma.tx(async (tx) => {
      for (const v of missing) {
        const code = internalEan13(await nextSequence(tx, 'barcode'));
        await tx.barcode.create({ data: { variantId: v.id, code, symbology: 'EAN13', isPrimary: true } });
      }
    }, { timeout: 120_000 });
    return { generated: missing.length };
  }

  @Post('validate')
  @Permissions('products.read')
  async validate(@Body(zod(z.object({ code: z.string().trim().min(1).max(40), excludeVariantId: z.string().optional() }))) b: { code: string; excludeVariantId?: string }) {
    const hit = await this.prisma.barcode.findUnique({ where: { code: b.code }, include: { variant: { select: { sku: true } } } });
    const looksEan = /^\d{13}$/.test(b.code);
    return { available: !hit || hit.variantId === b.excludeVariantId, usedBy: hit && hit.variantId !== b.excludeVariantId ? hit.variant.sku : null, validEan13: looksEan ? isValidEan13(b.code) : null };
  }

  @Post('variants/:id/barcodes')
  @Permissions('products.write')
  async addBarcode(@Param('id') id: string, @Body(zod(z.object({ code: z.string().trim().min(4).max(40), makePrimary: z.boolean().default(false) }))) b: { code: string; makePrimary: boolean }) {
    if (await this.prisma.barcode.findUnique({ where: { code: b.code } })) throw Conflict('Barcode already in use', 'DUPLICATE_BARCODE');
    if (/^\d{13}$/.test(b.code) && !isValidEan13(b.code)) throw BadRequest('Invalid EAN-13 check digit');
    return this.prisma.tx(async (tx) => {
      if (b.makePrimary) await tx.barcode.updateMany({ where: { variantId: id, isPrimary: true }, data: { isPrimary: false } });
      const hasPrimary = await tx.barcode.count({ where: { variantId: id, isPrimary: true } });
      return tx.barcode.create({ data: { variantId: id, code: b.code, symbology: isValidEan13(b.code) ? 'EAN13' : 'CODE128', isPrimary: b.makePrimary || !hasPrimary } });
    });
  }

  @Get('image/:code')
  @Permissions('products.read')
  async image(@Param('code') code: string, @Query('format') format: 'png' | 'svg' = 'svg', @Res() res: Response) {
    const bc = await this.prisma.barcode.findUnique({ where: { code } });
    const sym = bc?.symbology ?? 'CODE128';
    if (format === 'png') {
      res.setHeader('Content-Type', 'image/png');
      return res.send(await barcodePng(code, sym));
    }
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(await barcodeSvg(code, sym));
  }

  @Get('qr/:variantId')
  @Permissions('products.read')
  async qr(@Param('variantId') id: string, @Res() res: Response) {
    const v = await this.prisma.productVariant.findUnique({ where: { id }, select: { qrToken: true } });
    if (!v) throw NotFound('Variant');
    res.setHeader('Content-Type', 'image/png');
    res.send(await qrPng(`${env().APP_URL}/q/${v.qrToken}`, 320));
  }
}

/**
 * Scanner endpoint: resolves barcode / SKU / QR token / QR URL / bin label to a variant with full stock
 * (staff only). The public QR resolver below reveals only public product info.
 */
@Controller()
export class ScanController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('admin/scan/:code')
  @Permissions('scan.use')
  async scan(@Param('code') raw: string, @CurrentUser() user: AuthUser) {
    let code = decodeURIComponent(raw).trim();
    const qrMatch = code.match(/\/q\/([A-Za-z0-9_-]+)$/);
    if (qrMatch) code = qrMatch[1];

    const bin = await this.prisma.warehouseBin.findUnique({ where: { label: code.toUpperCase() } });
    if (bin) return { kind: 'bin', label: bin.label, warehouseId: bin.warehouseId };

    const bc = await this.prisma.barcode.findUnique({ where: { code } });
    const variant = await this.prisma.productVariant.findFirst({
      where: bc ? { id: bc.variantId } : { OR: [{ sku: code.toUpperCase() }, { qrToken: code }] },
      include: {
        product: { select: { id: true, name: true, slug: true, status: true, discountType: true, discountValue: true, images: { take: 1, orderBy: { sortOrder: 'asc' } } } },
        barcodes: true,
        inventory: { include: { warehouse: { select: { code: true, name: true } } } },
        locations: { include: { bin: { select: { label: true } } } },
      },
    });
    if (!variant) {
      const order = await this.prisma.order.findUnique({ where: { orderNumber: code.toUpperCase() }, select: { id: true, orderNumber: true, status: true } });
      if (order) return { kind: 'order', ...order };
      throw NotFound(`No variant, order or bin matches "${code}"`);
    }
    const canSeeCost = hasPermission(user, 'pricing.write') || hasPermission(user, 'finance.read');
    const { costPrice, ...rest } = variant;
    return {
      kind: 'variant',
      ...rest,
      ...(canSeeCost ? { costPrice } : {}),
      price: applyDiscount(D(variant.sellingPrice), variant.product.discountType, variant.product.discountValue),
      totals: {
        onHand: variant.inventory.reduce((a, i) => a + i.onHand, 0),
        reserved: variant.inventory.reduce((a, i) => a + i.reserved, 0),
        damaged: variant.inventory.reduce((a, i) => a + i.damaged, 0),
        available: variant.inventory.reduce((a, i) => a + i.onHand - i.reserved, 0),
      },
    };
  }

  /** Public QR resolution: only returns the public product slug — never stock or business data. */
  @Public()
  @Get('store/q/:token')
  async publicQr(@Param('token') token: string) {
    const v = await this.prisma.productVariant.findUnique({ where: { qrToken: token }, select: { product: { select: { slug: true, status: true } } } });
    if (!v || v.product.status !== 'ACTIVE') throw NotFound('Product');
    return { slug: v.product.slug };
  }
}
