import { notFound, redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { serverApi } from '@/lib/server-api';

/**
 * QR label resolver. A signed-in user is sent to the staff scanner (the API still enforces RBAC there —
 * customers get a 403); everyone else only sees the public product page. No stock data is exposed here.
 */
export default async function QrResolve({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const jar = await cookies();
  if (jar.has('rd_rt') && jar.get('rd_staff')?.value === '1') redirect(`/admin/warehouse/scan?code=${encodeURIComponent(token)}`);
  const r = await serverApi<{ slug: string }>(`/store/q/${encodeURIComponent(token)}`, 300);
  if (!r) notFound();
  redirect(`/products/${r.slug}`);
}
