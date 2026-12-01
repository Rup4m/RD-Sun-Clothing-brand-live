'use client';

import { useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { SlidersHorizontal, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/overlay';
import { Select } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { cn, qs } from '@/lib/utils';
import { ProductCard, ProductGridSkeleton, type CardProduct } from './product-card';

interface Filters { sizes: string[]; colors: Array<{ name: string; hex: string | null }>; minPrice: number; maxPrice: number }

export function ShopView({ title, subtitle, preset = {} }: { title: string; subtitle?: string; preset?: Record<string, string> }) {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const params = useMemo(() => {
    const o: Record<string, string> = { sort: 'new', ...preset };
    sp.forEach((v, k) => (o[k] = v));
    return o;
  }, [sp, preset]);
  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) (v ? n.set(k, v) : n.delete(k));
    if (!('page' in patch)) n.delete('page');
    router.replace(`${pathname}${n.toString() ? `?${n}` : ''}`, { scroll: false });
  };
  const list = useQuery({ queryKey: ['shop', params], queryFn: () => api<{ items: CardProduct[]; total: number; page: number; pageCount: number }>(`/store/products${qs({ ...params, pageSize: 24 })}`), placeholderData: (p) => p });
  const filters = useQuery({ queryKey: ['filters', preset.category ?? ''], queryFn: () => api<Filters>(`/store/filters${qs({ category: preset.category })}`), staleTime: 300_000 });
  const toggle = (key: 'sizes' | 'colors', v: string) => {
    const cur = new Set((params[key] ?? '').split(',').filter(Boolean));
    cur.has(v) ? cur.delete(v) : cur.add(v);
    set({ [key]: [...cur].join(',') || null });
  };
  const active = ['sizes', 'colors', 'minPrice', 'maxPrice', 'inStock', 'onSale', 'gender'].filter((k) => params[k] && params[k] !== preset[k]);

  const FilterPanel = (
    <div className="space-y-8 text-[13px]">
      <div>
        <div className="eyebrow mb-3">Size</div>
        <div className="flex flex-wrap gap-2">{filters.data?.sizes.map((s) => { const on = (params.sizes ?? '').split(',').includes(s); return <button key={s} onClick={() => toggle('sizes', s)} className={cn('h-9 min-w-[44px] rounded-full border px-3 transition-colors', on ? 'border-foreground bg-foreground text-background' : 'hover:border-foreground/40')}>{s}</button>; })}</div>
      </div>
      <div>
        <div className="eyebrow mb-3">Colour</div>
        <div className="flex flex-wrap gap-2.5">{filters.data?.colors.map((c) => { const on = (params.colors ?? '').split(',').includes(c.name); return <button key={c.name} onClick={() => toggle('colors', c.name)} title={c.name} aria-label={c.name} className={cn('h-7 w-7 rounded-full ring-1 ring-border ring-offset-2 ring-offset-background transition-all', on && 'ring-2 ring-foreground')} style={{ background: c.hex ?? '#ccc' }} />; })}</div>
      </div>
      <div>
        <div className="eyebrow mb-3">Price (৳)</div>
        <div className="flex items-center gap-2">
          <input type="number" placeholder={String(filters.data?.minPrice ?? 0)} defaultValue={params.minPrice} onBlur={(e) => set({ minPrice: e.target.value || null })} className="h-9 w-full rounded-md border bg-card px-2" aria-label="Minimum price" />
          <span>–</span>
          <input type="number" placeholder={String(filters.data?.maxPrice ?? '')} defaultValue={params.maxPrice} onBlur={(e) => set({ maxPrice: e.target.value || null })} className="h-9 w-full rounded-md border bg-card px-2" aria-label="Maximum price" />
        </div>
      </div>
      <div className="space-y-2.5">
        <label className="flex items-center gap-2"><input type="checkbox" checked={params.inStock === 'true'} onChange={(e) => set({ inStock: e.target.checked ? 'true' : null })} /> In stock only</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={params.onSale === 'true'} onChange={(e) => set({ onSale: e.target.checked ? 'true' : null })} /> On sale</label>
      </div>
      <div>
        <div className="eyebrow mb-3">For</div>
        <div className="flex flex-wrap gap-2">{['MEN', 'WOMEN', 'KIDS'].map((g) => <button key={g} onClick={() => set({ gender: params.gender === g ? null : g })} className={cn('h-8 rounded-full border px-3', params.gender === g ? 'border-foreground bg-foreground text-background' : '')}>{g[0] + g.slice(1).toLowerCase()}</button>)}</div>
      </div>
    </div>
  );

  return (
    <div className="container py-10">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-3xl font-light tracking-tight">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-muted-foreground">{subtitle}</p>}
          {list.data && <p className="mt-1 text-xs text-muted-foreground">{list.data.total} products</p>}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="rounded-full lg:hidden" onClick={() => setOpen(true)}><SlidersHorizontal /> Filters{active.length ? ` (${active.length})` : ''}</Button>
          <Select value={params.sort} onChange={(e) => set({ sort: e.target.value })} className="h-9 w-44 rounded-full" aria-label="Sort">
            <option value="new">Newest</option><option value="popular">Most popular</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="rating">Top rated</option>
          </Select>
        </div>
      </div>
      {active.length > 0 && (
        <div className="mb-6 flex flex-wrap gap-2">
          {active.map((k) => <button key={k} onClick={() => set({ [k]: null })} className="inline-flex h-7 items-center gap-1.5 rounded-full bg-muted px-3 text-xs">{k === 'inStock' ? 'In stock' : k === 'onSale' ? 'On sale' : `${k.replace('Price', ' price')}: ${params[k]}`}<X className="h-3 w-3" /></button>)}
          <button onClick={() => set(Object.fromEntries(active.map((k) => [k, null])))} className="text-xs text-muted-foreground underline-offset-4 hover:underline">Clear all</button>
        </div>
      )}
      <div className="grid gap-10 lg:grid-cols-[220px_1fr]">
        <aside className="hidden lg:block">{FilterPanel}</aside>
        <div>
          {list.isPending ? <ProductGridSkeleton /> : list.data?.items.length === 0 ? (
            <div className="py-24 text-center"><p className="text-lg font-light">Nothing matches those filters.</p><button onClick={() => set(Object.fromEntries(active.map((k) => [k, null])))} className="mt-3 text-sm link">Clear filters</button></div>
          ) : (
            <div className={cn('grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3', list.isFetching && 'opacity-70 transition-opacity')}>{list.data?.items.map((p, i) => <ProductCard key={p.id} p={p} priority={i < 3} />)}</div>
          )}
          {list.data && list.data.pageCount > 1 && (
            <div className="mt-12 flex justify-center gap-2">
              {Array.from({ length: list.data.pageCount }).map((_, i) => <button key={i} onClick={() => { set({ page: String(i + 1) }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={cn('h-9 w-9 rounded-full text-sm', list.data!.page === i + 1 ? 'bg-foreground text-background' : 'hover:bg-accent')}>{i + 1}</button>)}
            </div>
          )}
        </div>
      </div>
      <Sheet open={open} onOpenChange={setOpen} title="Filters"><div className="p-5">{FilterPanel}</div></Sheet>
    </div>
  );
}
