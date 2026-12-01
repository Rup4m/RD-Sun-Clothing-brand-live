'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLogout, useMe } from '@/lib/auth';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/account', label: 'Profile' },
  { href: '/account/orders', label: 'Orders' },
  { href: '/account/returns', label: 'Returns' },
  { href: '/wishlist', label: 'Wishlist' },
];

export function AccountShell({ children, title }: { children: React.ReactNode; title: string }) {
  const p = usePathname();
  const me = useMe();
  const logout = useLogout();
  return (
    <div className="container py-12 sm:py-16">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div><div className="eyebrow">Hi, {me.data?.name?.split(' ')[0] ?? '…'}</div><h1 className="mt-1 display text-4xl sm:text-5xl">{title}</h1></div>
        <button onClick={() => logout('/')} className="nav-label border-b border-foreground pb-0.5 hover:opacity-60">Sign out</button>
      </div>
      <div className="grid gap-10 border-t pt-8 md:grid-cols-[200px_1fr]">
        <nav className="no-scrollbar flex gap-5 overflow-x-auto md:flex-col md:gap-1">
          {LINKS.map((l) => <Link key={l.href} href={l.href} className={cn('shrink-0 border-b-2 px-1 py-2 text-[12px] font-semibold uppercase tracking-[0.12em] md:border-b-0 md:border-l-2 md:px-4', (l.href === '/account' ? p === l.href : p.startsWith(l.href)) ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>{l.label}</Link>)}
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
