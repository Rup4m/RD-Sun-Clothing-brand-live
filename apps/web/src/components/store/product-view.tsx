'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Bell, Check, ChevronRight, Heart, Minus, Plus, Ruler, Star, Truck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Input } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { cn, date, money } from '@/lib/utils';
import { useCartActions } from './cart';
import { ImageFallback, ProductCard, type CardProduct } from './product-card';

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

export function ProductView({ p }: { p: ProductDetail }) {
  const colors = useMemo(() => [...new Map(p.variants.map((v) => [v.color, { name: v.color, hex: v.colorHex }])).values()], [p.variants]);
  const [color, setColor] = useState(colors.find((c) => p.variants.some((v) => v.color === c.name && v.stock !== 'out'))?.name ?? colors[0]?.name);
  const [size, setSize] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [guide, setGuide] = useState(false);
  const [notify, setNotify] = useState(false);
  const { add } = useCartActions();
  const sizes = useMemo(() => p.variants.filter((v) => v.color === color).sort((a, b) => (SIZE_ORDER.indexOf(a.size) + 1 || 50 + Number(a.size)) - (SIZE_ORDER.indexOf(b.size) + 1 || 50 + Number(b.size))), [p.variants, color]);
  const variant = sizes.find((v) => v.size === size) ?? null;
  const shown = variant ?? sizes[0] ?? p.variants[0];
  const images = useMemo(() => {
    const forColor = p.images.filter((i) => i.color?.toLowerCase() === color?.toLowerCase());
    const general = p.images.filter((i) => !i.color);
    return forColor.length ? [...forColor, ...general] : p.images;
  }, [p.images, color]);
  const [imgIdx, setImgIdx] = useState(0);
  const img = images[Math.min(imgIdx, images.length - 1)];

  const addToBag = () => {
    if (!variant) return toast.error('Please choose a size');
    add.mutate({ variantId: variant.id, quantity: qty });
  };

  return (
    <div className="container py-8">
      <nav className="mb-6 flex items-center gap-1.5 text-xs text-muted-foreground" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-foreground">Home</Link><ChevronRight className="h-3 w-3" />
        <Link href={`/categories/${p.category.slug}`} className="hover:text-foreground">{p.category.name}</Link><ChevronRight className="h-3 w-3" />
        <span className="text-foreground">{p.name}</span>
      </nav>
      <div className="grid gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-16">
        {/* Gallery */}
        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          {images.length > 1 && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto sm:w-20 sm:flex-col">
              {images.map((im, i) => <button key={im.id} onClick={() => setImgIdx(i)} className={cn('aspect-[3/4] w-16 shrink-0 overflow-hidden rounded-md ring-offset-2 ring-offset-background sm:w-full', i === imgIdx ? 'ring-1 ring-foreground' : 'opacity-70 hover:opacity-100')}><img src={im.url} alt="" className="h-full w-full object-cover" /></button>)}
            </div>
          )}
          <div
            className="relative aspect-[3/4] flex-1 cursor-zoom-in overflow-hidden rounded-xl bg-muted"
            onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 }); }}
            onMouseLeave={() => setZoom(null)}
          >
            {img ? <img src={img.url} alt={img.alt ?? p.name} className="h-full w-full object-cover transition-transform duration-200" style={zoom ? { transform: 'scale(1.9)', transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined} /> : <ImageFallback name={p.name} />}
          </div>
        </div>

        {/* Buy box */}
        <div className="lg:sticky lg:top-24 lg:self-start">
          {p.collection && <Link href={`/collections/${p.collection.slug}`} className="eyebrow hover:text-foreground">{p.collection.name}</Link>}
          <h1 className="mt-2 text-2xl font-light tracking-tight sm:text-3xl">{p.name}</h1>
          <div className="mt-3 flex items-baseline gap-3">
            <span className="text-xl tabular">{money(shown?.price)}</span>
            {shown?.compareAt && <span className="text-muted-foreground line-through tabular">{money(shown.compareAt)}</span>}
            {shown?.compareAt && <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs text-brand">Save {money(Number(shown.compareAt) - Number(shown.price))}</span>}
          </div>
          {p.ratingCount > 0 && <a href="#reviews" className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Stars n={p.rating} /> {p.rating.toFixed(1)} · {p.ratingCount} reviews</a>}

          <div className="mt-8">
            <div className="mb-3 text-[13px]">Colour: <span className="text-muted-foreground">{color}</span></div>
            <div className="flex flex-wrap gap-2.5">
              {colors.map((c) => {
                const out = p.variants.filter((v) => v.color === c.name).every((v) => v.stock === 'out');
                return <button key={c.name} onClick={() => { setColor(c.name); setSize(null); setImgIdx(0); }} title={c.name} aria-label={`${c.name}${out ? ' (sold out)' : ''}`} aria-pressed={color === c.name} className={cn('relative h-9 w-9 rounded-full ring-1 ring-border ring-offset-2 ring-offset-background transition-all', color === c.name && 'ring-2 ring-foreground', out && 'opacity-40')} style={{ background: c.hex ?? '#ccc' }}>{out && <span className="absolute inset-0 m-auto h-px w-8 rotate-45 bg-foreground/60" />}</button>;
              })}
            </div>
          </div>

          <div className="mt-7">
            <div className="mb-3 flex items-center justify-between text-[13px]">
              <span>Size{variant && <span className="text-muted-foreground">: {variant.size}</span>}</span>
              {p.sizeGuide && <button onClick={() => setGuide(true)} className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:underline"><Ruler className="h-3.5 w-3.5" /> Size guide</button>}
            </div>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
              {sizes.map((v) => (
                <button key={v.id} onClick={() => setSize(v.size)} disabled={v.stock === 'out' && false} aria-pressed={size === v.size} className={cn('relative h-11 rounded-md border text-[13px] transition-colors', size === v.size ? 'border-foreground bg-foreground text-background' : 'hover:border-foreground/40', v.stock === 'out' && 'text-muted-foreground line-through decoration-1')}>{v.size}</button>
              ))}
            </div>
            <div className="mt-3 h-5 text-xs" aria-live="polite">
              {variant?.stock === 'low' && <span className="text-warning">Only {variant.left} left — order soon</span>}
              {variant?.stock === 'in' && <span className="inline-flex items-center gap-1 text-success"><Check className="h-3.5 w-3.5" /> In stock</span>}
              {variant?.stock === 'out' && <span className="text-danger">Sold out in this size</span>}
            </div>
          </div>

          <div className="mt-4 flex gap-3">
            {variant?.stock === 'out' ? (
              <Button size="lg" variant="outline" className="flex-1 rounded-full" onClick={() => setNotify(true)}><Bell /> Notify me when available</Button>
            ) : (
              <>
                <div className="flex h-11 items-center rounded-full border">
                  <button className="px-3" onClick={() => setQty(Math.max(1, qty - 1))} aria-label="Decrease quantity"><Minus className="h-4 w-4" /></button>
                  <span className="w-6 text-center text-sm tabular">{qty}</span>
                  <button className="px-3" onClick={() => setQty(Math.min(variant?.left ?? 10, qty + 1))} aria-label="Increase quantity"><Plus className="h-4 w-4" /></button>
                </div>
                <Button size="lg" className="flex-1 rounded-full" loading={add.isPending} onClick={addToBag}>{variant ? 'Add to bag' : 'Select a size'}</Button>
              </>
            )}
            <WishButton productId={p.id} />
          </div>

          <div className="mt-6 flex items-start gap-3 rounded-xl border p-4 text-[13px]"><Truck className="mt-0.5 h-4 w-4 shrink-0 text-brand" /><div><div>Delivery across Bangladesh · Cash on delivery</div><div className="text-muted-foreground">Inside Dhaka 1–2 days, outside Dhaka 3–5 days. Easy returns within 7 days.</div></div></div>

          <div className="mt-8 space-y-5 text-[14px] leading-relaxed">
            <p className="whitespace-pre-line text-muted-foreground">{p.description}</p>
            <dl className="grid grid-cols-[110px_1fr] gap-y-2 border-t pt-5 text-[13px]">
              {p.fabric && <><dt className="text-muted-foreground">Fabric</dt><dd>{p.fabric}</dd></>}
              {p.careInstructions && <><dt className="text-muted-foreground">Care</dt><dd>{p.careInstructions}</dd></>}
              <dt className="text-muted-foreground">SKU</dt><dd className="font-mono text-xs">{variant?.sku ?? shown?.sku}</dd>
            </dl>
          </div>
        </div>
      </div>

      <Reviews p={p} />

      {p.related.length > 0 && (
        <section className="mt-20">
          <h2 className="mb-7 text-xl font-light tracking-tight">You may also like</h2>
          <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-4">{p.related.map((r) => <ProductCard key={r.id} p={r} />)}</div>
        </section>
      )}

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

function Stars({ n }: { n: number }) {
  return <span className="inline-flex text-brand">{Array.from({ length: 5 }).map((_, i) => <Star key={i} className={cn('h-3.5 w-3.5', i < Math.round(n) ? 'fill-current' : 'opacity-30')} />)}</span>;
}

function WishButton({ productId }: { productId: string }) {
  const me = useMe();
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ['wishlist'], queryFn: () => api<Array<{ productId: string }>>('/account/wishlist'), enabled: me.data?.type === 'CUSTOMER' && !!me.data.customerId });
  const on = list.data?.some((w) => w.productId === productId);
  const m = useMutation({ mutationFn: () => (on ? api(`/account/wishlist/${productId}`, { method: 'DELETE' }) : api('/account/wishlist', { body: { productId } })), onSuccess: () => qc.invalidateQueries({ queryKey: ['wishlist'] }), onError: (e) => toast.error(errorMessage(e)) });
  return (
    <button onClick={() => (me.data?.type === 'CUSTOMER' ? m.mutate() : (window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`))} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border hover:bg-accent" aria-label={on ? 'Remove from wishlist' : 'Save to wishlist'} aria-pressed={on}>
      <Heart className={cn('h-4 w-4', on && 'fill-danger text-danger')} />
    </button>
  );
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
    <section id="reviews" className="mt-20 border-t pt-12">
      <div className="mb-8 flex items-end justify-between">
        <div><h2 className="text-xl font-light tracking-tight">Reviews</h2>{p.ratingCount > 0 && <div className="mt-1 flex items-center gap-2 text-sm text-muted-foreground"><Stars n={p.rating} />{p.rating.toFixed(1)} out of 5 · {p.ratingCount} reviews</div>}</div>
        {me.data?.type === 'CUSTOMER' && <Button variant="outline" size="sm" className="rounded-full" onClick={() => setOpen(true)}>Write a review</Button>}
      </div>
      {p.reviews.length === 0 ? <p className="text-sm text-muted-foreground">No reviews yet. Reviews come only from verified buyers.</p> : (
        <div className="grid gap-8 md:grid-cols-2">
          {p.reviews.map((rv) => (
            <article key={rv.id} className="border-b pb-6">
              <div className="flex items-center gap-2"><Stars n={rv.rating} />{rv.verified && <span className="text-[11px] text-success">Verified buyer</span>}</div>
              {rv.title && <h3 className="mt-2 text-sm font-medium">{rv.title}</h3>}
              {rv.body && <p className="mt-1 text-sm text-muted-foreground">{rv.body}</p>}
              <div className="mt-2 text-xs text-muted-foreground">{rv.author} · {date(rv.createdAt)}</div>
            </article>
          ))}
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Write a review" description="Only customers who received this product can review it.">
          <div className="space-y-4">
            <div className="flex gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} onClick={() => setR({ ...r, rating: n })} aria-label={`${n} stars`}><Star className={cn('h-6 w-6 text-brand', n <= r.rating && 'fill-current')} /></button>)}</div>
            <Input placeholder="Title" value={r.title} onChange={(e) => setR({ ...r, title: e.target.value })} />
            <textarea className="min-h-[100px] w-full rounded-md border bg-card p-3 text-sm" placeholder="How was the fit, fabric and quality?" value={r.body} onChange={(e) => setR({ ...r, body: e.target.value })} />
            <Button className="w-full" loading={m.isPending} onClick={() => m.mutate()}>Submit review</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
