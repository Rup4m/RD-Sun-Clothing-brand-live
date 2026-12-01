import { Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser, hasPermission } from '../../common/decorators';
import { BadRequest } from '../../common/utils/errors';
import { slugify } from '../../common/utils/misc';
import { ExportColumn } from '../../common/utils/export';
import { ProductsService } from './products.service';
import { StockLedgerService } from '../inventory/stock-ledger.service';
import { ProductInput } from './catalog.schemas';

/** One row = one variant. Rows sharing `product_name` (or `product_slug`) form one product. */
export const IMPORT_COLUMNS = ['product_name', 'product_slug', 'category', 'description', 'gender', 'fabric', 'status', 'cost_price', 'base_price', 'size', 'color', 'color_hex', 'sku', 'barcode', 'variant_price', 'variant_cost', 'reorder_level', 'initial_stock', 'warehouse_code'] as const;
type Row = Partial<Record<(typeof IMPORT_COLUMNS)[number], string>>;

export interface ExportRow {
  product_name: string;
  product_slug: string;
  category: string;
  description: string;
  gender: string;
  fabric: string;
  status: string;
  cost_price: string;
  base_price: string;
  size: string;
  color: string;
  color_hex: string;
  sku: string;
  barcode: string;
  variant_price: string;
  variant_cost: string;
  reorder_level: number;
  on_hand: number;
  reserved: number;
  available: number;
}

export const EXPORT_COLUMNS: ExportColumn<ExportRow>[] = [
  ...IMPORT_COLUMNS.filter((c) => !['initial_stock', 'warehouse_code'].includes(c)).map((c) => ({ key: c, header: c })),
  { key: 'on_hand', header: 'on_hand', numeric: true },
  { key: 'reserved', header: 'reserved', numeric: true },
  { key: 'available', header: 'available', numeric: true },
];

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

