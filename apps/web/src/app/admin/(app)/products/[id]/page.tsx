'use client';

import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DetailSkeleton, ErrorState } from '@/components/admin/kit';
import { ProductEditor } from '@/components/admin/product-editor';
import { api } from '@/lib/api';

export default function EditProduct({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const q = useQuery({ queryKey: ['product', id], queryFn: () => api<any>(`/admin/products/${id}`) });
  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return <ProductEditor key={q.data.updatedAt} product={q.data} />;
}
