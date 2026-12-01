import { ShopView } from '@/components/store/shop-view';
import { serverApi } from '@/lib/server-api';

type Col = { slug: string; name: string; description: string | null; imageUrl?: string | null };

export default async function CollectionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const cols = await serverApi<Col[]>('/store/collections', 300);
  const c = cols?.find((x) => x.slug === slug);
  return <ShopView title={c?.name ?? 'Collection'} subtitle={c?.description ?? undefined} banner={c?.imageUrl} preset={{ collection: slug }} />;
}
