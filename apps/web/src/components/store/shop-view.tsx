'use client';

import { useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Minus, Plus, SlidersHorizontal, X } from 'lucide-react';
import { Sheet } from '@/components/ui/overlay';
import { Select } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { cn, qs } from '@/lib/utils';
import { ProductCard, ProductGridSkeleton, productGrid, type CardProduct } from './product-card';

interface Filters { sizes: string[]; colors: Array<{ name: string; hex: string | null }>; minPrice: number; maxPrice: number }

export function ShopView({ title, subtitle, banner, preset = {} }: { title: string; subtitle?: string; banner?: string | null; preset?: Record<string, string> }) {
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

  const chip = (on: boolean) => cn('h-9 min-w-[46px] border px-3 text-[12px] uppercase tracking-[0.06em] transition-colors', on ? 'border-foreground bg-foreground text-background' : 'hover:border-foreground');
  const FilterPanel = (
    <div className="divide-y border-y text-[13px]">
      <FilterGroup title="Size" count={(params.sizes ?? '').split(',').filter(Boolean).length}>
        <div className="flex flex-wrap gap-2">{filters.data?.sizes.map((s) => { const on = (params.sizes ?? '').split(',').includes(s); return <button key={s} onClick={() => toggle('sizes', s)} aria-pressed={on} className={chip(on)}>{s}</button>; })}</div>
      </FilterGroup>
      <FilterGroup title="Colour" count={(params.colors ?? '').split(',').filter(Boolean).length}>
        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">{filters.data?.colors.map((c) => { const on = (params.colors ?? '').split(',').includes(c.name); return <button key={c.name} onClick={() => toggle('colors', c.name)} aria-pressed={on} className={cn('flex items-center gap-2.5 text-left transition-opacity hover:opacity-70', on && 'font-semibold')}><span className={cn('h-4 w-4 shrink-0 rounded-full ring-1 ring-black/10 ring-offset-2 ring-offset-background', on && 'ring-2 ring-foreground')} style={{ background: c.hex ?? '#ccc' }} />{c.name}</button>; })}</div>
      </FilterGroup>
      <FilterGroup title="Price (৳)" count={params.minPrice || params.maxPrice ? 1 : 0}>
        <div className="flex items-center gap-2">
          <input type="number" placeholder={String(filters.data?.minPrice ?? 0)} defaultValue={params.minPrice} onBlur={(e) => set({ minPrice: e.target.value || null })} className="h-10 w-full border bg-transparent px-3 outline-none focus:border-foreground" aria-label="Minimum price" />
          <span className="text-muted-foreground">—</span>
          <input type="number" placeholder={String(filters.data?.maxPrice ?? '')} defaultValue={params.maxPrice} onBlur={(e) => set({ maxPrice: e.target.value || null })} className="h-10 w-full border bg-transparent px-3 outline-none focus:border-foreground" aria-label="Maximum price" />
        </div>
      </FilterGroup>
      <FilterGroup title="Gender" count={params.gender && params.gender !== preset.gender ? 1 : 0}>
        <div className="flex flex-wrap gap-2">{['MEN', 'WOMEN', 'KIDS'].map((g) => <button key={g} onClick={() => set({ gender: params.gender === g ? null : g })} aria-pressed={params.gender === g} className={chip(params.gender === g)}>{g[0] + g.slice(1).toLowerCase()}</button>)}</div>
      </FilterGroup>
      <FilterGroup title="Availability" count={(params.inStock === 'true' ? 1 : 0) + (params.onSale === 'true' ? 1 : 0)}>
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center gap-2.5"><input type="checkbox" className="h-4 w-4 accent-foreground" checked={params.inStock === 'true'} onChange={(e) => set({ inStock: e.target.checked ? 'true' : null })} /> In stock only</label>
          <label className="flex cursor-pointer items-center gap-2.5"><input type="checkbox" className="h-4 w-4 accent-foreground" checked={params.onSale === 'true'} onChange={(e) => set({ onSale: e.target.checked ? 'true' : null })} /> On sale</label>
        </div>
      </FilterGroup>
    </div>
  );
  const clearAll = () => set(Object.fromEntries(active.map((k) => [k, null])));
  const label = (k: string) => (k === 'inStock' ? 'In stock' : k === 'onSale' ? 'On sale' : k === 'gender' ? params[k][0] + params[k].slice(1).toLowerCase() : k === 'sizes' || k === 'colors' ? params[k].split(',').join(', ') : `${k.replace('Price', ' price')}: ৳${params[k]}`);

  return (
    <div>
      {banner ? (
        <section className="relative h-[42vh] min-h-[300px] overflow-hidden bg-[#111] text-white">
          <img src={banner} alt="" className="absolute inset-0 h-full w-full animate-slow-zoom object-cover opacity-80 motion-reduce:animate-none" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-black/10" />
          <div className="container relative flex h-full flex-col justify-end pb-10">
            <h1 className="display reveal text-5xl sm:text-7xl">{title}</h1>
            {subtitle && <p className="mt-4 max-w-xl text-[15px] text-white/80">{subtitle}</p>}
          </div>
        </section>
      ) : (
        <section className="container pb-2 pt-12 sm:pt-16">
          <h1 className="display reveal text-5xl sm:text-7xl">{title}</h1>
          {subtitle && <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted-foreground">{subtitle}</p>}
        </section>
      )}

      <div className="container">
        {/* Toolbar */}
        <div className="sticky top-16 z-20 -mx-4 mt-8 flex items-center justify-between gap-3 border-y bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:px-0">
          <div className="flex items-center gap-5">
            <button className="nav-label flex items-center gap-2 lg:hidden" onClick={() => setOpen(true)}><SlidersHorizontal className="h-4 w-4" /> Filter{active.length ? ` (${active.length})` : ''}</button>
            <span className="whitespace-nowrap text-[12px] uppercase tracking-[0.1em] text-muted-foreground">{list.data ? `${list.data.total} ${list.data.total === 1 ? 'product' : 'products'}` : ' '}</span>
          </div>
          <label className="flex items-center gap-2">
            <span className="nav-label hidden text-muted-foreground sm:inline">Sort</span>
            <Select value={params.sort} onChange={(e) => set({ sort: e.target.value })} className="h-9 w-[9.5rem] rounded-none border-0 bg-transparent sm:w-48 text-[12px] font-medium uppercase tracking-[0.08em] shadow-none" aria-label="Sort">
              <option value="new">Newest</option><option value="popular">Most popular</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="rating">Top rated</option>
            </Select>
          </label>
        </div>

        {active.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {active.map((k) => <button key={k} onClick={() => set({ [k]: null })} className="inline-flex h-8 items-center gap-2 border px-3 text-[11px] uppercase tracking-[0.08em] transition-colors hover:border-foreground">{label(k)}<X className="h-3 w-3" /></button>)}
            <button onClick={clearAll} className="ml-1 text-[11px] uppercase tracking-[0.12em] underline underline-offset-4">Clear all</button>
          </div>
        )}

        <div className="mt-8 grid gap-10 lg:grid-cols-[240px_1fr]">
          <aside className="hidden lg:block"><div className="sticky top-36">{FilterPanel}</div></aside>
          <div>
            {list.isPending ? <ProductGridSkeleton /> : list.data?.items.length === 0 ? (
              <div className="py-28 text-center">
                <p className="heading">Nothing matches those filters</p>
                <p className="mt-2 text-sm text-muted-foreground">Try removing a filter or two.</p>
                {active.length > 0 && <button onClick={clearAll} className="btn-line mt-8">Clear filters</button>}
              </div>
            ) : (
              <div data-stagger className={cn(productGrid, 'lg:grid-cols-3 xl:grid-cols-4', list.isFetching && 'opacity-60 transition-opacity')}>{list.data?.items.map((p, i) => <ProductCard key={p.id} p={p} priority={i < 4} />)}</div>
            )}
            {list.data && list.data.pageCount > 1 && (
              <nav className="mt-16 flex flex-wrap justify-center gap-1" aria-label="Pagination">
                {Array.from({ length: list.data.pageCount }).map((_, i) => <button key={i} onClick={() => { set({ page: String(i + 1) }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} aria-current={list.data!.page === i + 1 ? 'page' : undefined} className={cn('h-10 w-10 text-[12px] font-medium tabular transition-colors', list.data!.page === i + 1 ? 'bg-foreground text-background' : 'hover:bg-subtle')}>{i + 1}</button>)}
              </nav>
            )}
          </div>
        </div>
      </div>
      <Sheet open={open} onOpenChange={setOpen} title={<span className="heading">Filter & sort</span>} className="w-full max-w-md bg-background">
        <div className="flex h-full flex-col">
          <div className="flex-1 px-5">{FilterPanel}</div>
          <div className="grid grid-cols-2 gap-2 border-t p-4">
            <button onClick={clearAll} className="btn-line h-11 px-4">Clear all</button>
            <button onClick={() => setOpen(false)} className="btn-solid h-11 px-4">Show {list.data?.total ?? ''} results</button>
          </div>
        </div>
      </Sheet>
    </div>
  );
}

function FilterGroup({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="py-5">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between" aria-expanded={open}>
        <span className="heading">{title}{count > 0 && <span className="ml-1.5 text-muted-foreground">({count})</span>}</span>
        {open ? <Minus className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
      </button>
      {open && <div className="mt-4">{children}</div>}
    </div>
  );
}
