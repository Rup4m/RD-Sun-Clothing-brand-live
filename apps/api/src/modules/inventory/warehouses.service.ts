import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { PrismaService } from '../../prisma/prisma.service';
import { BadRequest, Conflict, NotFound } from '../../common/utils/errors';

export const WarehouseInput = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,12}$/, '2–12 letters/numbers'),
  name: z.string().trim().min(2).max(80),
  address: z.string().max(300).optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  priority: z.coerce.number().int().min(0).max(1000).default(100),
  isDefault: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

export const LocationInput = z.object({
  level: z.enum(['zone', 'rack', 'shelf', 'bin']),
  parentId: z.string(),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/),
  name: z.string().max(60).optional().nullable(),
});

/** Generates a full grid quickly: e.g. zone A, racks 1-4, shelves 1-5, bins 1-6. */
export const GridInput = z.object({
  zoneCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,8}$/),
  racks: z.coerce.number().int().min(1).max(50),
  shelves: z.coerce.number().int().min(1).max(20),
  bins: z.coerce.number().int().min(1).max(30),
});

@Injectable()
export class WarehousesService {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const whs = await this.prisma.warehouse.findMany({ orderBy: [{ priority: 'asc' }, { code: 'asc' }], include: { _count: { select: { bins: true, zones: true } } } });
    const stock = await this.prisma.inventory.groupBy({ by: ['warehouseId'], _sum: { onHand: true, reserved: true, damaged: true } });
    return whs.map((w) => {
      const s = stock.find((x) => x.warehouseId === w.id)?._sum;
      return { ...w, onHand: s?.onHand ?? 0, reserved: s?.reserved ?? 0, damaged: s?.damaged ?? 0 };
    });
  }

  async get(id: string) {
    const w = await this.prisma.warehouse.findUnique({
      where: { id },
      include: {
        zones: {
          orderBy: { code: 'asc' },
          include: { racks: { orderBy: { code: 'asc' }, include: { shelves: { orderBy: { code: 'asc' }, include: { bins: { orderBy: { code: 'asc' }, include: { _count: { select: { locations: true } } } } } } } } },
        },
      },
    });
    if (!w) throw NotFound('Warehouse');
    return w;
  }

  async create(input: z.infer<typeof WarehouseInput>) {
    return this.prisma.tx(async (tx) => {
      if (input.isDefault) await tx.warehouse.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      const any = await tx.warehouse.count();
      return tx.warehouse.create({ data: { ...input, isDefault: input.isDefault || any === 0 } });
    });
  }

  async update(id: string, input: z.infer<typeof WarehouseInput>) {
    return this.prisma.tx(async (tx) => {
      const cur = await tx.warehouse.findUniqueOrThrow({ where: { id } });
      if (cur.isDefault && !input.isDefault) throw BadRequest('Set another warehouse as default instead');
      if (!input.isActive) {
        const units = await tx.inventory.aggregate({ where: { warehouseId: id }, _sum: { onHand: true, reserved: true } });
        if ((units._sum.onHand ?? 0) > 0) throw Conflict('Warehouse still holds stock; transfer it out before deactivating', 'HAS_STOCK');
      }
      if (input.isDefault && !cur.isDefault) await tx.warehouse.updateMany({ where: { isDefault: true }, data: { isDefault: false } });
      return tx.warehouse.update({ where: { id }, data: input });
    });
  }

  async addLocation(warehouseId: string, input: z.infer<typeof LocationInput>) {
    const w = await this.prisma.warehouse.findUniqueOrThrow({ where: { id: warehouseId } });
    switch (input.level) {
      case 'zone':
        return this.prisma.warehouseZone.create({ data: { warehouseId, code: input.code, name: input.name } });
      case 'rack':
        return this.prisma.warehouseRack.create({ data: { zoneId: input.parentId, code: input.code } });
      case 'shelf':
        return this.prisma.warehouseShelf.create({ data: { rackId: input.parentId, code: input.code } });
      case 'bin': {
        const shelf = await this.prisma.warehouseShelf.findUniqueOrThrow({ where: { id: input.parentId }, include: { rack: { include: { zone: true } } } });
        if (shelf.rack.zone.warehouseId !== warehouseId) throw BadRequest('Shelf belongs to another warehouse');
        return this.prisma.warehouseBin.create({ data: { shelfId: shelf.id, warehouseId, code: input.code, label: `${w.code}-${shelf.rack.zone.code}-${shelf.rack.code}-${shelf.code}-${input.code}` } });
      }
    }
  }

  async generateGrid(warehouseId: string, g: z.infer<typeof GridInput>) {
    const w = await this.prisma.warehouse.findUniqueOrThrow({ where: { id: warehouseId } });
    let created = 0;
    await this.prisma.tx(async (tx) => {
      const zone = await tx.warehouseZone.upsert({ where: { warehouseId_code: { warehouseId, code: g.zoneCode } }, create: { warehouseId, code: g.zoneCode }, update: {} });
      for (let r = 1; r <= g.racks; r++) {
        const rc = `R${String(r).padStart(2, '0')}`;
        const rack = await tx.warehouseRack.upsert({ where: { zoneId_code: { zoneId: zone.id, code: rc } }, create: { zoneId: zone.id, code: rc }, update: {} });
        for (let s = 1; s <= g.shelves; s++) {
          const sc = `S${String(s).padStart(2, '0')}`;
          const shelf = await tx.warehouseShelf.upsert({ where: { rackId_code: { rackId: rack.id, code: sc } }, create: { rackId: rack.id, code: sc }, update: {} });
          for (let b = 1; b <= g.bins; b++) {
            const bc = `B${String(b).padStart(2, '0')}`;
            const label = `${w.code}-${zone.code}-${rc}-${sc}-${bc}`;
            const exists = await tx.warehouseBin.findUnique({ where: { label } });
            if (!exists) {
              await tx.warehouseBin.create({ data: { shelfId: shelf.id, warehouseId, code: bc, label } });
              created++;
            }
          }
        }
      }
    }, { timeout: 120_000 });
    return { created };
  }

  async removeLocation(level: 'zone' | 'rack' | 'shelf' | 'bin', id: string) {
    const binWhere = level === 'bin' ? { id } : level === 'shelf' ? { shelfId: id } : level === 'rack' ? { shelf: { rackId: id } } : { shelf: { rack: { zoneId: id } } };
    const used = await this.prisma.stockLocation.count({ where: { bin: binWhere } });
    if (used) throw Conflict(`${used} variant location(s) still point here. Reassign them first.`, 'IN_USE');
    if (level === 'zone') await this.prisma.warehouseZone.delete({ where: { id } });
    if (level === 'rack') await this.prisma.warehouseRack.delete({ where: { id } });
    if (level === 'shelf') await this.prisma.warehouseShelf.delete({ where: { id } });
    if (level === 'bin') await this.prisma.warehouseBin.delete({ where: { id } });
    return { ok: true };
  }

  bins(warehouseId: string, q?: string) {
    return this.prisma.warehouseBin.findMany({ where: { warehouseId, isActive: true, ...(q ? { label: { contains: q.toUpperCase() } } : {}) }, orderBy: { label: 'asc' }, take: 50 });
  }

  /** Contents of a bin (variants mapped to it with warehouse stock). */
  async binContents(label: string) {
    const bin = await this.prisma.warehouseBin.findUnique({ where: { label: label.toUpperCase() }, include: { locations: { include: { variant: { include: { product: { select: { name: true } }, inventory: true } } } } } });
    if (!bin) throw NotFound('Bin');
    return {
      ...bin,
      locations: bin.locations.map((l) => {
        const inv = l.variant.inventory.find((i) => i.warehouseId === bin.warehouseId);
        return { id: l.id, isPrimary: l.isPrimary, variantId: l.variantId, sku: l.variant.sku, name: l.variant.product.name, size: l.variant.size, color: l.variant.color, onHand: inv?.onHand ?? 0, available: (inv?.onHand ?? 0) - (inv?.reserved ?? 0) };
      }),
    };
  }
}
