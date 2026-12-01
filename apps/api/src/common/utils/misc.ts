import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Tx } from '../../prisma/prisma.service';

/** Normalise Bangladeshi mobile numbers to 01XXXXXXXXX. Returns null if invalid. */
export function normalizeBdPhone(input: string): string | null {
  const digits = input.replace(/[^\d]/g, '');
  let local = digits;
  if (local.startsWith('880')) local = local.slice(2);
  else if (local.startsWith('88')) local = local.slice(2);
  if (!local.startsWith('0')) local = '0' + local;
  return /^01[3-9]\d{8}$/.test(local) ? local : null;
}

export const BdPhone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeBdPhone(v);
    if (!n) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a valid Bangladeshi mobile number (01XXXXXXXXX)' });
      return z.NEVER;
    }
    return n;
  });

export const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const otp = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export function safeEqual(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function maskPhone(p?: string | null) {
  if (!p) return p;
  return p.length > 6 ? `${p.slice(0, 3)}*****${p.slice(-3)}` : '***';
}

/**
 * Gapless, concurrency-safe counter (row lock held until the surrounding transaction commits).
 */
export async function nextSequence(tx: Tx, key: string): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "counters" ("key", "value") VALUES (${key}, 1)
    ON CONFLICT ("key") DO UPDATE SET "value" = "counters"."value" + 1
    RETURNING "value"`;
  return Number(rows[0].value);
}

export async function nextNumber(tx: Tx, prefix: string, opts: { yearly?: boolean; pad?: number } = {}) {
  const year = new Date().getFullYear();
  const key = opts.yearly === false ? prefix : `${prefix}:${year}`;
  const n = await nextSequence(tx, key);
  const padded = String(n).padStart(opts.pad ?? 6, '0');
  return opts.yearly === false ? `${prefix}-${padded}` : `${prefix}-${year}-${padded}`;
}

export function chunk<T>(arr: T[], size: number) {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export const cuidLike = z.string().min(1).max(64);
