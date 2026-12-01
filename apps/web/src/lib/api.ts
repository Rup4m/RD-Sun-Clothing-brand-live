'use client';

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public details?: unknown,
    public issues?: Array<{ path: string; message: string }>,
  ) {
    super(message);
  }
}

const BASE = '/api/v1';

function csrf() {
  if (typeof document === 'undefined') return '';
  const m = document.cookie.match(/(?:^|;\s*)rd_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : '';
}

let refreshing: Promise<boolean> | null = null;
async function tryRefresh() {
  refreshing ??= fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'include' })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0));
  return refreshing;
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}

export async function api<T = unknown>(path: string, opts: ApiOptions = {}, retried = false): Promise<T> {
  const isForm = typeof FormData !== 'undefined' && opts.body instanceof FormData;
  const res = await fetch(`${BASE}${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    credentials: 'include',
    signal: opts.signal,
    headers: {
      ...(isForm ? {} : opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.method && opts.method !== 'GET' ? { 'x-csrf-token': csrf() } : opts.body !== undefined ? { 'x-csrf-token': csrf() } : {}),
    },
    body: isForm ? (opts.body as FormData) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    const body = await res.clone().json().catch(() => ({}));
    if (['TOKEN_EXPIRED', 'UNAUTHENTICATED'].includes(body.code) && (await tryRefresh())) return api<T>(path, opts, true);
  }
  if (!res.ok) {
    const b = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(b.message ?? 'Request failed', res.status, b.code, b.details, b.issues);
  }
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  return (ct.includes('application/json') ? res.json() : res.text()) as Promise<T>;
}

/** Fetch a binary (PDF / CSV / XLSX) through the authenticated API and open or download it. */
export async function download(path: string, opts: { method?: 'GET' | 'POST'; body?: unknown; open?: boolean; filename?: string } = {}) {
  const run = () =>
    fetch(`${BASE}${path}`, {
      method: opts.method ?? 'GET',
      credentials: 'include',
      headers: { ...(opts.body ? { 'Content-Type': 'application/json' } : {}), 'x-csrf-token': csrf() },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  let res = await run();
  if (res.status === 401 && (await tryRefresh())) res = await run();
  if (!res.ok) {
    const b = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(b.message ?? 'Download failed', res.status, b.code);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const cd = res.headers.get('content-disposition') ?? '';
  const name = opts.filename ?? cd.match(/filename="?([^";]+)"?/)?.[1] ?? 'download';
  if (opts.open && (blob.type.includes('pdf') || blob.type.startsWith('image/'))) {
    window.open(url, '_blank', 'noopener');
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function errorMessage(e: unknown) {
  if (e instanceof ApiError) return e.issues?.length ? `${e.message}: ${e.issues.map((i) => i.message).join(', ')}` : e.message;
  return (e as Error)?.message ?? 'Something went wrong';
}
