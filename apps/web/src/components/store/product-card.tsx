import Link from 'next/link';
import { LogoMark } from '@/components/brand/logo';
import { Skeleton } from '@/components/ui/primitives';
import { cn, money } from '@/lib/utils';
import { WishHeart } from './wish-heart';

export interface CardProduct {
  id: string; name: string; slug: string; price: string | number; compareAt: string | number | null;
  images: Array<{ url: string; alt: string | null }>; colors: Array<{ name: string; hex: string | null }>; sizes: string[];
  inStock: boolean; lowStock: boolean; isNew: boolean; category?: { name: string; slug: string };
}

/** Quiet placeholder when a product has no photography yet. */
export function ImageFallback({ name, className }: { name: string; className?: string }) {
  return (
    <div className={cn('grid h-full w-full place-items-center bg-subtle', className)}>
      <div className="flex flex-col items-center gap-3 px-6 text-center">
        <LogoMark className="h-8 w-8 opacity-50" />
        {name && <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">{name}</span>}
      </div>
    </div>
  );
}

export function ProductCard({ p, priority }: { p: CardProduct; priority?: boolean }) {
  const off = p.compareAt ? Math.round((1 - Number(p.price) / Number(p.compareAt)) * 100) : 0;
  return (
    <div data-reveal className="group relative">
      <Link href={`/products/${p.slug}`} className="block focus-ring">
        <div className="photo-grade relative aspect-[3/4] overflow-hidden bg-[#EEEBE5]">
          {p.images[0] ? (
            <>
              <img src={p.images[0].url} alt={p.images[0].alt ?? p.name} loading={priority ? 'eager' : 'lazy'} className="absolute inset-0 h-full w-full object-cover transition-transform duration-[900ms] ease-out group-hover:scale-[1.035]" />
              {p.images[1] && <img src={p.images[1].url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100" />}
            </>
          ) : (
            <ImageFallback name={p.name} />
          )}
          <div className="absolute left-0 top-3 flex flex-col items-start gap-1">
            {off > 0 && <span className="bg-foreground px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-background">Sale −{off}%</span>}
            {p.isNew && <span className="bg-background px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-foreground">New</span>}
          </div>
          {!p.inStock && <div className="absolute inset-x-0 bottom-0 bg-background/90 py-2 text-center text-[10px] font-semibold uppercase tracking-[0.18em]">Sold out</div>}
          {p.inStock && p.sizes.length > 0 && (
            <div className="absolute inset-x-0 bottom-0 hidden translate-y-full bg-background/92 px-3 py-2.5 text-center text-[11px] uppercase tracking-[0.1em] backdrop-blur transition-transform duration-300 group-hover:translate-y-0 md:block">
              {p.sizes.slice(0, 7).join(' · ')}
            </div>
          )}
        </div>
        <div className="mt-3 space-y-1.5 px-0.5">
          <h3 className="text-[12px] font-semibold uppercase leading-snug tracking-[0.06em]">{p.name}</h3>
          <div className="flex items-baseline gap-2 text-[13px] tabular">
            <span className={cn(off > 0 && 'text-danger')}>{money(p.price)}</span>
            {p.compareAt && <span className="text-muted-foreground line-through">{money(p.compareAt)}</span>}
          </div>
          <div className="flex items-center gap-1.5 pt-0.5">
            {p.colors.slice(0, 5).map((c) => <span key={c.name} title={c.name} className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: c.hex ?? '#ccc' }} />)}
            {p.colors.length > 5 && <span className="text-[11px] text-muted-foreground">+{p.colors.length - 5}</span>}
            {p.lowStock && p.inStock && <span className="ml-auto text-[11px] uppercase tracking-[0.08em] text-warning">Few left</span>}
          </div>
        </div>
      </Link>
      <WishHeart productId={p.id} className="absolute right-2.5 top-2.5" />
    </div>
  );
}

export function ProductGridSkeleton({ n = 8 }: { n?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-5 md:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[3/4] w-full rounded-none" />
          <Skeleton className="mt-3 h-3.5 w-3/4 rounded-none" />
          <Skeleton className="mt-2 h-3 w-1/3 rounded-none" />
        </div>
      ))}
    </div>
  );
}

/** Shared responsive grid used by every product listing. */
export const productGrid = 'grid grid-cols-2 gap-x-3 gap-y-10 sm:gap-x-5 md:grid-cols-3 lg:grid-cols-4';
