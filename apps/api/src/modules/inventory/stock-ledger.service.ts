import { Injectable } from '@nestjs/common';
import { MovementType, Prisma } from '@prisma/client';
import { Tx } from '../../prisma/prisma.service';
import { DomainError, InsufficientStockError } from '../../common/utils/errors';

export interface StockDelta {
  variantId: string;
  warehouseId: string;
  type: MovementType;
  onHand?: number;
  reserved?: number;
  damaged?: number;
  reason: string;
  referenceType?: string;
  referenceId?: string;
  actorId?: string | null;
  unitCost?: Prisma.Decimal.Value | null;
}

interface InvRow {
  onHand: number;
  reserved: number;
  damaged: number;
}

/**
 * The ONLY code path allowed to change inventory quantities.
 *
 * Every change is a single conditional UPDATE … WHERE <result stays valid> RETURNING,
 * executed inside the caller's transaction, followed by an INSERT into the append-only
 * stock_movements ledger. If the guard fails, zero rows update and we throw — there is no
 * read-modify-write window, so concurrent orders can never oversell or drive stock negative.
 * CHECK constraints on the table are a second line of defence.
 */
@Injectable()
export class StockLedgerService {
  async ensureRow(tx: Tx, variantId: string, warehouseId: string) {
    await tx.$executeRaw`
      INSERT INTO "inventory" ("id", "variantId", "warehouseId", "onHand", "reserved", "damaged", "updatedAt")
      VALUES (${'inv_' + variantId + '_' + warehouseId}, ${variantId}, ${warehouseId}, 0, 0, 0, now())
      ON CONFLICT ("variantId", "warehouseId") DO NOTHING`;
  }

  async apply(tx: Tx, d: StockDelta): Promise<InvRow> {
    const a = d.onHand ?? 0;
    const r = d.reserved ?? 0;
    const g = d.damaged ?? 0;
    if (a === 0 && r === 0 && g === 0) throw new DomainError('Empty stock movement', 'EMPTY_MOVEMENT');
    if (![a, r, g].every(Number.isInteger)) throw new DomainError('Quantities must be whole numbers', 'INVALID_QTY');

    await this.ensureRow(tx, d.variantId, d.warehouseId);
    const rows = await tx.$queryRaw<InvRow[]>`
      UPDATE "inventory"
         SET "onHand" = "onHand" + ${a},
             "reserved" = "reserved" + ${r},
             "damaged" = "damaged" + ${g},
             "updatedAt" = now()
       WHERE "variantId" = ${d.variantId}
         AND "warehouseId" = ${d.warehouseId}
         AND "onHand" + ${a} >= 0
         AND "reserved" + ${r} >= 0
         AND "damaged" + ${g} >= 0
         AND "reserved" + ${r} <= "onHand" + ${a}
      RETURNING "onHand", "reserved", "damaged"`;

    if (rows.length === 0) {
      const cur = await tx.inventory.findUnique({ where: { variantId_warehouseId: { variantId: d.variantId, warehouseId: d.warehouseId } }, include: { variant: { select: { sku: true } } } });
      const requested = Math.abs(a || r || g);
      throw new InsufficientStockError({
        variantId: d.variantId,
        sku: cur?.variant.sku,
        requested,
        available: cur ? cur.onHand - cur.reserved : 0,
      });
    }
    const after = rows[0];
    await tx.stockMovement.create({
      data: {
        variantId: d.variantId,
        warehouseId: d.warehouseId,
        type: d.type,
        onHandDelta: a,
        reservedDelta: r,
        damagedDelta: g,
        onHandAfter: after.onHand,
        reservedAfter: after.reserved,
        damagedAfter: after.damaged,
        unitCost: d.unitCost ?? undefined,
        reason: d.reason.slice(0, 300),
        referenceType: d.referenceType,
        referenceId: d.referenceId,
        actorId: d.actorId ?? undefined,
      },
    });
    return after;
  }

  // ───── semantic helpers ─────

  stockIn(tx: Tx, p: Omit<StockDelta, 'type' | 'onHand'> & { quantity: number; type?: MovementType }) {
    this.positive(p.quantity);
    return this.apply(tx, { ...p, type: p.type ?? 'STOCK_IN', onHand: p.quantity });
  }

  stockOut(tx: Tx, p: Omit<StockDelta, 'type' | 'onHand'> & { quantity: number; type?: MovementType }) {
    this.positive(p.quantity);
    return this.apply(tx, { ...p, type: p.type ?? 'STOCK_OUT', onHand: -p.quantity });
  }

  reserve(tx: Tx, p: Omit<StockDelta, 'type' | 'reserved'> & { quantity: number }) {
    this.positive(p.quantity);
    return this.apply(tx, { ...p, type: 'RESERVE', reserved: p.quantity });
  }

  release(tx: Tx, p: Omit<StockDelta, 'type' | 'reserved'> & { quantity: number }) {
    this.positive(p.quantity);
    return this.apply(tx, { ...p, type: 'RELEASE', reserved: -p.quantity });
  }

  /** Physical shipment of reserved units: on-hand and reserved both drop. */
  consume(tx: Tx, p: Omit<StockDelta, 'type' | 'reserved' | 'onHand'> & { quantity: number }) {
    this.positive(p.quantity);
    return this.apply(tx, { ...p, type: 'SALE', onHand: -p.quantity, reserved: -p.quantity });
  }

  /** Move sellable units into the damaged bucket. */
  markDamaged(tx: Tx, p: Omit<StockDelta, 'type' | 'onHand' | 'damaged'> & { quantity: number }) {
    this.positive(p.quantity);
    return this.apply(tx, { ...p, type: 'DAMAGED', onHand: -p.quantity, damaged: p.quantity });
  }

  writeOffDamaged(tx: Tx, p: Omit<StockDelta, 'type' | 'damaged'> & { quantity: number }) {
    this.positive(p.quantity);
    return this.apply(tx, { ...p, type: 'DAMAGED_WRITE_OFF', damaged: -p.quantity });
  }

  private positive(q: number) {
    if (!Number.isInteger(q) || q <= 0) throw new DomainError('Quantity must be a positive whole number', 'INVALID_QTY');
  }
}
