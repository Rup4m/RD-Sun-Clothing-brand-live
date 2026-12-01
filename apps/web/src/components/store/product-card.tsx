import Link from 'next/link';
import { LogoMark } from '@/components/brand/logo';
import { Skeleton } from '@/components/ui/primitives';
import { cn, money } from '@/lib/utils';

export interface CardProduct {
  id: string; name: string; slug: string; price: string | number; compareAt: string | number | null;
  images: Array<{ url: string; alt: string | null }>; colors: Array<{ name: string; hex: string | null }>; sizes: string[];
  inStock: boolean; lowStock: boolean; isNew: boolean; category?: { name: string; slug: string };
}

/** Elegant placeholder when a product has no photography yet. */
export function ImageFallback({ name, className }: { name: string; className?: string }) {
  return (
    <div className={cn('grid h-full w-full place-items-center bg-gradient-to-b from-subtle to-muted', className)}>
      <div className="flex flex-col items-center gap-3 px-6 text-center">
        <LogoMark className="h-8 w-8 opacity-60" />
        <span className="text-[11px] uppercase tracking-[0.2em] text-muted-foreground">{name}</span>
      </div>
    </div>
  );
}

export function ProductCard({ p, priority }: { p: CardProduct; priority?: boolean }) {
  const off = p.compareAt ? Math.round((1 - Number(p.price) / Number(p.compareAt)) * 100) : 0;
  return (
    <Link href={`/products/${p.slug}`} className="group block">
      <div className="relative aspect-[3/4] overflow-hidden rounded-lg bg-muted">
        {p.images[0] ? (
          <>
            <img src={p.images[0].url} alt={p.images[0].alt ?? p.name} loading={priority ? 'eager' : 'lazy'} className="absolute inset-0 h-full w-full object-cover transition-[opacity,transform] duration-500 group-hover:scale-[1.02]" />
            {p.images[1] && <img src={p.images[1].url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100" />}
          </>
        ) : (
          <ImageFallback name={p.name} />
        )}
        <div className="absolute left-2.5 top-2.5 flex flex-col gap-1">
          {p.isNew && <span className="rounded-full bg-background/90 px-2 py-0.5 text-[10.5px] font-medium tracking-wide backdrop-blur">New</span>}
          {off > 0 && <span className="rounded-full bg-brand px-2 py-0.5 text-[10.5px] font-medium text-brand-foreground">−{off}%</span>}
        </div>
        {!p.inStock && <div className="absolute inset-x-0 bottom-0 bg-background/85 py-1.5 text-center text-[11px] uppercase tracking-[0.18em] backdrop-blur">Sold out</div>}
      </div>
      <div className="mt-3 space-y-1">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-[13.5px] leading-snug">{p.name}</h3>
          <div className="shrink-0 text-right text-[13.5px] tabular">
            {money(p.price)}
            {p.compareAt && <div className="text-xs text-muted-foreground line-through">{money(p.compareAt)}</div>}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {p.colors.slice(0, 5).map((c) => <span key={c.name} title={c.name} className="h-2.5 w-2.5 rounded-full ring-1 ring-border" style={{ background: c.hex ?? '#ccc' }} />)}
          {p.colors.length > 5 && <span className="text-[11px] text-muted-foreground">+{p.colors.length - 5}</span>}
          {p.lowStock && p.inStock && <span className="ml-auto text-[11px] text-warning">Few left</span>}
        </div>
      </div>
    </Link>
  );
}

export function ProductGridSkeleton({ n = 8 }: { n?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[3/4] w-full rounded-lg" />
          <Skeleton className="mt-3 h-4 w-3/4" />
          <Skeleton className="mt-2 h-3 w-1/3" />
        </div>
      ))}
    </div>
  );
}
