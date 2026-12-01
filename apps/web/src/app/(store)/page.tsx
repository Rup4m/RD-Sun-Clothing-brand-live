import Link from 'next/link';
import { ArrowRight, RotateCcw, ShieldCheck, Truck } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { ProductCard, type CardProduct } from '@/components/store/product-card';
import { serverApi } from '@/lib/server-api';

interface Home {
  featured: CardProduct[];
  newArrivals: CardProduct[];
  bestSellers: CardProduct[];
  categories: Array<{ id: string; name: string; slug: string; image: string | null }>;
  collections: Array<{ id: string; name: string; slug: string; description: string | null }>;
}

export const revalidate = 60;

function Row({ title, href, items }: { title: string; href: string; items: CardProduct[] }) {
  if (!items.length) return null;
  return (
    <section className="container mt-20">
      <div className="mb-7 flex items-end justify-between">
        <h2 className="text-xl font-medium tracking-tight sm:text-2xl">{title}</h2>
        <Link href={href} className="group inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">View all <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" /></Link>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-4">{items.slice(0, 4).map((p, i) => <ProductCard key={p.id} p={p} priority={i < 2} />)}</div>
    </section>
  );
}

export default async function HomePage() {
  const home = await serverApi<Home>('/store/home', 60);
  const hero = home?.featured[0] ?? home?.newArrivals[0];
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden border-b">
        <div aria-hidden className="pointer-events-none absolute -right-40 -top-40 h-[560px] w-[560px] rounded-full bg-brand/15 blur-3xl" />
        <div className="container relative grid items-center gap-10 py-16 md:grid-cols-2 md:py-24">
          <div className="animate-fade-in">
            <div className="eyebrow mb-5 flex items-center gap-2"><LogoMark className="h-4 w-4" /> {home?.collections[0]?.name ?? 'New season'}</div>
            <h1 className="text-balance text-4xl font-light leading-[1.05] tracking-tight sm:text-6xl">Wear the light.</h1>
            <p className="mt-5 max-w-md text-[15px] leading-relaxed text-muted-foreground">{home?.collections[0]?.description ?? 'Considered everyday clothing in honest fabrics — cut in Dhaka, made to be worn for years.'}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/new-arrivals" className="inline-flex h-11 items-center rounded-full bg-foreground px-6 text-sm text-background transition-opacity hover:opacity-90">Shop new arrivals</Link>
              <Link href="/shop" className="inline-flex h-11 items-center rounded-full border px-6 text-sm transition-colors hover:bg-accent">Explore all</Link>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-md">
            {hero ? (
              <Link href={`/products/${hero.slug}`} className="block">
                <div className="aspect-[4/5] overflow-hidden rounded-2xl bg-muted shadow-float">
                  {hero.images[0] ? <img src={hero.images[0].url} alt={hero.name} className="h-full w-full object-cover" /> : (
                    <div className="grid h-full w-full place-items-center bg-gradient-to-b from-brand-soft via-subtle to-muted"><LogoMark className="h-24 w-24 opacity-80" /></div>
                  )}
                </div>
                <div className="glass absolute -bottom-5 left-5 right-5 flex items-center justify-between rounded-xl border px-4 py-3 shadow-float">
                  <div><div className="text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Featured</div><div className="text-sm font-medium">{hero.name}</div></div>
                  <ArrowRight className="h-4 w-4" />
                </div>
              </Link>
            ) : <div className="aspect-[4/5] rounded-2xl bg-muted" />}
          </div>
        </div>
      </section>

      {/* Categories */}
      {home && home.categories.length > 0 && (
        <section className="container mt-16">
          <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2">
            {home.categories.map((c) => (
              <Link key={c.id} href={`/categories/${c.slug}`} className="group w-36 shrink-0 sm:w-44">
                <div className="aspect-square overflow-hidden rounded-xl bg-muted">{c.image ? <img src={c.image} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" loading="lazy" /> : <div className="grid h-full place-items-center"><LogoMark className="h-8 w-8 opacity-50" /></div>}</div>
                <div className="mt-2.5 text-[13px] tracking-wide">{c.name}</div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <Row title="New arrivals" href="/new-arrivals" items={home?.newArrivals ?? []} />
      <Row title="Best sellers" href="/best-sellers" items={home?.bestSellers ?? []} />
      <Row title="Featured" href="/shop" items={(home?.featured ?? []).slice(1)} />

      {!home && <p className="container mt-16 text-center text-sm text-muted-foreground">The store is warming up — please refresh in a moment.</p>}

      {/* Promise */}
      <section className="container mt-24">
        <div className="grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-3">
          {[[Truck, 'Delivery across Bangladesh', 'Inside Dhaka in 1–2 days. Cash on delivery available.'], [RotateCcw, 'Easy returns & exchanges', 'Changed your mind or wrong size? Request it from your account.'], [ShieldCheck, 'Secure payments', 'bKash, Nagad and cards — verified directly with the gateway.']].map(([Icon, t, d]) => {
            const I = Icon as typeof Truck;
            return <div key={t as string} className="bg-background p-7"><I className="h-5 w-5 text-brand" /><div className="mt-4 text-sm font-medium">{t as string}</div><p className="mt-1 text-[13px] text-muted-foreground">{d as string}</p></div>;
          })}
        </div>
      </section>
    </>
  );
}
