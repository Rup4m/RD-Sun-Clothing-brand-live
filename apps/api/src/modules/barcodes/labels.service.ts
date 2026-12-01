import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../../prisma/prisma.service';
import { BadRequest, NotFound } from '../../common/utils/errors';
import { applyDiscount, D } from '../../common/utils/money';
import { env } from '../../config/env';
import { barcodePng, qrPng } from './barcode.util';

export type LabelTemplate = 'thermal-50x30' | 'thermal-38x25' | 'a4-3x8';
const MM = 72 / 25.4;

interface LabelData {
  brand: string;
  name: string;
  size: string;
  color: string;
  sku: string;
  code: string;
  symbology: 'CODE128' | 'EAN13';
  price: string;
  qr: string;
}

@Injectable()
export class LabelsService {
  constructor(private readonly prisma: PrismaService) {}

  private async load(items: Array<{ variantId: string; copies: number }>) {
    const ids = items.map((i) => i.variantId);
    const variants = await this.prisma.productVariant.findMany({ where: { id: { in: ids } }, include: { product: true, barcodes: { where: { isPrimary: true } } } });
    const out: LabelData[] = [];
    for (const it of items) {
      const v = variants.find((x) => x.id === it.variantId);
      if (!v) throw NotFound(`Variant ${it.variantId}`);
      const bc = v.barcodes[0];
      const price = applyDiscount(D(v.sellingPrice), v.product.discountType, v.product.discountValue);
      const label: LabelData = {
        brand: env().BRAND_NAME.toUpperCase(),
        name: v.product.name,
        size: v.size,
        color: v.color,
        sku: v.sku,
        code: bc?.code ?? v.sku,
        symbology: bc?.symbology ?? 'CODE128',
        price: `Tk ${Number(price).toLocaleString('en-IN')}`,
        qr: `${env().APP_URL}/q/${v.qrToken}`,
      };
      for (let c = 0; c < Math.min(it.copies, 500); c++) out.push(label);
    }
    if (out.length > 5000) throw BadRequest('Maximum 5000 labels per batch');
    return out;
  }

  /** PDF labels: thermal roll sizes (one label per page) or A4 sticker sheet (3×8). */
  async pdf(items: Array<{ variantId: string; copies: number }>, template: LabelTemplate, opts: { showPrice: boolean; withQr: boolean }) {
    const labels = await this.load(items);
    const cache = new Map<string, Buffer>();
    const bar = async (l: LabelData) => {
      if (!cache.has(l.code)) cache.set(l.code, await barcodePng(l.code, l.symbology, { scale: 3, height: 9, text: true }));
      return cache.get(l.code)!;
    };
    const qrCache = new Map<string, Buffer>();
    const qr = async (l: LabelData) => {
      if (!qrCache.has(l.qr)) qrCache.set(l.qr, await qrPng(l.qr, 200));
      return qrCache.get(l.qr)!;
    };

    const thermal = template !== 'a4-3x8';
    const [w, h] = template === 'thermal-38x25' ? [38 * MM, 25 * MM] : [50 * MM, 30 * MM];
    const doc = thermal ? new PDFDocument({ size: [w, h], margin: 0, autoFirstPage: false }) : new PDFDocument({ size: 'A4', margin: 0, autoFirstPage: false });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    const done = new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));

    const draw = async (l: LabelData, x: number, y: number, lw: number, lh: number) => {
      const pad = 2 * MM;
      const small = lw < 40 * MM;
      const qrSize = opts.withQr && !small ? lh * 0.42 : 0;
      doc.font('Helvetica-Bold').fontSize(small ? 5.5 : 6.5).fillColor('#000').text(l.brand, x + pad, y + pad, { width: lw - pad * 2 - qrSize, characterSpacing: 1 });
      doc.font('Helvetica').fontSize(small ? 5.5 : 6.5).text(l.name, x + pad, doc.y + 0.5, { width: lw - pad * 2 - qrSize, height: small ? 7 : 8, ellipsis: true, lineBreak: false });
      doc.text(`${l.color} / ${l.size}${opts.showPrice ? `   ${l.price}` : ''}`, x + pad, doc.y + 0.5, { width: lw - pad * 2 - qrSize, lineBreak: false });
      if (qrSize) doc.image(await qr(l), x + lw - pad - qrSize, y + pad * 0.6, { width: qrSize, height: qrSize });
      const barTop = y + lh * (small ? 0.44 : 0.47);
      doc.image(await bar(l), x + pad, barTop, { width: lw - pad * 2, height: lh - (barTop - y) - pad * 1.1 });
      doc.font('Helvetica').fontSize(4.5).text(l.sku, x + pad, y + lh - pad * 0.95, { width: lw - pad * 2, align: 'center', lineBreak: false });
    };

    if (thermal) {
      for (const l of labels) {
        doc.addPage({ size: [w, h], margin: 0 });
        await draw(l, 0, 0, w, h);
      }
    } else {
      const cols = 3;
      const rows = 8;
      const mx = 7 * MM;
      const my = 13 * MM;
      const lw = (210 * MM - mx * 2) / cols;
      const lh = (297 * MM - my * 2) / rows;
      for (let i = 0; i < labels.length; i++) {
        if (i % (cols * rows) === 0) doc.addPage({ size: 'A4', margin: 0 });
        const k = i % (cols * rows);
        await draw(labels[i], mx + (k % cols) * lw, my + Math.floor(k / cols) * lh, lw, lh);
      }
    }
    doc.end();
    return done;
  }

  /** ZPL II for Zebra / compatible thermal printers (203 dpi, 50×30 mm). */
  async zpl(items: Array<{ variantId: string; copies: number }>, opts: { showPrice: boolean }) {
    const labels = await this.load(items);
    const esc = (s: string) => s.replace(/[\^~\\]/g, ' ').slice(0, 40);
    return labels
      .map((l) => {
        const barcode = l.symbology === 'EAN13' && /^\d{13}$/.test(l.code) ? `^BEN,60,Y,N^FD${l.code.slice(0, 12)}^FS` : `^BCN,60,Y,N,N^FD${esc(l.code)}^FS`;
        return [
          '^XA',
          '^PW400^LL240^CI28',
          `^FO16,12^A0N,22,22^FD${esc(l.brand)}^FS`,
          `^FO16,38^A0N,20,20^FD${esc(l.name)}^FS`,
          `^FO16,62^A0N,20,20^FD${esc(`${l.color} / ${l.size}${opts.showPrice ? '  ' + l.price : ''}`)}^FS`,
          `^FO16,92^BY2${barcode}`,
          `^FO16,212^A0N,16,16^FD${esc(l.sku)}^FS`,
          '^XZ',
        ].join('\n');
      })
      .join('\n');
  }
}