@Injectable()
export class ImportExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly ledger: StockLedgerService,
  ) {}

  async parse(buf: Buffer, filename: string): Promise<Row[]> {
    let matrix: string[][];
    if (/\.xlsx$/i.test(filename)) {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
      const ws = wb.worksheets[0];
      matrix = [];
      ws.eachRow((r) => {
        const vals = (r.values as unknown[]).slice(1).map((v) => (v == null ? '' : typeof v === 'object' && 'text' in (v as object) ? String((v as { text: string }).text) : String(v)));
        matrix.push(vals);
      });
    } else matrix = parseCsv(buf.toString('utf8'));
    if (matrix.length < 2) throw BadRequest('File has no data rows');
    const header = matrix[0].map((h) => h.trim().toLowerCase());
    for (const req of ['product_name', 'category', 'base_price', 'size', 'color']) if (!header.includes(req)) throw BadRequest(`Missing required column: ${req}`);
    if (matrix.length > 5001) throw BadRequest('Maximum 5000 rows per import');
    return matrix.slice(1).map((cells) => Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()])) as Row);
  }

  /** Imports products. Existing SKUs are updated (price/reorder), new ones are created. Stock goes through the ledger. */
  async import(buf: Buffer, filename: string, user: AuthUser, dryRun: boolean) {
    const rows = await this.parse(buf, filename);
    const errors: Array<{ row: number; message: string }> = [];
    const groups = new Map<string, { rows: Array<{ n: number; r: Row }> }>();
    rows.forEach((r, i) => {
      const key = (r.product_slug || slugify(r.product_name ?? '')).toLowerCase();
      if (!key) return errors.push({ row: i + 2, message: 'product_name is required' });
      if (!groups.has(key)) groups.set(key, { rows: [] });
      groups.get(key)!.rows.push({ n: i + 2, r });
    });

    const categories = await this.prisma.category.findMany();
    const warehouses = await this.prisma.warehouse.findMany({ where: { isActive: true } });
    const defaultWh = warehouses.find((w) => w.isDefault) ?? warehouses[0];
    let created = 0;
    let updated = 0;
    let stocked = 0;

    for (const [slug, g] of groups) {
      const first = g.rows[0].r;
      try {
        const catName = first.category ?? '';
        let cat = categories.find((c) => c.name.toLowerCase() === catName.toLowerCase() || c.slug === slugify(catName));
        if (!cat && !dryRun) {
          cat = await this.prisma.category.create({ data: { name: catName, slug: slugify(catName) } });
          categories.push(cat);
        }
        const existing = await this.prisma.product.findUnique({ where: { slug }, include: { variants: true } });
        const num = (v?: string) => (v ? Number(v.replace(/,/g, '')) : undefined);
        if (num(first.base_price) === undefined || Number.isNaN(num(first.base_price))) throw new Error('base_price must be a number');

        const variants = g.rows.map(({ r }) => {
          const ex = existing?.variants.find((v) => (r.sku && v.sku === r.sku.toUpperCase()) || (v.size === r.size && v.color.toLowerCase() === (r.color ?? '').toLowerCase()));
          return {
            id: ex?.id,
            size: r.size!,
            color: r.color!,
            colorHex: r.color_hex || null,
            sku: r.sku || ex?.sku || null,
            barcode: ex ? undefined : r.barcode || null,
            sellingPrice: num(r.variant_price) ?? num(first.base_price)!,
            costPrice: num(r.variant_cost) ?? num(first.cost_price) ?? 0,
            reorderLevel: num(r.reorder_level),
          };
        });
        const input = ProductInput.parse({
          name: first.product_name,
          slug,
          description: first.description ?? existing?.description ?? '',
          categoryId: cat?.id ?? 'pending',
          gender: (first.gender || existing?.gender || 'UNISEX').toUpperCase(),
          fabric: first.fabric || existing?.fabric || null,
          status: (first.status || existing?.status || 'DRAFT').toUpperCase(),
          costPrice: num(first.cost_price) ?? 0,
          basePrice: num(first.base_price),
          variants,
        });
        if (dryRun) {
          existing ? updated++ : created++;
          continue;
        }
        const product = existing ? await this.products.update(existing.id, { ...input, discountType: existing.discountType, discountValue: Number(existing.discountValue) }, user) : await this.products.create(input, user);
        existing ? updated++ : created++;

        // Initial stock (only for rows that specify it)
        for (const { n, r } of g.rows) {
          const qty = num(r.initial_stock);
          if (!qty) continue;
          if (!hasPermission(user, 'inventory.adjust')) throw new Error('initial_stock requires inventory.adjust permission');
          const wh = r.warehouse_code ? warehouses.find((w) => w.code === r.warehouse_code) : defaultWh;
          if (!wh) { errors.push({ row: n, message: `Unknown warehouse ${r.warehouse_code}` }); continue; }
          const v = product.variants.find((x) => x.size === r.size && x.color.toLowerCase() === (r.color ?? '').toLowerCase());
          if (!v) continue;
          await this.prisma.tx((tx) => this.ledger.stockIn(tx, { variantId: v.id, warehouseId: wh.id, quantity: Math.trunc(qty), reason: 'Bulk import initial stock', referenceType: 'IMPORT', actorId: user.id, unitCost: v.costPrice }));
          stocked++;
        }
      } catch (e) {
        const msg = (e as { issues?: Array<{ path: unknown[]; message: string }> }).issues?.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') ?? (e as Error).message;
        errors.push({ row: g.rows[0].n, message: `${first.product_name}: ${msg}` });
      }
    }
    return { dryRun, products: groups.size, created, updated, stockRows: stocked, errors };
  }

  async exportRows(): Promise<ExportRow[]> {
    const variants = await this.prisma.productVariant.findMany({
      where: { deletedAt: null, product: { deletedAt: null } },
      include: { product: { include: { category: true } }, barcodes: { where: { isPrimary: true } }, inventory: true },
      orderBy: [{ product: { name: 'asc' } }, { color: 'asc' }, { size: 'asc' }],
    });
    return variants.map((v) => {
      const onHand = v.inventory.reduce((a, i) => a + i.onHand, 0);
      const reserved = v.inventory.reduce((a, i) => a + i.reserved, 0);
      return {
        product_name: v.product.name,
        product_slug: v.product.slug,
        category: v.product.category.name,
        description: v.product.description,
        gender: v.product.gender,
        fabric: v.product.fabric ?? '',
        status: v.product.status,
        cost_price: v.product.costPrice.toFixed(2),
        base_price: v.product.basePrice.toFixed(2),
        size: v.size,
        color: v.color,
        color_hex: v.colorHex ?? '',
        sku: v.sku,
        barcode: v.barcodes[0]?.code ?? '',
        variant_price: v.sellingPrice.toFixed(2),
        variant_cost: v.costPrice.toFixed(2),
        reorder_level: v.reorderLevel,
        on_hand: onHand,
        reserved,
        available: onHand - reserved,
      };
    });
  }
}
