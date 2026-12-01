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
    <div className="container py-10">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div><div className="eyebrow">Hi, {me.data?.name?.split(' ')[0] ?? '…'}</div><h1 className="mt-1 text-3xl font-light tracking-tight">{title}</h1></div>
        <button onClick={() => logout('/')} className="text-sm text-muted-foreground hover:text-foreground">Sign out</button>
      </div>
      <div className="grid gap-10 md:grid-cols-[180px_1fr]">
        <nav className="no-scrollbar flex gap-1 overflow-x-auto md:flex-col">
          {LINKS.map((l) => <Link key={l.href} href={l.href} className={cn('shrink-0 rounded-md px-3 py-2 text-sm', (l.href === '/account' ? p === l.href : p.startsWith(l.href)) ? 'bg-accent font-medium' : 'text-muted-foreground hover:text-foreground')}>{l.label}</Link>)}
        </nav>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
