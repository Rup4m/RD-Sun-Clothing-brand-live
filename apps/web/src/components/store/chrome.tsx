'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { ArrowRight, ChevronDown, Heart, Menu, Minus, Moon, Plus, Search, ShoppingBag, Sun, User, X } from 'lucide-react';
import { Logo, LogoMark } from '@/components/brand/logo';
import { Sheet } from '@/components/ui/overlay';
import { Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { cn, money } from '@/lib/utils';
import { CART_OPEN_EVENT, useCart, useCartActions, useStoreConfig } from './cart';
import { ImageFallback } from './product-card';
import { AUTHOR } from '@/lib/author';
import { WHATSAPP, WhatsAppIcon, whatsappLink } from './whatsapp';

type Cat = { id: string; name: string; slug: string; imageUrl: string | null; parentId: string | null; _count?: { products: number } };
type Col = { id: string; name: string; slug: string; imageUrl: string | null };

const SHOP_LINKS: Array<[string, string]> = [
  ['/new-arrivals', 'New arrivals'],
  ['/best-sellers', 'Bestsellers'],
  ['/shop', 'Shop all'],
  ['/shop?gender=MEN', 'Men'],
  ['/shop?gender=WOMEN', 'Women'],
  ['/shop?onSale=true', 'Sale'],
];

function useNavData() {
  const cats = useQuery({ queryKey: ['nav-categories'], queryFn: () => api<Cat[]>('/store/categories'), staleTime: 5 * 60_000 });
  const cols = useQuery({ queryKey: ['nav-collections'], queryFn: () => api<Col[]>('/store/collections'), staleTime: 5 * 60_000 });
  return { cats: (cats.data ?? []).filter((c) => !c.parentId), cols: cols.data ?? [], loading: cats.isPending };
}

export function StoreHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const cart = useCart();
  const me = useMe();
  const cfg = useStoreConfig();
  const nav = useNavData();
  const { resolvedTheme, setTheme } = useTheme();
  const [menu, setMenu] = useState(false);
  const [bag, setBag] = useState(false);
  const [mega, setMega] = useState<'shop' | 'collections' | null>(null);
  const [search, setSearch] = useState(false);
  const [q, setQ] = useState('');
  const [scrolled, setScrolled] = useState(false);
  const [mounted, setMounted] = useState(false); // theme & cart count are client-only — avoid hydration mismatch
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  useEffect(() => {
    const open = () => setBag(true);
    window.addEventListener(CART_OPEN_EVENT, open);
    return () => window.removeEventListener(CART_OPEN_EVENT, open);
  }, []);
  useEffect(() => { setMega(null); setMenu(false); setBag(false); }, [pathname]);
  useEffect(() => {
    if (!search) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSearch(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [search]);
  const suggest = useQuery({ queryKey: ['suggest', q], queryFn: () => api<Array<{ name: string; slug: string; image: string | null }>>(`/store/suggest?q=${encodeURIComponent(q)}`), enabled: q.trim().length >= 2 });
  const count = mounted ? cart.data?.count ?? 0 : 0;
  const account = mounted && me.data?.type === 'CUSTOMER' ? '/account' : '/login';

  const openMega = (k: 'shop' | 'collections') => { if (closeTimer.current) clearTimeout(closeTimer.current); setMega(k); };
  const closeMega = () => { closeTimer.current = setTimeout(() => setMega(null), 120); };
  const isActive = (href: string) => pathname === href || (href !== '/' && pathname.startsWith(href.split('?')[0]) && href.split('?')[0] !== '/shop');

  const iconBtn = 'grid h-10 w-10 place-items-center transition-opacity hover:opacity-60';
  return (
    <>
      {cfg.data?.brand.announcement && (
        <div className="bg-[#111] px-4 py-2 text-center text-[11px] font-medium uppercase tracking-[0.16em] text-white">{cfg.data.brand.announcement}</div>
      )}
      <header
        className={cn('sticky top-0 z-40 border-b transition-[background,border-color] duration-300', scrolled || mega ? 'border-border bg-background' : 'border-transparent bg-background')}
        onMouseLeave={closeMega}
      >
        <div className="container grid h-16 grid-cols-[1fr_auto_1fr] items-center">
          {/* Left — desktop nav / mobile menu + search */}
          <div className="flex items-center">
            <button className={cn(iconBtn, '-ml-2.5 lg:hidden')} onClick={() => setMenu(true)} aria-label="Open menu"><Menu className="h-5 w-5" /></button>
            <button className={cn(iconBtn, 'lg:hidden')} onClick={() => setSearch(true)} aria-label="Search"><Search className="h-[18px] w-[18px]" /></button>
            <nav className="hidden items-center gap-7 lg:flex" aria-label="Main">
              <button
                className={cn('nav-label flex items-center gap-1 py-6', mega === 'shop' ? 'text-foreground' : 'text-foreground/80 hover:text-foreground')}
                onMouseEnter={() => openMega('shop')}
                onClick={() => setMega(mega === 'shop' ? null : 'shop')}
                aria-expanded={mega === 'shop'}
                aria-haspopup="true"
              >Shop <ChevronDown className={cn('h-3 w-3 transition-transform', mega === 'shop' && 'rotate-180')} /></button>
              {[['/new-arrivals', 'New arrivals'], ['/best-sellers', 'Bestsellers']].map(([h, l]) => (
                <Link key={h} href={h} onMouseEnter={() => setMega(null)} className={cn('nav-label link-underline', isActive(h) ? 'text-foreground' : 'text-foreground/80 hover:text-foreground')}>{l}</Link>
              ))}
              {nav.cols.length > 0 && (
                <button
                  className={cn('nav-label flex items-center gap-1 py-6', mega === 'collections' ? 'text-foreground' : 'text-foreground/80 hover:text-foreground')}
                  onMouseEnter={() => openMega('collections')}
                  onClick={() => setMega(mega === 'collections' ? null : 'collections')}
                  aria-expanded={mega === 'collections'}
                  aria-haspopup="true"
                >Collections <ChevronDown className={cn('h-3 w-3 transition-transform', mega === 'collections' && 'rotate-180')} /></button>
              )}
              <Link href="/about" onMouseEnter={() => setMega(null)} className={cn('nav-label link-underline', isActive('/about') ? 'text-foreground' : 'text-foreground/80 hover:text-foreground')}>About</Link>
            </nav>
          </div>

          {/* Centre — logo */}
          <Link href="/" aria-label="RD-Sun home" className="justify-self-center" onMouseEnter={() => setMega(null)}><Logo /></Link>

          {/* Right — actions */}
          <div className="-mr-2.5 flex items-center justify-end">
            <button onClick={() => setSearch(true)} className={cn(iconBtn, 'hidden lg:grid')} aria-label="Search"><Search className="h-[18px] w-[18px]" /></button>
            <button onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')} className={cn(iconBtn, 'hidden sm:grid')} aria-label="Toggle theme">{mounted && resolvedTheme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}</button>
            <Link href="/wishlist" className={cn(iconBtn, 'hidden sm:grid')} aria-label="Wishlist"><Heart className="h-[18px] w-[18px]" /></Link>
            <Link href={account} className={cn(iconBtn, 'hidden sm:grid')} aria-label="Account"><User className="h-[18px] w-[18px]" /></Link>
            <button onClick={() => setBag(true)} className={cn(iconBtn, 'relative')} aria-label={`Bag (${count})`}>
              <ShoppingBag className="h-[18px] w-[18px]" />
              {count > 0 && <span className="absolute right-0.5 top-1 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-foreground px-1 text-[10px] font-semibold text-background">{count}</span>}
            </button>
          </div>
        </div>

        {/* Mega menu */}
        {mega && (
          <div className="absolute inset-x-0 top-full hidden border-b bg-background shadow-[0_24px_40px_-24px_rgb(0_0_0/0.18)] animate-fade-in lg:block" onMouseEnter={() => mega && openMega(mega)} onMouseLeave={closeMega}>
            <div className="container grid grid-cols-12 gap-10 py-10">
              {mega === 'shop' ? (
                <>
                  <div className="col-span-2">
                    <div className="eyebrow mb-5">Shop</div>
                    <ul className="space-y-3">{SHOP_LINKS.map(([h, l]) => <li key={h}><Link href={h} className="text-[14px] link-underline">{l}</Link></li>)}</ul>
                  </div>
                  <div className="col-span-4">
                    <div className="eyebrow mb-5">Categories</div>
                    {nav.loading ? <div className="grid grid-cols-2 gap-3">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-4 w-24" />)}</div> : (
                      <ul className="grid grid-cols-2 gap-x-6 gap-y-3">
                        {nav.cats.map((c) => <li key={c.id}><Link href={`/categories/${c.slug}`} className="text-[14px] link-underline">{c.name}</Link></li>)}
                        <li><Link href="/categories" className="text-[14px] text-muted-foreground link-underline">All categories</Link></li>
                      </ul>
                    )}
                  </div>
                  <div className="col-span-6 grid grid-cols-2 gap-4">
                    {nav.cats.filter((c) => c.imageUrl).slice(0, 2).map((c) => <MegaFeature key={c.id} href={`/categories/${c.slug}`} img={c.imageUrl!} title={c.name} />)}
                  </div>
                </>
              ) : (
                <>
                  <div className="col-span-3">
                    <div className="eyebrow mb-5">Collections</div>
                    <ul className="space-y-3">{nav.cols.map((c) => <li key={c.id}><Link href={`/collections/${c.slug}`} className="text-[14px] link-underline">{c.name}</Link></li>)}</ul>
                  </div>
                  <div className="col-span-9 grid grid-cols-3 gap-4">
                    {nav.cols.filter((c) => c.imageUrl).slice(0, 3).map((c) => <MegaFeature key={c.id} href={`/collections/${c.slug}`} img={c.imageUrl!} title={c.name} />)}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile navigation */}
      <Sheet open={menu} onOpenChange={setMenu} title={<Logo />} side="left" className="w-full max-w-md bg-background">
        <MobileNav cats={nav.cats} cols={nav.cols} account={account} onNavigate={() => setMenu(false)} onTheme={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')} dark={mounted && resolvedTheme === 'dark'} />
      </Sheet>

      {/* Bag drawer */}
      <Sheet open={bag} onOpenChange={setBag} title={<span className="heading">Bag{count ? ` (${count})` : ''}</span>} className="w-full max-w-md bg-background">
        <CartDrawer onNavigate={() => setBag(false)} />
      </Sheet>

      {/* Search overlay */}
      {search && (
        <div className="fixed inset-0 z-50 bg-background animate-fade-in" role="dialog" aria-modal="true" aria-label="Search">
          <div className="container pt-6">
            <div className="flex items-center gap-4 border-b border-foreground pb-4">
              <Search className="h-5 w-5" />
              <form className="flex-1" onSubmit={(e) => { e.preventDefault(); if (q.trim()) { setSearch(false); router.push(`/search?q=${encodeURIComponent(q.trim())}`); } }}>
                <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="SEARCH RD-SUN" className="w-full bg-transparent text-2xl font-semibold uppercase tracking-tight outline-none placeholder:text-muted-foreground/50 sm:text-4xl" aria-label="Search products" />
              </form>
              <button onClick={() => setSearch(false)} className="nav-label flex items-center gap-1.5 hover:opacity-60" aria-label="Close search"><span className="hidden sm:inline">Close</span><X className="h-5 w-5" /></button>
            </div>
            {q.trim().length < 2 ? (
              <div className="mt-8">
                <div className="eyebrow mb-4">Popular</div>
                <div className="flex flex-wrap gap-2">{nav.cats.slice(0, 8).map((c) => <Link key={c.id} href={`/categories/${c.slug}`} onClick={() => setSearch(false)} className="border px-4 py-2 text-[12px] uppercase tracking-[0.1em] transition-colors hover:border-foreground">{c.name}</Link>)}</div>
              </div>
            ) : (
              <ul className="mt-8 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-4 lg:grid-cols-6">
                {suggest.data?.map((s) => (
                  <li key={s.slug}>
                    <Link href={`/products/${s.slug}`} onClick={() => setSearch(false)} className="group block">
                      <div className="photo-grade aspect-[3/4] overflow-hidden bg-muted">{s.image ? <img src={s.image} alt="" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" /> : <ImageFallback name={s.name} />}</div>
                      <div className="mt-2.5 text-[12px] font-medium uppercase tracking-[0.06em]">{s.name}</div>
                    </Link>
                  </li>
                ))}
                {suggest.data?.length === 0 && <li className="col-span-full text-sm text-muted-foreground">No products match “{q}”. Press Enter to search everything.</li>}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function MegaFeature({ href, img, title }: { href: string; img: string; title: string }) {
  return (
    <Link href={href} className="photo-grade group relative block aspect-[4/5] overflow-hidden bg-muted">
      <img src={img} alt="" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent" />
      <div className="absolute inset-x-4 bottom-4 flex items-center justify-between text-white">
        <span className="text-[13px] font-semibold uppercase tracking-[0.12em]">{title}</span>
        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
      </div>
    </Link>
  );
}

function MobileNav({ cats, cols, account, onNavigate, onTheme, dark }: { cats: Cat[]; cols: Col[]; account: string; onNavigate: () => void; onTheme: () => void; dark: boolean }) {
  const [open, setOpen] = useState<'shop' | 'collections' | null>('shop');
  const row = 'flex w-full items-center justify-between border-b py-4 text-[15px] font-semibold uppercase tracking-[0.08em]';
  return (
    <div className="flex h-full flex-col">
      <nav className="flex-1 px-5" aria-label="Mobile">
        <button className={row} onClick={() => setOpen(open === 'shop' ? null : 'shop')} aria-expanded={open === 'shop'}>Shop {open === 'shop' ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}</button>
        {open === 'shop' && (
          <ul className="grid grid-cols-2 gap-x-4 gap-y-3 border-b py-4 text-[14px] animate-fade-in">
            {SHOP_LINKS.map(([h, l]) => <li key={h}><Link href={h} onClick={onNavigate}>{l}</Link></li>)}
            {cats.map((c) => <li key={c.id}><Link href={`/categories/${c.slug}`} onClick={onNavigate} className="text-muted-foreground">{c.name}</Link></li>)}
          </ul>
        )}
        {cols.length > 0 && (
          <>
            <button className={row} onClick={() => setOpen(open === 'collections' ? null : 'collections')} aria-expanded={open === 'collections'}>Collections {open === 'collections' ? <Minus className="h-4 w-4" /> : <Plus className="h-4 w-4" />}</button>
            {open === 'collections' && <ul className="space-y-3 border-b py-4 text-[14px] animate-fade-in">{cols.map((c) => <li key={c.id}><Link href={`/collections/${c.slug}`} onClick={onNavigate}>{c.name}</Link></li>)}</ul>}
          </>
        )}
        <Link href="/new-arrivals" onClick={onNavigate} className={row}>New arrivals</Link>
        <Link href="/best-sellers" onClick={onNavigate} className={row}>Bestsellers</Link>
        <Link href="/about" onClick={onNavigate} className={row}>About</Link>
        <Link href="/track" onClick={onNavigate} className="block py-4 text-[13px] text-muted-foreground">Track your order</Link>
      </nav>
      <div className="grid grid-cols-4 border-t">
        {[
          { href: account, icon: User, label: 'Account' },
          { href: '/wishlist', icon: Heart, label: 'Wishlist' },
          { href: '/cart', icon: ShoppingBag, label: 'Bag' },
        ].map(({ href, icon: I, label }) => (
          <Link key={label} href={href} onClick={onNavigate} className="flex flex-col items-center gap-1.5 border-r py-4 text-[10px] uppercase tracking-[0.12em]"><I className="h-5 w-5" />{label}</Link>
        ))}
        <button onClick={onTheme} className="flex flex-col items-center gap-1.5 py-4 text-[10px] uppercase tracking-[0.12em]">{dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}Theme</button>
      </div>
    </div>
  );
}

function CartDrawer({ onNavigate }: { onNavigate: () => void }) {
  const cart = useCart();
  const { qty, remove } = useCartActions();
  const c = cart.data;
  if (cart.isPending) return <div className="space-y-4 p-5">{[0, 1, 2].map((i) => <div key={i} className="flex gap-4"><Skeleton className="h-28 w-20 rounded-none" /><div className="flex-1 space-y-2"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/3" /></div></div>)}</div>;
  if (!c || c.items.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-8 text-center">
        <ShoppingBag className="h-8 w-8 text-muted-foreground" strokeWidth={1.5} />
        <p className="heading mt-5">Your bag is empty</p>
        <p className="mt-2 text-sm text-muted-foreground">Find something you love.</p>
        <Link href="/new-arrivals" onClick={onNavigate} className="btn-solid mt-8 w-full">Shop new arrivals</Link>
      </div>
    );
  }
  const blocked = c.items.some((i) => !i.purchasable);
  const discount = Number(c.itemDiscount) + Number(c.couponDiscount);
  return (
    <div className="flex h-full flex-col">
      <ul className="flex-1 divide-y overflow-y-auto px-5">
        {c.items.map((i) => (
          <li key={i.id} className={cn('flex gap-4 py-5', !i.purchasable && 'opacity-80')}>
            <Link href={`/products/${i.slug}`} onClick={onNavigate} className="photo-grade h-28 w-[84px] shrink-0 overflow-hidden bg-muted">{i.image ? <img src={i.image} alt="" className="h-full w-full object-cover" /> : <ImageFallback name="" />}</Link>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex justify-between gap-3">
                <Link href={`/products/${i.slug}`} onClick={onNavigate} className="text-[12px] font-semibold uppercase leading-snug tracking-[0.06em] hover:opacity-70">{i.name}</Link>
                <span className="shrink-0 text-[13px] tabular">{money(i.lineTotal)}</span>
              </div>
              <div className="mt-1 text-[12px] text-muted-foreground">{i.color} · {i.size}</div>
              {i.issue && <div className="mt-1.5 text-xs text-danger">{i.issue}</div>}
              <div className="mt-auto flex items-center justify-between pt-3">
                <div className="flex h-8 items-center border">
                  <button className="grid h-full w-8 place-items-center disabled:opacity-40" disabled={qty.isPending} onClick={() => qty.mutate({ id: i.id, quantity: i.quantity - 1 })} aria-label="Decrease quantity"><Minus className="h-3 w-3" /></button>
                  <span className="w-6 text-center text-[13px] tabular">{i.quantity}</span>
                  <button className="grid h-full w-8 place-items-center disabled:opacity-40" disabled={qty.isPending || i.quantity >= i.available} onClick={() => qty.mutate({ id: i.id, quantity: i.quantity + 1 })} aria-label="Increase quantity"><Plus className="h-3 w-3" /></button>
                </div>
                <button onClick={() => remove.mutate(i.id)} className="text-[11px] uppercase tracking-[0.1em] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">Remove</button>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <div className="border-t p-5">
        <div className="space-y-1.5 text-[13px]">
          <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular">{money(c.subtotal)}</span></div>
          {discount > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Discounts{c.couponCode ? ` (${c.couponCode})` : ''}</span><span className="tabular">−{money(discount)}</span></div>}
          <div className="flex justify-between text-muted-foreground"><span>Delivery</span><span>Calculated at checkout</span></div>
        </div>
        {blocked ? (
          <Link href="/cart" onClick={onNavigate} className="btn-line mt-5 w-full">Review bag to continue</Link>
        ) : (
          <Link href="/checkout" onClick={onNavigate} className="btn-solid mt-5 w-full">Checkout · {money(Number(c.subtotal) - discount)}</Link>
        )}
        <Link href="/cart" onClick={onNavigate} className="mt-3 block text-center text-[11px] uppercase tracking-[0.14em] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">View bag & apply coupon</Link>
      </div>
    </div>
  );
}

export function StoreFooter() {
  const cfg = useStoreConfig();
  const nav = useNavData();
  const b = cfg.data?.brand;
  const methods = cfg.data?.paymentMethods.filter((m) => m.enabled).map((m) => m.label);
  const col = (title: string, links: Array<[string, string]>) => (
    <div>
      <div className="heading mb-5 text-white">{title}</div>
      <ul className="space-y-3 text-[13px]">{links.map(([h, l]) => <li key={h + l}><Link href={h} className="text-white/60 transition-colors hover:text-white">{l}</Link></li>)}</ul>
    </div>
  );
  return (
    <footer className="mt-28 bg-[#111] text-white">
      <div className="container grid gap-12 py-16 sm:grid-cols-2 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <Logo className="text-white" />
          <p className="mt-5 max-w-xs text-[13px] leading-relaxed text-white/60">{b?.tagline ?? 'Wear the light.'} Considered everyday clothing, designed and made in Bangladesh.</p>
          {(b?.facebook || b?.instagram) && (
            <div className="mt-6 flex gap-2">
              {b?.instagram && <a href={b.instagram} target="_blank" rel="noopener noreferrer" className="border border-white/20 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition-colors hover:border-white">Instagram</a>}
              {b?.facebook && <a href={b.facebook} target="_blank" rel="noopener noreferrer" className="border border-white/20 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition-colors hover:border-white">Facebook</a>}
            </div>
          )}
        </div>
        <div className="lg:col-span-2">{col('Shop', [['/new-arrivals', 'New arrivals'], ['/best-sellers', 'Bestsellers'], ['/shop', 'Shop all'], ...nav.cats.slice(0, 4).map((c) => [`/categories/${c.slug}`, c.name] as [string, string])])}</div>
        <div className="lg:col-span-2">{col('Customer service', [['/track', 'Track your order'], ['/account/returns', 'Shipping & returns'], ['/account', 'My account'], ['/contact', 'Contact us']])}</div>
        <div className="lg:col-span-2">{col('About', [['/about', 'About RD-Sun'], ['/privacy', 'Privacy policy'], ['/terms', 'Terms & conditions']])}</div>
        <div className="lg:col-span-2">
          <div className="heading mb-5 text-white">Contact</div>
          <div className="space-y-3 text-[13px] text-white/60"><a href={whatsappLink('Hi RD-Sun! I have a question.')} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-white transition-opacity hover:opacity-70"><WhatsAppIcon className="h-4 w-4 text-[#25D366]" /> WhatsApp {WHATSAPP.display}</a>{b?.supportPhone && <div>{b.supportPhone}</div>}{b?.supportEmail && <div className="break-all">{b.supportEmail}</div>}{b?.address && <div>{b.address}</div>}</div>
        </div>
      </div>
      <div className="container overflow-hidden" aria-hidden>
        <div className="select-none whitespace-nowrap text-center text-[19vw] font-semibold leading-[0.8] tracking-[-0.06em] text-white/[0.06] lg:text-[17vw]">RD—SUN</div>
      </div>
      <div className="border-t border-white/10">
        <div className="container flex flex-col items-center justify-between gap-3 py-6 text-[11px] uppercase tracking-[0.12em] text-white/50 sm:flex-row">
          <span className="flex flex-col items-center gap-1.5 sm:items-start">
            <span className="flex items-center gap-2"><LogoMark className="h-4 w-4" /> © {new Date().getFullYear()} {b?.name ?? 'RD-Sun'}. All rights reserved.</span>
            <span className="normal-case tracking-[0.04em] text-white/40">Designed &amp; developed by <a href={AUTHOR.url} target="_blank" rel="noopener noreferrer" className="text-white/70 underline-offset-4 hover:text-white hover:underline">{AUTHOR.name}</a></span>
          </span>
          <span>{methods?.length ? methods.join(' · ') : 'Cash on delivery · bKash · Nagad · Cards'}</span>
        </div>
      </div>
    </footer>
  );
}
