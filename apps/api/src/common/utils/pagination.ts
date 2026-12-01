import { z } from 'zod';

export const PageQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  q: z.string().trim().max(200).optional(),
  sort: z.string().max(50).optional(),
  order: z.enum(['asc', 'desc']).default('desc'),
});
export type PageQuery = z.infer<typeof PageQuery>;

export function pageArgs(q: { page: number; pageSize: number }) {
  return { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
}

export function paged<T>(items: T[], total: number, q: { page: number; pageSize: number }) {
  return { items, total, page: q.page, pageSize: q.pageSize, pageCount: Math.max(1, Math.ceil(total / q.pageSize)) };
}

/** Pick a safe orderBy from an allow-list. */
export function sortBy<T extends string>(sort: string | undefined, allowed: readonly T[], fallback: T, order: 'asc' | 'desc') {
  const key = (allowed as readonly string[]).includes(sort ?? '') ? (sort as T) : fallback;
  return { [key]: order } as Record<T, 'asc' | 'desc'>;
}

export const DateRange = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

/** Inclusive date range; `to` is extended to end of day. Defaults to last 30 days. */
export function resolveRange(from?: Date, to?: Date, defaultDays = 30) {
  const end = to ? new Date(to) : new Date();
  end.setHours(23, 59, 59, 999);
  const start = from ? new Date(from) : new Date(end.getTime() - (defaultDays - 1) * 86400000);
  start.setHours(0, 0, 0, 0);
  return { from: start, to: end };
}
