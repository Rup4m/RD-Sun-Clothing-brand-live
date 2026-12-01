'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Heart, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ImageFallback, ProductGridSkeleton } from '@/components/store/product-card';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { money } from '@/lib/utils';

export default function Wishlist() {
  const me = useMe();
  const qc = useQueryClient();
  const ok = me.data?.type === 'CUSTOMER' && !!me.data.customerId;
  const q = useQuery({ queryKey: ['wishlist'], queryFn: () => api<Array<{ id: string; productId: string; name: string; slug: string; price: string; image: string | null }>>('/account/wishlist'), enabled: ok });
  const remove = useMutation({ mutationFn: (pid: string) => api(`/account/wishlist/${pid}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['wishlist'] }) });
  if (me.isFetched && !ok) {
    return <div className="container py-24 text-center"><Heart className="mx-auto h-8 w-8 text-muted-foreground" /><h1 className="mt-4 display text-3xl">Save your favourites</h1><p className="mt-2 text-sm text-muted-foreground">Sign in to keep a wishlist across devices.</p><Button asChild className="mt-6 rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]"><Link href="/login?next=/wishlist">Sign in</Link></Button></div>;
  }
  return (
    <div className="container py-10">
      <h1 className="mb-8 display text-4xl sm:text-5xl">Wishlist</h1>
      {q.isLoading || !me.isFetched ? <ProductGridSkeleton n={4} /> : q.data?.length === 0 ? <p className="py-16 text-center text-muted-foreground">Nothing saved yet. Tap the heart on any product.</p> : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-4">
          {q.data?.map((w) => (
            <div key={w.id} className="group relative">
              <Link href={`/products/${w.slug}`}>
                <div className="photo-grade aspect-[3/4] overflow-hidden bg-muted">{w.image ? <img src={w.image} alt="" className="h-full w-full object-cover" /> : <ImageFallback name={w.name} />}</div>
                <div className="mt-3 flex justify-between text-[13.5px]"><span>{w.name}</span><span className="tabular">{money(w.price)}</span></div>
              </Link>
              <button onClick={() => remove.mutate(w.productId)} className="absolute right-2 top-2 rounded-full bg-background/90 p-1.5 backdrop-blur" aria-label="Remove from wishlist"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
