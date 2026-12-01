'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bell, Check, Minus, Plus, Ruler, Star, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Input } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { cn, date, money } from '@/lib/utils';
import { useCartActions, useStoreConfig } from './cart';
import { ImageFallback, ProductCard, productGrid, type CardProduct } from './product-card';
import { WishHeart } from './wish-heart';
import { WhatsAppAsk, WhatsAppIcon } from './whatsapp';

export interface ProductDetail {
  id: string; name: string; slug: string; description: string; brand: string; gender: string; fabric: string | null; careInstructions: string | null;
  category: { id: string; name: string; slug: string }; collection: { name: string; slug: string } | null;
  sizeGuide: { unit: string; columns: string[]; rows: Array<{ size: string; values: string[] }> } | null; tags: string[];
  images: Array<{ id: string; url: string; alt: string | null; color: string | null }>;
  variants: Array<{ id: string; sku: string; size: string; color: string; colorHex: string | null; price: string; compareAt: string | null; stock: 'in' | 'low' | 'out'; left: number | null }>;
  rating: number; ratingCount: number;
  reviews: Array<{ id: string; rating: number; title: string | null; body: string | null; verified: boolean; author: string; createdAt: string }>;
  related: CardProduct[];
}

const SIZE_ORDER = ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', 'OS'];
const RECENT_KEY = 'rdsun:recently-viewed';

