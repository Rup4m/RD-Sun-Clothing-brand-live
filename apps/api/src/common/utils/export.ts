import ExcelJS from 'exceljs';
import type { Response } from 'express';

export interface ExportColumn<T> {
  key: string;
  header: string;
  width?: number;
  value?: (row: T) => string | number | null | undefined;
  numeric?: boolean;
}

export type ExportFormat = 'csv' | 'xlsx' | 'pdf';

function cell<T>(row: T, c: ExportColumn<T>) {
  const v = c.value ? c.value(row) : (row as Record<string, unknown>)[c.key];
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object' && 'toFixed' in (v as object)) return Number((v as { toFixed: (n: number) => string }).toFixed(2));
  return v as string | number;
}

export function toCsv<T>(rows: T[], cols: ExportColumn<T>[]) {
  const esc = (v: unknown) => {
    let s = String(v ?? '');
    // Prevent CSV/formula injection in spreadsheet apps
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [cols.map((c) => esc(c.header)).join(',')];
  for (const r of rows) lines.push(cols.map((c) => esc(cell(r, c))).join(','));
  return '﻿' + lines.join('\r\n');
}

export async function toXlsx<T>(rows: T[], cols: ExportColumn<T>[], sheet = 'Report') {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'RD-Sun';
  const ws = wb.addWorksheet(sheet);
  ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width ?? Math.max(12, c.header.length + 2) }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    const obj: Record<string, unknown> = {};
    for (const c of cols) obj[c.key] = cell(r, c);
    ws.addRow(obj);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function toPdf<T>(rows: T[], cols: ExportColumn<T>[], title: string, subtitle?: string): Promise<Buffer> {
  // Lazy-loaded: pdfkit pulls in ESM-only deps that unit-test runners can't load.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const PDFDocument = require('pdfkit') as typeof import('pdfkit');
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: cols.length > 6 ? 'landscape' : 'portrait', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.font('Helvetica-Bold').fontSize(14).text(title);
    if (subtitle) doc.font('Helvetica').fontSize(9).fillColor('#666').text(subtitle).fillColor('#000');
    doc.moveDown(0.8);

    const usable = doc.page.width - 72;
    const totalW = cols.reduce((a, c) => a + (c.width ?? 12), 0);
    const widths = cols.map((c) => ((c.width ?? 12) / totalW) * usable);
    const drawRow = (vals: string[], bold = false) => {
      const y = doc.y;
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      let x = 36;
      let h = 0;
      vals.forEach((v, i) => {
        const opts = { width: widths[i] - 4, align: cols[i].numeric ? ('right' as const) : ('left' as const) };
        doc.text(v, x + 2, y, opts);
        h = Math.max(h, doc.heightOfString(v, opts));
        x += widths[i];
      });
      doc.y = y + h + 4;
      doc.moveTo(36, doc.y - 2).lineTo(36 + usable, doc.y - 2).strokeColor('#e5e5e5').lineWidth(0.5).stroke();
      if (doc.y > doc.page.height - 60) doc.addPage();
    };
    drawRow(cols.map((c) => c.header), true);
    for (const r of rows) drawRow(cols.map((c) => String(cell(r, c))));
    doc.end();
  });
}

export async function sendExport<T>(res: Response, format: ExportFormat, name: string, rows: T[], cols: ExportColumn<T>[], title?: string) {
  const stamp = new Date().toISOString().slice(0, 10);
  const file = `${name}-${stamp}`;
  if (format === 'csv') {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file}.csv"`);
    res.send(toCsv(rows, cols));
  } else if (format === 'xlsx') {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${file}.xlsx"`);
    res.send(await toXlsx(rows, cols));
  } else {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${file}.pdf"`);
    res.send(await toPdf(rows, cols, title ?? name, `Generated ${new Date().toLocaleString('en-GB')}`));
  }
}
