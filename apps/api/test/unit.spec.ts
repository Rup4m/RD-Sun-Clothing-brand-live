import { Prisma } from '@prisma/client';
import { applyDiscount, taxFor, D } from '../src/common/utils/money';
import { normalizeBdPhone } from '../src/common/utils/misc';
import { buildSku, ean13CheckDigit, internalEan13, isValidEan13 } from '../src/modules/barcodes/barcode.util';
import { TRANSITIONS, canTransition } from '../src/modules/orders/order-workflow';
import { toCsv } from '../src/common/utils/export';

describe('money', () => {
  it('applies percent and fixed discounts with half-up rounding, never negative', () => {
    expect(applyDiscount(D(999), 'PERCENT', 15).toFixed(2)).toBe('849.15');
    expect(applyDiscount(D(100), 'FIXED', 150).toFixed(2)).toBe('0.00');
    expect(applyDiscount(D(2490), 'PERCENT', 15).toFixed(2)).toBe('2116.50');
    expect(applyDiscount(D('0.005'), 'NONE', 0).toFixed(2)).toBe('0.01');
  });

  it('computes inclusive and exclusive VAT', () => {
    expect(taxFor(D(1150), 15, true).toFixed(2)).toBe('150.00');
    expect(taxFor(D(1000), 15, false).toFixed(2)).toBe('150.00');
    expect(taxFor(D(1000), 0, true).toFixed(2)).toBe('0.00');
  });

  it('uses decimals, not floats', () => {
    expect(D('0.1').plus('0.2').equals(new Prisma.Decimal('0.3'))).toBe(true);
  });
});

describe('phone normalisation', () => {
  it.each([
    ['01711000001', '01711000001'],
    ['+8801711000001', '01711000001'],
    ['8801711000001', '01711000001'],
    ['1711000001', '01711000001'],
    ['017-1100-0001', '01711000001'],
  ])('%s → %s', (a, b) => expect(normalizeBdPhone(a)).toBe(b));
  it('rejects invalid numbers', () => {
    expect(normalizeBdPhone('01211000001')).toBeNull();
    expect(normalizeBdPhone('12345')).toBeNull();
  });
});

describe('barcodes', () => {
  it('computes EAN-13 check digits', () => {
    expect(ean13CheckDigit('400638133393')).toBe('1'); // 4006381333931 is a well-known valid EAN
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
  });
  it('generates valid internal codes in the 20-prefix range', () => {
    for (const n of [1, 42, 999999, 1234567890]) {
      const c = internalEan13(n);
      expect(c).toHaveLength(13);
      expect(c.startsWith('20')).toBe(true);
      expect(isValidEan13(c)).toBe(true);
    }
  });
  it('builds readable SKUs', () => {
    expect(buildSku(12, 'Black', 'XL')).toBe('RDS-00012-BLK-XL');
    expect(buildSku(7, 'Dusty Rose', '32')).toBe('RDS-00007-DUS-32');
  });
});

describe('order state machine', () => {
  it('follows the documented happy path', () => {
    const path = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP', 'SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;
    for (let i = 0; i < path.length - 1; i++) expect(canTransition(path[i], path[i + 1])).toBe(true);
  });
  it('blocks illegal jumps', () => {
    expect(canTransition('PENDING', 'DELIVERED')).toBe(false);
    expect(canTransition('DELIVERED', 'CANCELLED')).toBe(false);
    expect(canTransition('SHIPPED', 'CANCELLED')).toBe(false);
    expect(canTransition('CANCELLED', 'PENDING')).toBe(false);
  });
  it('has terminal states', () => {
    expect(TRANSITIONS.CANCELLED).toHaveLength(0);
    expect(TRANSITIONS.REFUNDED).toHaveLength(0);
  });
});

describe('csv export', () => {
  it('escapes quotes/commas and neutralises spreadsheet formulas', () => {
    const csv = toCsv([{ a: 'x,"y"', b: '=HYPERLINK("evil")', c: -5 }], [{ key: 'a', header: 'A' }, { key: 'b', header: 'B' }, { key: 'c', header: 'C' }]);
    expect(csv).toContain('"x,""y"""');
    expect(csv).toContain(`"'=HYPERLINK(""evil"")"`);
    expect(csv).toContain(',-5');
  });
});
