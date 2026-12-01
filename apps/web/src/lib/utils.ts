import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const bdt = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const bdt2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Format a BDT amount. Accepts Decimal strings from the API. */
export function money(v: number | string | null | undefined, opts: { decimals?: boolean; sign?: boolean } = {}) {
  const n = Number(v ?? 0);
  // Whole taka stay clean (৳1,290); fractional amounts always show poisha (৳2,116.50).
  const s = (opts.decimals || !Number.isInteger(Math.round(n * 100) / 100) ? bdt2 : bdt).format(Math.abs(n));
  return `${n < 0 ? '−' : opts.sign && n > 0 ? '+' : ''}৳${s}`;
}

export function compact(n: number) {
  if (Math.abs(n) >= 1e7) return `${(n / 1e7).toFixed(1)}Cr`;
  if (Math.abs(n) >= 1e5) return `${(n / 1e5).toFixed(1)}L`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

export function num(n: number | string | null | undefined) {
  return new Intl.NumberFormat('en-IN').format(Number(n ?? 0));
}

export function date(d: string | Date | null | undefined, withTime = false) {
  if (!d) return '—';
  const x = new Date(d);
  return x.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
}

export function ago(d: string | Date) {
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return date(d);
}

const ACRONYMS: Record<string, string> = { COD: 'COD', SKU: 'SKU', VAT: 'VAT', RTO: 'RTO', BKASH: 'bKash' };
export const titleCase = (s: string) =>
  ACRONYMS[s] ??
  s
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bCod\b/g, 'COD');

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function toISODate(d: Date) {
  const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return z.toISOString().slice(0, 10);
}

export function qs(params: Record<string, unknown>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    u.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = u.toString();
  return s ? `?${s}` : '';
}

export function uid() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}