export function ProductView({ p }: { p: ProductDetail }) {
  const colors = useMemo(() => [...new Map(p.variants.map((v) => [v.color, { name: v.color, hex: v.colorHex }])).values()], [p.variants]);
  const [color, setColor] = useState(colors.find((c) => p.variants.some((v) => v.color === c.name && v.stock !== 'out'))?.name ?? colors[0]?.name);
  const [size, setSize] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [guide, setGuide] = useState(false);
  const [notify, setNotify] = useState(false);
  const { add } = useCartActions();
  const cfg = useStoreConfig();
  const sizes = useMemo(() => p.variants.filter((v) => v.color === color).sort((a, b) => (SIZE_ORDER.indexOf(a.size) + 1 || 50 + Number(a.size)) - (SIZE_ORDER.indexOf(b.size) + 1 || 50 + Number(b.size))), [p.variants, color]);
  const variant = sizes.find((v) => v.size === size) ?? null;
  const shown = variant ?? sizes[0] ?? p.variants[0];
  const images = useMemo(() => {
    const forColor = p.images.filter((i) => i.color?.toLowerCase() === color?.toLowerCase());
    const general = p.images.filter((i) => !i.color);
    return forColor.length ? [...forColor, ...general] : p.images;
  }, [p.images, color]);
  const off = shown?.compareAt ? Math.round((1 - Number(shown.price) / Number(shown.compareAt)) * 100) : 0;

  const addToBag = () => {
    if (!variant) return toast.error('Please choose a size');
    add.mutate({ variantId: variant.id, quantity: qty });
  };

  // Recently viewed (stored on this device only)
  const [recent, setRecent] = useState<CardProduct[]>([]);
  useEffect(() => {
    try {
      const list: CardProduct[] = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
      setRecent(list.filter((r) => r.id !== p.id).slice(0, 4));
      const card: CardProduct = {
        id: p.id, name: p.name, slug: p.slug, price: p.variants[0]?.price ?? 0, compareAt: p.variants[0]?.compareAt ?? null,
        images: p.images.slice(0, 2).map((i) => ({ url: i.url, alt: i.alt })), colors, sizes: [...new Set(p.variants.map((v) => v.size))],
        inStock: p.variants.some((v) => v.stock !== 'out'), lowStock: false, isNew: false,
      };
      localStorage.setItem(RECENT_KEY, JSON.stringify([card, ...list.filter((r) => r.id !== p.id)].slice(0, 12)));
    } catch { /* storage unavailable — skip */ }
  }, [p, colors]);

  return (
    <div>
      <div className="container pt-5">
        <nav className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-[0.12em] text-muted-foreground" aria-label="Breadcrumb">
          <Link href="/" className="hover:text-foreground">Home</Link><span>/</span>
          <Link href={`/categories/${p.category.slug}`} className="hover:text-foreground">{p.category.name}</Link><span>/</span>
          <span className="text-foreground">{p.name}</span>
        </nav>
      </div>

      <div className="mt-5 grid lg:container lg:grid-cols-[1.35fr_1fr] lg:gap-14 xl:gap-20">
        <Gallery key={color} images={images} name={p.name} />

        {/* Buy box */}
        <div className="container mt-8 lg:sticky lg:top-24 lg:mt-0 lg:max-w-none lg:self-start lg:px-0">
          {p.collection && <Link href={`/collections/${p.collection.slug}`} className="eyebrow hover:text-foreground">{p.collection.name}</Link>}
          <h1 className="mt-2 text-2xl font-semibold uppercase leading-tight tracking-[-0.01em] sm:text-3xl">{p.name}</h1>
          <div className="mt-3 flex items-baseline gap-3 text-[17px] tabular">
            <span className={cn(off > 0 && 'text-danger')}>{money(shown?.price)}</span>
            {shown?.compareAt && <span className="text-[15px] text-muted-foreground line-through">{money(shown.compareAt)}</span>}
            {off > 0 && <span className="bg-foreground px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-background">−{off}%</span>}
          </div>
          {p.ratingCount > 0 && <a href="#reviews" className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><Stars n={p.rating} /> {p.rating.toFixed(1)} · {p.ratingCount} reviews</a>}

          <div className="mt-8 border-t pt-6">
            <div className="mb-3 text-[12px] font-semibold uppercase tracking-[0.1em]">Colour <span className="ml-1 font-normal normal-case tracking-normal text-muted-foreground">{color}</span></div>
            <div className="flex flex-wrap gap-3">
              {colors.map((c) => {
                const out = p.variants.filter((v) => v.color === c.name).every((v) => v.stock === 'out');
                return <button key={c.name} onClick={() => { setColor(c.name); setSize(null); }} title={c.name} aria-label={`${c.name}${out ? ' (sold out)' : ''}`} aria-pressed={color === c.name} className={cn('relative h-8 w-8 rounded-full ring-1 ring-black/10 ring-offset-[3px] ring-offset-background transition-all', color === c.name && 'ring-[1.5px] ring-foreground', out && 'opacity-40')} style={{ background: c.hex ?? '#ccc' }}>{out && <span className="absolute inset-0 m-auto h-px w-7 rotate-45 bg-foreground/60" />}</button>;
              })}
            </div>
          </div>

          <div className="mt-7">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-[12px] font-semibold uppercase tracking-[0.1em]">Size{variant && <span className="ml-1 font-normal normal-case tracking-normal text-muted-foreground">{variant.size}</span>}</span>
              {p.sizeGuide && <button onClick={() => setGuide(true)} className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.1em] underline underline-offset-4 hover:opacity-70"><Ruler className="h-3.5 w-3.5" /> Size guide</button>}
            </div>
            <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-5">
              {sizes.map((v) => (
                <button key={v.id} onClick={() => setSize(v.size)} aria-pressed={size === v.size} className={cn('relative h-12 border text-[13px] font-medium transition-colors', size === v.size ? 'border-foreground bg-foreground text-background' : 'hover:border-foreground', v.stock === 'out' && 'text-muted-foreground line-through decoration-1')}>{v.size}</button>
              ))}
            </div>
            <div className="mt-3 h-5 text-[12px]" aria-live="polite">
              {variant?.stock === 'low' && <span className="text-warning">Only {variant.left} left — order soon</span>}
              {variant?.stock === 'in' && <span className="inline-flex items-center gap-1 text-success"><Check className="h-3.5 w-3.5" /> In stock</span>}
              {variant?.stock === 'out' && <span className="text-danger">Sold out in this size</span>}
            </div>
          </div>

          <div className="mt-3 flex gap-2">
            {variant?.stock === 'out' ? (
              <button className="btn-line flex-1" onClick={() => setNotify(true)}><Bell className="h-4 w-4" /> Notify me when available</button>
            ) : (
              <>
                <div className="flex h-12 items-center border">
                  <button className="grid h-full w-10 place-items-center" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Decrease quantity"><Minus className="h-3.5 w-3.5" /></button>
                  <span className="w-6 text-center text-sm tabular">{qty}</span>
                  <button className="grid h-full w-10 place-items-center" onClick={() => setQty(Math.min(variant?.left ?? 10, qty + 1))} aria-label="Increase quantity"><Plus className="h-3.5 w-3.5" /></button>
                </div>
                <button className="btn-solid flex-1 px-4 disabled:opacity-60" disabled={add.isPending} onClick={addToBag} aria-busy={add.isPending || undefined}>{add.isPending ? 'Adding…' : variant ? 'Add to bag' : 'Select a size'}</button>
              </>
            )}
            <WishHeart productId={p.id} variant="outline" />
          </div>

          <div className="mt-6 flex items-start gap-3 bg-subtle p-4 text-[13px]"><Truck className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} /><div><div className="font-medium">Delivery across Bangladesh · Cash on delivery</div><div className="mt-0.5 text-muted-foreground">Inside Dhaka 1–2 days, outside Dhaka 3–5 days.</div></div></div>
          <WhatsAppAsk message={`Hi RD-Sun! I have a question about ${p.name}${color ? ` (${color}${variant ? `, size ${variant.size}` : ''})` : ''}`} className="mt-2 flex items-center gap-3 border p-4 text-[13px] transition-colors hover:border-foreground">
            <WhatsAppIcon className="h-4 w-4 shrink-0 text-[#25D366]" />
            <span><span className="font-medium">Questions about size or fit?</span> <span className="text-muted-foreground">Ask us on WhatsApp</span></span>
          </WhatsAppAsk>

          <div className="mt-8 divide-y border-y">
            <Accordion title="Description" defaultOpen>
              <p className="whitespace-pre-line text-muted-foreground">{p.description}</p>
            </Accordion>
            <Accordion title="Materials & care">
              <dl className="grid grid-cols-[110px_1fr] gap-y-2">
                {p.fabric && <><dt className="text-muted-foreground">Fabric</dt><dd>{p.fabric}</dd></>}
                {p.careInstructions && <><dt className="text-muted-foreground">Care</dt><dd>{p.careInstructions}</dd></>}
                <dt className="text-muted-foreground">SKU</dt><dd className="font-mono text-xs">{variant?.sku ?? shown?.sku}</dd>
              </dl>
            </Accordion>
            <Accordion title="Shipping & returns">
              <p className="text-muted-foreground">Inside Dhaka 1–2 days, outside Dhaka 3–5 days. Cash on delivery, bKash, Nagad and cards accepted. Easy returns and exchanges within {cfg.data?.returnWindowDays ?? 7} days of delivery — request them from your account.</p>
            </Accordion>
          </div>
        </div>
      </div>

      <div className="container">
        <Reviews p={p} />

        {p.related.length > 0 && (
          <section className="mt-24">
            <h2 className="display mb-8 text-3xl sm:text-4xl">You may also like</h2>
            <div data-stagger className={productGrid}>{p.related.slice(0, 4).map((r) => <ProductCard key={r.id} p={r} />)}</div>
          </section>
        )}

        {recent.length > 0 && (
          <section className="mt-24">
            <h2 className="display mb-8 text-3xl sm:text-4xl">Recently viewed</h2>
            <div data-stagger className={productGrid}>{recent.map((r) => <ProductCard key={r.id} p={r} />)}</div>
          </section>
        )}
      </div>

      {p.sizeGuide && (
        <Dialog open={guide} onOpenChange={setGuide}>
          <DialogContent title="Size guide" description={`Measurements in ${p.sizeGuide.unit === 'in' ? 'inches' : 'centimetres'}.`}>
            <table className="w-full text-[13px]"><thead><tr className="border-b text-left text-muted-foreground"><th className="py-2">Size</th>{p.sizeGuide.columns.map((c) => <th key={c} className="py-2">{c}</th>)}</tr></thead><tbody>{p.sizeGuide.rows.map((r) => <tr key={r.size} className="border-b last:border-0"><td className="py-2 font-medium">{r.size}</td>{r.values.map((v, i) => <td key={i} className="py-2 tabular">{v}</td>)}</tr>)}</tbody></table>
          </DialogContent>
        </Dialog>
      )}
      {variant && <NotifyDialog open={notify} onOpenChange={setNotify} variantId={variant.id} label={`${p.name} — ${variant.color} / ${variant.size}`} />}
    </div>
  );
}

