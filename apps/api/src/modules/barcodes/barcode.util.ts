import bwipjs from 'bwip-js';
import QRCode from 'qrcode';

/** EAN-13 check digit for a 12-digit body. */
export function ean13CheckDigit(body12: string) {
  if (!/^\d{12}$/.test(body12)) throw new Error('EAN-13 body must be 12 digits');
  const sum = body12.split('').reduce((acc, ch, i) => acc + Number(ch) * (i % 2 === 0 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
}

export function isValidEan13(code: string) {
  return /^\d{13}$/.test(code) && ean13CheckDigit(code.slice(0, 12)) === code[12];
}

/**
 * Internal (in-store) EAN-13 using the GS1 restricted-circulation prefix "20".
 * These never collide with manufacturer barcodes.
 */
export function internalEan13(sequence: number) {
  const body = '20' + String(sequence).padStart(10, '0');
  return body + ean13CheckDigit(body);
}

export async function barcodePng(code: string, symbology: 'CODE128' | 'EAN13', opts: { scale?: number; height?: number; text?: boolean } = {}) {
  return bwipjs.toBuffer({
    bcid: symbology === 'EAN13' && isValidEan13(code) ? 'ean13' : 'code128',
    text: code,
    scale: opts.scale ?? 3,
    height: opts.height ?? 10,
    includetext: opts.text ?? true,
    textxalign: 'center',
    textsize: 8,
  });
}

export async function barcodeSvg(code: string, symbology: 'CODE128' | 'EAN13') {
  return bwipjs.toSVG({ bcid: symbology === 'EAN13' && isValidEan13(code) ? 'ean13' : 'code128', text: code, height: 10, includetext: true, textxalign: 'center' });
}

export function qrPng(data: string, size = 256) {
  return QRCode.toBuffer(data, { errorCorrectionLevel: 'M', margin: 1, width: size });
}

const COLOR_CODES: Record<string, string> = { black: 'BLK', white: 'WHT', navy: 'NVY', grey: 'GRY', gray: 'GRY', beige: 'BEG', olive: 'OLV', maroon: 'MRN', red: 'RED', blue: 'BLU', green: 'GRN', brown: 'BRN', cream: 'CRM', sand: 'SND', khaki: 'KHK', pink: 'PNK', yellow: 'YLW', charcoal: 'CHR' };

export function colorCode(color: string) {
  const k = color.trim().toLowerCase();
  return COLOR_CODES[k] ?? k.replace(/[^a-z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');
}

export function sizeCode(size: string) {
  return size.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || 'OS';
}

export function buildSku(productSeq: number, color: string, size: string, prefix = 'RDS') {
  return `${prefix}-${String(productSeq).padStart(5, '0')}-${colorCode(color)}-${sizeCode(size)}`;
}
