import Link from 'next/link';
import { ArrowRight, RotateCcw, ShieldCheck, Truck } from 'lucide-react';
import { LogoMark } from '@/components/brand/logo';
import { ImageFallback, ProductCard, productGrid, type CardProduct } from '@/components/store/product-card';
import { serverApi } from '@/lib/server-api';

interface Home {
  featured: CardProduct[];
  newArrivals: CardProduct[];
  bestSellers: CardProduct[];
  categories: Array<{ id: string; name: string; slug: string; image: string | null }>;
  collections: Array<{ id: string; name: string; slug: string; description: string | null; imageUrl?: string | null }>;
}

export const revalidate = 60;

const BRAND_LINE = 'Considered everyday clothing in honest fabrics — cut in Dhaka, made to be worn for years.';

/** Distinct product photos, in order, for editorial panels. */
function pickImages(lists: CardProduct[][], n: number, skip = new Set<string>()) {
  const out: Array<{ url: string; name: string; slug: string }> = [];
  for (const list of lists) for (const p of list) {
    if (out.length >= n) return out;
    if (!p.images[0] || skip.has(p.id) || out.some((o) => o.slug === p.slug)) continue;
    skip.add(p.id);
    out.push({ url: p.images[0].url, name: p.name, slug: p.slug });
  }
  return out;
}

function SectionHead({ eyebrow, title, href, cta = 'View all' }: { eyebrow?: string; title: string; href?: string; cta?: string }) {
  return (
    <div className="mb-8 flex items-end justify-between gap-6">
      <div>
        {eyebrow && <div className="eyebrow mb-2">{eyebrow}</div>}
        <h2 className="display text-3xl sm:text-4xl">{title}</h2>
      </div>
      {href && <Link href={href} className="nav-label link-underline shrink-0">{cta}</Link>}
    </div>
  );
}

function Grid({ eyebrow, title, href, items }: { eyebrow?: string; title: string; href: string; items: CardProduct[] }) {
  if (!items.length) return null;
  return (
    <section className="container mt-24 sm:mt-32">
      <SectionHead eyebrow={eyebrow} title={title} href={href} />
      <div className={productGrid}>{items.slice(0, 8).map((p, i) => <ProductCard key={p.id} p={p} priority={i < 2} />)}</div>
    </section>
  );
}

