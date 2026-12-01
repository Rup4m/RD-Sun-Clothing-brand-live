import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { PrismaService } from '../../prisma/prisma.service';
import { NotFound } from '../../common/utils/errors';
import { env } from '../../config/env';
import { SettingsService } from '../settings/settings.service';
import { barcodePng, qrPng } from '../barcodes/barcode.util';

const MM = 72 / 25.4;
const tk = (v: unknown) => `Tk ${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function collect(doc: PDFKit.PDFDocument) {
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  return new Promise<Buffer>((res) => doc.on('end', () => res(Buffer.concat(chunks))));
}

/** Invoices, packing slips and 4×6 shipping labels. Rendered server-side as PDF. */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
  ) {}

  private load(ids: string[]) {
    return this.prisma.order.findMany({
      where: { id: { in: ids } },
      include: {
        items: { include: { variant: { select: { locations: { where: { isPrimary: true }, include: { bin: { select: { label: true } } } }, barcodes: { where: { isPrimary: true }, select: { code: true } } } } } },
        shipments: { where: { status: { notIn: ['CANCELLED', 'BOOKING_FAILED'] } }, include: { provider: true }, take: 1 },
        packing: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async invoice(ids: string[]) {
    const orders = await this.load(ids);
    if (!orders.length) throw NotFound('Order');
    const brand = await this.settings.get('brand');
    const doc = new PDFDocument({ size: 'A4', margin: 40, autoFirstPage: false });
    const out = collect(doc);
    for (const o of orders) {
      doc.addPage();
      doc.font('Helvetica-Bold').fontSize(20).text(brand.name.toUpperCase(), { characterSpacing: 3 });
      doc.font('Helvetica').fontSize(8).fillColor('#666').text([brand.address, brand.supportPhone, brand.supportEmail].filter(Boolean).join('  ·  '));
      doc.fillColor('#000').moveDown(1.2);
      doc.font('Helvetica-Bold').fontSize(13).text('INVOICE', 40, doc.y);
      const top = doc.y + 6;
      doc.font('Helvetica').fontSize(9);
      doc.text(`Invoice / Order: ${o.orderNumber}`, 40, top);
      doc.text(`Date: ${o.createdAt.toLocaleDateString('en-GB')}`);
      doc.text(`Payment: ${o.paymentMethod} · ${o.paymentStatus.replace('_', ' ')}`);
      doc.font('Helvetica-Bold').text('Bill / Ship to', 330, top);
      doc.font('Helvetica').text(o.shippingName, 330).text(o.shippingPhone).text(`${o.shippingAddress}, ${o.shippingArea}, ${o.shippingDistrict}`, { width: 220 });
      doc.moveDown(1.5);

      const y0 = Math.max(doc.y, top + 70);
      const cols = [40, 280, 330, 400, 470];
      doc.font('Helvetica-Bold').fontSize(8.5);
      ['Item', 'Qty', 'Unit', 'Discount', 'Total'].forEach((h, i) => doc.text(h, cols[i], y0, { width: i === 0 ? 230 : 70, align: i === 0 ? 'left' : 'right' }));
      doc.moveTo(40, y0 + 13).lineTo(555, y0 + 13).strokeColor('#ddd').stroke();
      let y = y0 + 18;
      doc.font('Helvetica').fontSize(8.5);
      for (const it of o.items) {
        doc.text(`${it.productName}\n${it.variantLabel} · ${it.sku}`, cols[0], y, { width: 230 });
        doc.text(String(it.quantity), cols[1], y, { width: 70, align: 'right' });
        doc.text(tk(Number(it.unitPrice) + Number(it.discount) / it.quantity), cols[2], y, { width: 70, align: 'right' });
        doc.text(Number(it.discount) ? `-${tk(it.discount)}` : '—', cols[3], y, { width: 70, align: 'right' });
        doc.text(tk(it.lineTotal), cols[4], y, { width: 85, align: 'right' });
        y += 26;
      }
      doc.moveTo(40, y).lineTo(555, y).strokeColor('#ddd').stroke();
      y += 8;
      const row = (label: string, value: string, bold = false) => {
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 10 : 8.5);
        doc.text(label, 360, y, { width: 110, align: 'right' });
        doc.text(value, 470, y, { width: 85, align: 'right' });
        y += bold ? 16 : 13;
      };
      row('Subtotal', tk(Number(o.subtotal) - Number(o.discountTotal)));
      if (Number(o.couponDiscount)) row(`Coupon ${o.couponCode ?? ''}`, `-${tk(o.couponDiscount)}`);
      row('Delivery', tk(o.shippingCharge));
      if (Number(o.taxTotal)) row('incl. VAT', tk(o.taxTotal));
      row('Total', tk(o.grandTotal), true);
      row('Paid', tk(o.paidAmount));
      const due = Number(o.grandTotal) - Number(o.paidAmount);
      if (due > 0) row(o.paymentMethod === 'COD' ? 'Collect on delivery' : 'Due', tk(due), true);
      doc.font('Helvetica').fontSize(7.5).fillColor('#777').text(`Thank you for shopping with ${brand.name}. Returns accepted within the return window for eligible items. Track your order at ${env().APP_URL}/track`, 40, 770, { width: 515, align: 'center' });
      doc.fillColor('#000');
    }
    doc.end();
    return out;
  }

  async packingSlip(ids: string[]) {
    const orders = await this.load(ids);
    if (!orders.length) throw NotFound('Order');
    const brand = await this.settings.get('brand');
    const doc = new PDFDocument({ size: 'A5', margin: 28, autoFirstPage: false });
    const out = collect(doc);
    for (const o of orders) {
      doc.addPage();
      doc.font('Helvetica-Bold').fontSize(14).text(brand.name.toUpperCase(), { characterSpacing: 2 });
      doc.font('Helvetica').fontSize(8).text('PACKING SLIP');
      doc.image(await barcodePng(o.orderNumber, 'CODE128', { scale: 2, height: 8, text: true }), 250, 28, { width: 140 });
      doc.moveDown(1);
      doc.fontSize(9).text(`Order ${o.orderNumber} · ${o.createdAt.toLocaleDateString('en-GB')}`);
      doc.text(`${o.shippingName} · ${o.shippingPhone}`);
      doc.text(`${o.shippingAddress}, ${o.shippingArea}, ${o.shippingDistrict}`);
      if (o.deliveryInstructions) doc.font('Helvetica-Oblique').text(`Note: ${o.deliveryInstructions}`).font('Helvetica');
      doc.moveDown(0.8);
      let y = doc.y;
      doc.font('Helvetica-Bold').fontSize(8);
      doc.text('Item', 45, y).text('SKU', 210, y).text('Bin', 300, y).text('Qty', 360, y, { width: 30, align: 'right' });
      y += 14;
      doc.font('Helvetica').fontSize(8);
      for (const it of o.items) {
        doc.rect(28, y, 8, 8).stroke();
        doc.text(`${it.productName} — ${it.variantLabel}`, 45, y, { width: 160 });
        doc.text(it.sku, 210, y, { width: 88 });
        doc.text(it.variant.locations[0]?.bin.label ?? '—', 300, y, { width: 58 });
        doc.text(String(it.quantity), 360, y, { width: 30, align: 'right' });
        y += 22;
      }
      doc.moveDown(2);
      doc.text(`Total units: ${o.items.reduce((a, i) => a + i.quantity, 0)}`, 28, y + 6);
      if (o.customerNote) doc.text(`Customer note: ${o.customerNote}`, 28, y + 20, { width: 360 });
      doc.text('Packed by: ____________________    Checked by: ____________________', 28, 540);
    }
    doc.end();
    return out;
  }

  /** 4×6 inch thermal shipping label. */
  async shippingLabel(ids: string[]) {
    const orders = await this.load(ids);
    if (!orders.length) throw NotFound('Order');
    const brand = await this.settings.get('brand');
    const W = 4 * 72;
    const H = 6 * 72;
    const doc = new PDFDocument({ size: [W, H], margin: 0, autoFirstPage: false });
    const out = collect(doc);
    for (const o of orders) {
      doc.addPage({ size: [W, H], margin: 0 });
      const s = o.shipments[0];
      const due = Math.max(0, Number(o.grandTotal) - Number(o.paidAmount));
      doc.rect(8, 8, W - 16, H - 16).lineWidth(1).stroke();
      doc.font('Helvetica-Bold').fontSize(16).text(brand.name.toUpperCase(), 16, 16, { characterSpacing: 2 });
      doc.font('Helvetica').fontSize(8).text(brand.supportPhone || '', 16, 36);
      doc.font('Helvetica-Bold').fontSize(11).text(s?.provider.name ?? 'Courier: —', W - 150, 18, { width: 134, align: 'right' });
      doc.moveTo(8, 52).lineTo(W - 8, 52).stroke();
      doc.font('Helvetica').fontSize(8).text('DELIVER TO', 16, 60);
      doc.font('Helvetica-Bold').fontSize(13).text(o.shippingName, 16, 72, { width: W - 32 });
      doc.font('Helvetica-Bold').fontSize(12).text(o.shippingPhone + (o.shippingAltPhone ? ` / ${o.shippingAltPhone}` : ''), 16, doc.y + 2);
      doc.font('Helvetica').fontSize(10).text(`${o.shippingAddress}\n${o.shippingArea}, ${o.shippingDistrict}`, 16, doc.y + 4, { width: W - 32 });
      if (o.deliveryInstructions) doc.fontSize(8).font('Helvetica-Oblique').text(o.deliveryInstructions, { width: W - 32 }).font('Helvetica');
      const boxY = 200;
      doc.moveTo(8, boxY).lineTo(W - 8, boxY).stroke();
      doc.font('Helvetica').fontSize(8).text(due > 0 ? 'COLLECT CASH' : 'PREPAID', 16, boxY + 8);
      doc.font('Helvetica-Bold').fontSize(22).text(due > 0 ? tk(due) : 'Tk 0', 16, boxY + 20);
      doc.font('Helvetica').fontSize(8).text(`Order ${o.orderNumber}`, W - 150, boxY + 8, { width: 134, align: 'right' });
      doc.text(`${o.items.reduce((a, i) => a + i.quantity, 0)} item(s)${o.packing?.weightGrams ? ` · ${(o.packing.weightGrams / 1000).toFixed(2)} kg` : ''}`, W - 150, boxY + 20, { width: 134, align: 'right' });
      doc.moveTo(8, boxY + 52).lineTo(W - 8, boxY + 52).stroke();
      const tracking = s?.trackingCode ?? s?.consignmentId ?? o.orderNumber;
      doc.font('Helvetica').fontSize(8).text(s?.trackingCode ? 'TRACKING' : 'ORDER', 16, boxY + 60);
      doc.image(await barcodePng(tracking, 'CODE128', { scale: 3, height: 14, text: true }), 24, boxY + 74, { width: W - 48, height: 80 });
      doc.image(await qrPng(`${env().APP_URL}/track?order=${o.orderNumber}`, 160), W - 86, H - 92, { width: 70 });
      doc.font('Helvetica').fontSize(7).text(`Return to: ${brand.name}${brand.address ? `, ${brand.address}` : ''}`, 16, H - 80, { width: W - 120 });
      doc.text(`Booked: ${s?.bookedAt ? s.bookedAt.toLocaleDateString('en-GB') : '—'}${s?.consignmentId ? ` · CN ${s.consignmentId}` : ''}`, 16, H - 50, { width: W - 120 });
    }
    doc.end();
    return out;
  }
}
