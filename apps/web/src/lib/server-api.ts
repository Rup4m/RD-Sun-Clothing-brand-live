import 'server-only';

/** Server-side (RSC) fetch for PUBLIC catalog data. Uses the internal API URL and ISR caching. */
export async function serverApi<T>(path: string, revalidate = 60): Promise<T | null> {
  const base = process.env.API_INTERNAL_URL || 'http://localhost:4100';
  try {
    const r = await fetch(`${base}/v1${path}`, { next: { revalidate } });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}