function Editorial({ href, img, title, sub, tall }: { href: string; img?: string | null; title: string; sub: string; tall?: boolean }) {
  return (
    <Link href={href} className="group relative block overflow-hidden bg-subtle">
      <div className={tall ? 'aspect-[3/4] sm:aspect-[4/5]' : 'aspect-[4/5]'}>
        {img ? <img src={img} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-[1200ms] ease-out group-hover:scale-[1.04]" /> : <ImageFallback name={title} />}
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/0 to-black/0" />
      <div className="absolute inset-x-5 bottom-5 text-white sm:inset-x-8 sm:bottom-8">
        <div className="text-[11px] font-medium uppercase tracking-[0.16em] opacity-80">{sub}</div>
        <div className="display mt-2 text-3xl sm:text-5xl">{title}</div>
        <span className="mt-4 inline-flex items-center gap-2 border-b border-white/70 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.16em]">Shop now <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" /></span>
      </div>
    </Link>
  );
}

export default async function HomePage() {
  const home = await serverApi<Home>('/store/home', 60);
  const used = new Set<string>();
  const heroImgs = home ? pickImages([home.featured, home.newArrivals, home.bestSellers], 3, used) : [];
  const campaign = home?.collections[0];
  // Category tile image, else a photo of any product in a matching category.
  const taken = new Set([home?.newArrivals[0]?.images[0]?.url, home?.bestSellers[0]?.images[0]?.url ?? home?.featured[0]?.images[0]?.url]);
  const catImg = (re: RegExp) =>
    home?.categories.find((c) => re.test(c.name) && c.image && !taken.has(c.image))?.image ??
    [...(home?.newArrivals ?? []), ...(home?.bestSellers ?? []), ...(home?.featured ?? [])].find((p) => p.category && re.test(p.category.name) && p.images[0] && !taken.has(p.images[0].url))?.images[0]?.url ??
    null;
  const story = campaign?.imageUrl ?? catImg(/panjabi|shirt/i) ?? pickImages([home?.bestSellers ?? []], 1, used)[0]?.url ?? null;

  return (
    <>
      {/* ── Hero campaign ── */}
      <section className="relative h-[calc(100svh-4rem)] max-h-[920px] min-h-[560px] overflow-hidden bg-[#111] text-white">
        <div className="absolute inset-0 grid grid-cols-1 md:grid-cols-3">
          {heroImgs.length ? heroImgs.map((im, i) => (
            <div key={im.slug} className={i > 0 ? 'hidden overflow-hidden md:block' : 'overflow-hidden'}>
              <img src={im.url} alt="" className="h-full w-full animate-slow-zoom object-cover motion-reduce:animate-none" style={{ animationDelay: `${i * 120}ms` }} fetchPriority={i === 0 ? 'high' : undefined} />
            </div>
          )) : <div className="grid place-items-center md:col-span-3"><LogoMark className="h-24 w-24 opacity-60" /></div>}
        </div>
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-black/20" />
        <div className="container relative flex h-full flex-col justify-end pb-12 sm:pb-16">
          <div className="reveal max-w-3xl">
            <div className="text-[11px] font-medium uppercase tracking-[0.2em] text-white/80">{campaign?.name ?? 'New season'}</div>
            <h1 className="display mt-4 text-[12.5vw] sm:text-7xl lg:text-[8.5rem]">Wear<br />the light</h1>
            <p className="mt-5 max-w-md text-[15px] leading-relaxed text-white/80">{campaign?.description ?? BRAND_LINE}</p>
            <div className="mt-8 grid grid-cols-2 gap-2 sm:flex sm:gap-3">
              <Link href={campaign ? `/collections/${campaign.slug}` : '/new-arrivals'} className="btn-light px-4 sm:px-8">Shop the collection</Link>
              <Link href="/shop" className="inline-flex h-12 items-center justify-center border border-white/70 px-4 sm:px-8 text-[12px] font-semibold uppercase tracking-[0.14em] transition-colors hover:bg-white hover:text-[#111]">Shop all</Link>
            </div>
          </div>
        </div>
      </section>

      {/* ── Service ticker ── */}
      <div className="overflow-hidden border-b bg-background py-3.5">
        <div className="flex w-max animate-marquee gap-12 whitespace-nowrap text-[11px] font-medium uppercase tracking-[0.18em] text-muted-foreground motion-reduce:animate-none">
          {Array.from({ length: 2 }).flatMap((_, k) => ['Delivery across Bangladesh', 'Cash on delivery', 'Easy returns & exchanges', 'bKash · Nagad · Cards', 'Designed & made in Bangladesh', 'Secure checkout'].map((t) => <span key={`${k}-${t}`} className="flex items-center gap-12">{t}<span aria-hidden>✦</span></span>))}
        </div>
      </div>

      {!home && <p className="container mt-16 text-center text-sm text-muted-foreground">The store is warming up — please refresh in a moment.</p>}

      {/* ── Featured collections ── */}
      {home && (
        <section className="mt-1 grid gap-1 md:grid-cols-2">
          <Editorial href="/new-arrivals" img={home.newArrivals[0]?.images[0]?.url} title="New arrivals" sub="Just landed" tall />
          <Editorial href="/best-sellers" img={home.bestSellers[0]?.images[0]?.url ?? home.featured[0]?.images[0]?.url} title="Bestsellers" sub="Most loved" tall />
          <Editorial href="/shop?gender=MEN" img={catImg(/panjabi|shirt|polo/i)} title="Men" sub="Shirts · Panjabi · Denim" />
          <Editorial href="/shop?gender=WOMEN" img={catImg(/dress|kurti/i)} title="Women" sub="Kurtis · Dresses · Tops" />
        </section>
      )}

      <Grid eyebrow="Just landed" title="New arrivals" href="/new-arrivals" items={home?.newArrivals ?? []} />

      {/* ── Campaign storytelling ── */}
      {home && (
        <section className="mt-24 grid bg-[#111] text-white sm:mt-32 md:grid-cols-2">
          <div className="aspect-[4/5] overflow-hidden md:aspect-auto md:min-h-[720px]">
            {story ? <img src={story} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageFallback name="RD-Sun" />}
          </div>
          <div className="flex flex-col justify-center px-6 py-16 sm:px-12 lg:px-20">
            <div className="text-[11px] font-medium uppercase tracking-[0.2em] text-white/60">{campaign?.name ?? 'The RD-Sun edit'}</div>
            <h2 className="display mt-5 text-5xl sm:text-6xl lg:text-7xl">Made for<br />the warm<br />hours</h2>
            <p className="mt-6 max-w-md text-[15px] leading-relaxed text-white/70">{campaign?.description ?? BRAND_LINE}</p>
            <div className="mt-10"><Link href={campaign ? `/collections/${campaign.slug}` : '/shop'} className="btn-light">Explore the collection</Link></div>
          </div>
        </section>
      )}

      <Grid eyebrow="Most loved" title="Bestsellers" href="/best-sellers" items={home?.bestSellers ?? []} />

      {/* ── Categories ── */}
      {home && home.categories.length > 0 && (
        <section className="container mt-24 sm:mt-32">
          <SectionHead eyebrow="Browse" title="Shop by category" href="/categories" cta="All categories" />
          <div className="no-scrollbar -mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-4 sm:gap-5 sm:overflow-visible sm:px-0">
            {home.categories.map((c) => (
              <Link key={c.id} href={`/categories/${c.slug}`} className="group w-[62vw] shrink-0 snap-start sm:w-auto">
                <div className="aspect-[3/4] overflow-hidden bg-subtle">{c.image ? <img src={c.image} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-[900ms] group-hover:scale-[1.04]" /> : <ImageFallback name={c.name} />}</div>
                <div className="mt-3 flex items-center justify-between text-[12px] font-semibold uppercase tracking-[0.1em]">{c.name}<ArrowRight className="h-3.5 w-3.5 -translate-x-1 opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" /></div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {home && <Grid eyebrow="Selected by us" title="Featured" href="/shop" items={home.featured.filter((p) => !home.newArrivals.slice(0, 8).some((n) => n.id === p.id)).slice(0, 4)} />}

      {/* ── Brand identity ── */}
      <section className="container mt-28 border-t pt-24 text-center sm:mt-36">
        <LogoMark className="mx-auto h-12 w-12" />
        <h2 className="display mx-auto mt-8 max-w-4xl text-4xl sm:text-6xl">Calm, warm and made to last beyond a season</h2>
        <p className="mx-auto mt-6 max-w-xl text-[15px] leading-relaxed text-muted-foreground">Good fabric, honest construction and cuts that work in the Bangladeshi climate — without the noise. Every piece is designed, cut and finished in Bangladesh.</p>
        <Link href="/about" className="btn-line mt-10">Our story</Link>
      </section>

      {/* ── Promise ── */}
      <section className="container mt-24">
        <div className="grid border-y sm:grid-cols-3 sm:divide-x">
          {[[Truck, 'Delivery across Bangladesh', 'Inside Dhaka in 1–2 days. Cash on delivery available.'], [RotateCcw, 'Easy returns & exchanges', 'Changed your mind or wrong size? Request it from your account.'], [ShieldCheck, 'Secure payments', 'bKash, Nagad and cards — verified directly with the gateway.']].map(([Icon, t, d]) => {
            const I = Icon as typeof Truck;
            return <div key={t as string} className="flex gap-4 border-b py-8 last:border-b-0 sm:border-b-0 sm:px-8 sm:first:pl-0"><I className="h-5 w-5 shrink-0" strokeWidth={1.5} /><div><div className="heading">{t as string}</div><p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">{d as string}</p></div></div>;
          })}
        </div>
      </section>
    </>
  );
}
