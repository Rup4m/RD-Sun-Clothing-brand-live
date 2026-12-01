'use client';

import { useSearchParams } from 'next/navigation';
import { ShopView } from '@/components/store/shop-view';

export default function SearchPage() {
  const q = useSearchParams().get('q') ?? '';
  return <ShopView key={q} title={q ? `Results for “${q}”` : 'Search'} preset={{ q }} />;
}
