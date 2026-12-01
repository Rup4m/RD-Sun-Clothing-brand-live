'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTheme } from 'next-themes';
import { Heart, Menu, Moon, Search, ShoppingBag, Sun, User, X } from 'lucide-react';
import { Logo, LogoMark } from '@/components/brand/logo';
import { Sheet } from '@/components/ui/overlay';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { useCart, useStoreConfig } from './cart';

const NAV = [
  { href: '/new-arrivals', label: 'New' },
  { href: '/shop', label: 'Shop all' },
  { href: '/best-sellers', label: 'Best sellers' },
  { href: '/categories', label: 'Categories' },
];

export function StoreHeader() {
  const pathname = usePathname();
  const router = useRouter();
  const cart = useCart();
  const me = useMe();
  const cfg = useStoreConfig();
  const { resolvedTheme, setTheme } = useTheme();
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  const [q, setQ] = useState('');
  const [scrolled, setScrolled] = useState(false);
  const [mounted, setMounted] = useState(false); // theme is only known on the client — avoid hydration mismatch
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, []);
  const suggest = useQuery({ queryKey: ['suggest', q], queryFn: () => api<Array<{ name: string; slug: string; image: string | null }>>(`/store/suggest?q=${encodeURIComponent(q)}`), enabled: q.trim().length >= 2 });
  const count = mounted ? cart.data?.count ?? 0 : 0;
  const account = mounted && me.data?.type === 'CUSTOMER' ? '/account' : '/login';
  return (
    <>
      {cfg.data?.brand.announcement && <div className="bg-foreground px-4 py-2 text-center text-[12px] tracking-wide text-background">{cfg.data.brand.announcement}</div>}
      <header className={cn('sticky top-0 z-40 border-b transition-colors', scrolled ? 'glass' : 'border-transparent bg-background')}>
        <div className="container flex h-16 items-center gap-6">
          <button className="-ml-1 p-1 md:hidden" onClick={() => setMenu(true)} aria-label="Menu"><Menu className="h-5 w-5" /></button>
          <Link href="/" aria-label="RD-Sun home" className="md:mr-4"><Logo /></Link>
          <nav className="hidden items-center gap-7 md:flex">
            {NAV.map((n) => <Link key={n.href} href={n.href} className={cn('text-[13px] tracking-wide transition-colors hover:text-foreground', pathname.startsWith(n.href) ? 'text-foreground' : 'text-muted-foreground')}>{n.label}</Link>)}
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <button onClick={() => setSearch(true)} className="rounded-full p-2 hover:bg-accent" aria-label="Search"><Search className="h-[18px] w-[18px]" /></button>
            <button onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')} className="hidden rounded-full p-2 hover:bg-accent sm:block" aria-label="Toggle theme">{mounted && resolvedTheme === 'dark' ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}</button>
            <Link href="/wishlist" className="hidden rounded-full p-2 hover:bg-accent sm:block" aria-label="Wishlist"><Heart className="h-[18px] w-[18px]" /></Link>
            <Link href={account} className="rounded-full p-2 hover:bg-accent" aria-label="Account"><User className="h-[18px] w-[18px]" /></Link>
            <Link href="/cart" className="relative rounded-full p-2 hover:bg-accent" aria-label={`Bag (${count})`}>
              <ShoppingBag className="h-[18px] w-[18px]" />
              {count > 0 && <span className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-semibold text-brand-foreground">{count}</span>}
            </Link>
          </div>
        </div>
      </header>
      <Sheet open={menu} onOpenChange={setMenu} title={<Logo />} side="left">
        <nav className="flex flex-col p-5 text-lg">
          {NAV.map((n) => <Link key={n.href} href={n.href} onClick={() => setMenu(false)} className="border-b py-3">{n.label}</Link>)}
          <Link href="/wishlist" onClick={() => setMenu(false)} className="border-b py-3">Wishlist</Link>
          <Link href="/track" onClick={() => setMenu(false)} className="border-b py-3">Track order</Link>
          <Link href={account} onClick={() => setMenu(false)} className="py-3">Account</Link>
        </nav>
      </Sheet>
      {search && (
        <div className="fixed inset-0 z-50 bg-background/95 backdrop-blur-sm animate-fade-in">
          <div className="container pt-6">
            <div className="flex items-center gap-3 border-b pb-3">
              <Search className="h-5 w-5 text-muted-foreground" />
              <form className="flex-1" onSubmit={(e) => { e.preventDefault(); if (q.trim()) { setSearch(false); router.push(`/search?q=${encodeURIComponent(q.trim())}`); } }}>
                <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search RD-Sun" className="w-full bg-transparent text-2xl font-light outline-none placeholder:text-muted-foreground/60" aria-label="Search products" />
              </form>
              <button onClick={() => setSearch(false)} aria-label="Close search"><X className="h-5 w-5" /></button>
            </div>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {suggest.data?.map((s) => (
                <li key={s.slug}><Link href={`/products/${s.slug}`} onClick={() => setSearch(false)} className="flex items-center gap-3 rounded-lg p-2 hover:bg-accent"><div className="h-14 w-11 overflow-hidden rounded bg-muted">{s.image && <img src={s.image} alt="" className="h-full w-full object-cover" />}</div><span>{s.name}</span></Link></li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

export function StoreFooter() {
  const cfg = useStoreConfig();
  const b = cfg.data?.brand;
  return (
    <footer className="mt-24 border-t">
      <div className="container grid gap-10 py-14 md:grid-cols-4">
        <div className="md:col-span-2">
          <Logo />
          <p className="mt-4 max-w-sm text-sm text-muted-foreground">{b?.tagline ?? 'Wear the light.'} Considered everyday clothing, designed and made in Bangladesh.</p>
          <div className="mt-4 space-y-1 text-sm text-muted-foreground">{b?.supportPhone && <div>{b.supportPhone}</div>}{b?.supportEmail && <div>{b.supportEmail}</div>}{b?.address && <div>{b.address}</div>}</div>
        </div>
        <div>
          <div className="eyebrow mb-3">Shop</div>
          <ul className="space-y-2 text-sm">{[['/new-arrivals', 'New arrivals'], ['/best-sellers', 'Best sellers'], ['/shop', 'Shop all'], ['/categories', 'Categories']].map(([h, l]) => <li key={h}><Link href={h} className="text-muted-foreground hover:text-foreground">{l}</Link></li>)}</ul>
        </div>
        <div>
          <div className="eyebrow mb-3">Help</div>
          <ul className="space-y-2 text-sm">{[['/track', 'Track your order'], ['/account/returns', 'Returns & exchanges'], ['/contact', 'Contact us'], ['/about', 'About RD-Sun'], ['/privacy', 'Privacy policy'], ['/terms', 'Terms & conditions']].map(([h, l]) => <li key={h}><Link href={h} className="text-muted-foreground hover:text-foreground">{l}</Link></li>)}</ul>
        </div>
      </div>
      <div className="border-t">
        <div className="container flex flex-col items-center justify-between gap-3 py-5 text-xs text-muted-foreground sm:flex-row">
          <span className="flex items-center gap-2"><LogoMark className="h-4 w-4" /> © {new Date().getFullYear()} {b?.name ?? 'RD-Sun'}. All rights reserved.</span>
          <span>Cash on delivery · bKash · Nagad · Cards</span>
        </div>
      </div>
    </footer>
  );
}
