import { notFound } from 'next/navigation';
import { ShopView } from '@/components/store/shop-view';
import { serverApi } from '@/lib/server-api';

type Cat = { slug: string; name: string; description: string | null; imageUrl?: string | null };

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const cats = await serverApi<Cat[]>('/store/categories', 300);
  return { title: cats?.find((c) => c.slug === slug)?.name ?? 'Category' };
}

export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const cats = await serverApi<Cat[]>('/store/categories', 300);
  const cat = cats?.find((c) => c.slug === slug);
  if (cats && !cat) notFound();
  return <ShopView title={cat?.name ?? 'Category'} subtitle={cat?.description ?? undefined} banner={cat?.imageUrl} preset={{ category: slug }} />;
}