/** Mobile: swipeable carousel with position dots. Desktop: two-column editorial image grid with hover zoom. */
function Gallery({ images, name }: { images: ProductDetail['images']; name: string }) {
  const track = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState(0);
  const [zoom, setZoom] = useState<{ i: number; x: number; y: number } | null>(null);
  if (!images.length) return <div className="aspect-[3/4] bg-subtle"><ImageFallback name={name} /></div>;
  return (
    <div>
      {/* Mobile carousel */}
      <div className="relative lg:hidden">
        <div ref={track} onScroll={(e) => { const el = e.currentTarget; setIdx(Math.round(el.scrollLeft / el.clientWidth)); }} className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto">
          {images.map((im, i) => <div key={im.id} className="photo-grade aspect-[3/4] w-full shrink-0 snap-center bg-[#EEEBE5]"><img src={im.url} alt={im.alt ?? name} loading={i === 0 ? 'eager' : 'lazy'} className="h-full w-full object-cover" /></div>)}
        </div>
        {images.length > 1 && (
          <div className="absolute inset-x-0 bottom-4 flex justify-center gap-1.5">
            {images.map((im, i) => <button key={im.id} onClick={() => track.current?.scrollTo({ left: i * track.current.clientWidth, behavior: 'smooth' })} aria-label={`Image ${i + 1}`} className={cn('h-[3px] transition-all', i === idx ? 'w-6 bg-foreground' : 'w-3 bg-foreground/30')} />)}
          </div>
        )}
      </div>
      {/* Desktop grid */}
      <div className={cn('hidden gap-1 lg:grid', images.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
        {images.map((im, i) => (
          <div
            key={im.id}
            className="photo-grade relative aspect-[3/4] cursor-zoom-in overflow-hidden bg-[#EEEBE5]"
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZoom({ i, x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); }}
            onMouseLeave={() => setZoom(null)}
          >
            <img src={im.url} alt={im.alt ?? name} loading={i < 2 ? 'eager' : 'lazy'} className="h-full w-full object-cover transition-transform duration-200" style={zoom?.i === i ? { transform: 'scale(1.8)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Accordion({ title, defaultOpen, children }: { title: string; defaultOpen?: boolean; children: React.ReactNode }) {
  return (
    <details className="group py-5 text-[14px] leading-relaxed" open={defaultOpen}>
      <summary className="flex cursor-pointer list-none items-center justify-between text-[12px] font-semibold uppercase tracking-[0.1em] [&::-webkit-details-marker]:hidden">
        {title}
        <Plus className="h-3.5 w-3.5 transition-transform group-open:rotate-45" />
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}

function Stars({ n }: { n: number }) {
  return <span className="inline-flex text-foreground">{Array.from({ length: 5 }).map((_, i) => <Star key={i} className={cn('h-3.5 w-3.5', i < Math.round(n) ? 'fill-current' : 'opacity-25')} />)}</span>;
}

function NotifyDialog({ open, onOpenChange, variantId, label }: { open: boolean; onOpenChange: (v: boolean) => void; variantId: string; label: string }) {
  const [v, setV] = useState('');
  const m = useMutation({ mutationFn: () => api('/store/stock-alerts', { body: v.includes('@') ? { variantId, email: v } : { variantId, phone: v } }), onSuccess: () => { toast.success("We'll let you know as soon as it's back"); onOpenChange(false); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Notify me" description={label} size="sm">
        <form onSubmit={(e) => { e.preventDefault(); m.mutate(); }} className="space-y-3">
          <Input value={v} onChange={(e) => setV(e.target.value)} placeholder="Phone (01XXXXXXXXX) or email" required />
          <Button type="submit" className="w-full" loading={m.isPending}>Notify me</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Reviews({ p }: { p: ProductDetail }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [r, setR] = useState({ rating: 5, title: '', body: '' });
  const m = useMutation({ mutationFn: () => api('/account/reviews', { body: { productId: p.id, ...r } }), onSuccess: () => { toast.success('Thanks! Your review will appear after moderation.'); setOpen(false); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <section id="reviews" className="mt-24 border-t pt-14">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="display text-3xl sm:text-4xl">Reviews</h2>
          {p.ratingCount > 0 && <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground"><Stars n={p.rating} />{p.rating.toFixed(1)} out of 5 · {p.ratingCount} reviews</div>}
        </div>
        {me.data?.type === 'CUSTOMER' && <button className="btn-line h-10 px-5" onClick={() => setOpen(true)}>Write a review</button>}
      </div>
      {p.reviews.length === 0 ? <p className="text-sm text-muted-foreground">No reviews yet. Reviews come only from verified buyers.</p> : (
        <div className="grid gap-x-12 gap-y-8 md:grid-cols-2">
          {p.reviews.map((rv) => (
            <article key={rv.id} className="border-b pb-7">
              <div className="flex items-center gap-3"><Stars n={rv.rating} />{rv.verified && <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-success">Verified buyer</span>}</div>
              {rv.title && <h3 className="mt-3 text-[13px] font-semibold uppercase tracking-[0.04em]">{rv.title}</h3>}
              {rv.body && <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{rv.body}</p>}
              <div className="mt-3 text-[11px] uppercase tracking-[0.1em] text-muted-foreground">{rv.author} · {date(rv.createdAt)}</div>
            </article>
          ))}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Write a review" description="Only customers who received this product can review it.">
          <div className="space-y-4">
            <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} onClick={() => setR({ ...r, rating: n })} aria-label={`${n} stars`}><Star className={cn('h-6 w-6', n <= r.rating && 'fill-current')} /></button>)}</div>
            <Input placeholder="Title" value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} />
            <textarea className="min-h-[100px] w-full rounded-md border bg-card p-3 text-sm" placeholder="How was the fit, fabric and quality?" value={r.body} onChange={(e) => setR({ ...r, body: e.target.value })} />
            <Button className="w-full" loading={m.isPending} onClick={() => m.mutate()}>Submit review</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
