'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { useTheme } from 'next-themes';
import { Bell, ChevronsLeft, LogOut, Menu, Monitor, Moon, Search, Sun, User } from 'lucide-react';
import { Logo, LogoMark } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger, Sheet } from '@/components/ui/overlay';
import { Popover, PopoverContent, PopoverTrigger, Skeleton } from '@/components/ui/primitives';
import { Tooltip } from '@/components/ui/tooltip';
import { api } from '@/lib/api';
import { canAny, useLogout, useMe, type Me } from '@/lib/auth';
import { ago, cn } from '@/lib/utils';
import { NAV, QUICK } from './nav';
import { StatusBadge } from './kit';

function useNav(me: Me | null | undefined) {
  return NAV.map((g) => ({ ...g, items: g.items.filter((i) => !i.perms || canAny(me, ...i.perms)) })).filter((g) => g.items.length);
}

function isActive(pathname: string, href: string, exact?: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(href + '/');
}

function SidebarNav({ me, collapsed, onNavigate }: { me: Me; collapsed: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const groups = useNav(me);
  // Longest matching href wins so /admin/finance/payments doesn't also light up /admin/finance.
  const all = groups.flatMap((g) => g.items);
  const active = all.filter((i) => isActive(pathname, i.href, i.exact)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4 no-scrollbar">
      {groups.map((g) => (
        <div key={g.group}>
          {!collapsed && <div className="mb-1.5 px-2.5 text-[10.5px] font-medium uppercase tracking-[0.16em] text-muted-foreground/70">{g.group}</div>}
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const on = active === i.href;
              const link = (
                <Link href={i.href} onClick={onNavigate} className={cn('flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors', on ? 'bg-card font-medium text-foreground shadow-soft ring-1 ring-border' : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground', collapsed && 'justify-center px-0')}>
                  <i.icon className={cn('h-4 w-4 shrink-0', on && 'text-brand')} />
                  {!collapsed && <span className="truncate">{i.label}</span>}
                </Link>
              );
              return <li key={i.href}>{collapsed ? <Tooltip content={i.label} side="right">{link}</Tooltip> : link}</li>;
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Breadcrumbs() {
  const pathname = usePathname();
  const parts = pathname.split('/').filter(Boolean).slice(1);
  const label = (s: string) => (s.length > 18 && /\d/.test(s) ? 'Details' : s.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase()));
  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground md:flex">
      <Link href="/admin" className="hover:text-foreground">Admin</Link>
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          <span className="text-muted-foreground/50">/</span>
          {i === parts.length - 1 ? <span className="truncate text-foreground">{label(p)}</span> : <Link className="hover:text-foreground" href={'/admin/' + parts.slice(0, i + 1).join('/')}>{label(p)}</Link>}
        </React.Fragment>
      ))}
    </nav>
  );
}

function ThemeToggle() {
  const { theme: t, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const theme = mounted ? t : 'system';
  const next = theme === 'light' ? 'dark' : theme === 'dark' ? 'system' : 'light';
  const Icon = theme === 'light' ? Sun : theme === 'dark' ? Moon : Monitor;
  return (
    <Tooltip content={`Theme: ${theme ?? 'system'}`}>
      <Button variant="ghost" size="icon-sm" onClick={() => setTheme(next)} aria-label="Toggle theme">
        <Icon />
      </Button>
    </Tooltip>
  );
}

interface Notif {
  id: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

function Notifications() {
  const qc = useQueryClient();
  const router = useRouter();
  const count = useQuery({ queryKey: ['notif-count'], queryFn: () => api<{ unread: number }>('/admin/notifications/count'), refetchInterval: 30_000 });
  const [open, setOpen] = React.useState(false);
  const list = useQuery({ queryKey: ['notifications'], queryFn: () => api<Notif[]>('/admin/notifications'), enabled: open });
  const read = useMutation({
    mutationFn: (ids?: string[]) => api('/admin/notifications/read', { body: { ids } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notif-count'] });
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
  const unread = count.data?.unread ?? 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative" aria-label={`Notifications (${unread} unread)`}>
          <Bell />
          {unread > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[9.5px] font-semibold text-brand-foreground">{unread > 99 ? '99+' : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[360px] p-0">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <span className="text-sm font-semibold">Notifications</span>
          {unread > 0 && (
            <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => read.mutate(undefined)}>
              Mark all read
            </button>
          )}
        </div>
        <div className="max-h-[420px] overflow-y-auto">
          {list.isLoading &&
            Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="space-y-2 border-b px-4 py-3">
                <Skeleton className="h-3.5 w-48" />
                <Skeleton className="h-3 w-32" />
              </div>
            ))}
          {list.data?.length === 0 && <p className="px-4 py-10 text-center text-sm text-muted-foreground">You’re all caught up.</p>}
          {list.data?.map((n) => (
            <button
              key={n.id}
              className={cn('block w-full border-b px-4 py-3 text-left transition-colors last:border-0 hover:bg-accent/60', !n.readAt && 'bg-brand-soft/30')}
              onClick={() => {
                if (!n.readAt) read.mutate([n.id]);
                if (n.link) router.push(n.link);
                setOpen(false);
              }}
            >
              <div className="flex items-start gap-2">
                {!n.readAt && <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />}
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-medium">{n.title}</div>
                  {n.body && <div className="line-clamp-2 text-xs text-muted-foreground">{n.body}</div>}
                  <div className="mt-0.5 text-[11px] text-muted-foreground/80">{ago(n.createdAt)}</div>
                </div>
              </div>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

interface SearchResult {
  orders: Array<{ id: string; orderNumber: string; shippingName: string; status: string }>;
  products: Array<{ id: string; name: string; status: string }>;
  customers: Array<{ id: string; name: string; phone: string }>;
}

function CommandPalette({ me, open, setOpen }: { me: Me; open: boolean; setOpen: (v: boolean) => void }) {
  const router = useRouter();
  const [q, setQ] = React.useState('');
  const [deb, setDeb] = React.useState('');
  React.useEffect(() => {
    const t = setTimeout(() => setDeb(q), 200);
    return () => clearTimeout(t);
  }, [q]);
  const res = useQuery({ queryKey: ['cmd', deb], queryFn: () => api<SearchResult>(`/admin/search?q=${encodeURIComponent(deb)}`), enabled: open && deb.length >= 2 && canAny(me, 'orders.read') });
  const go = (href: string) => {
    setOpen(false);
    setQ('');
    router.push(href);
  };
  const nav = useNav(me).flatMap((g) => g.items);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/25 px-4 pt-[12vh] backdrop-blur-[2px] animate-fade-in" onClick={() => setOpen(false)}>
      <Command className="glass-strong w-full max-w-xl overflow-hidden rounded-xl border shadow-float" shouldFilter={!deb || deb.length < 2} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}>
        <div className="flex items-center gap-2 border-b px-4">
          <Search className="h-4 w-4 text-muted-foreground" />
          <Command.Input autoFocus value={q} onValueChange={setQ} placeholder="Search orders, products, customers, or jump to…" className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
          <kbd className="rounded border px-1.5 text-[10px] text-muted-foreground">ESC</kbd>
        </div>
        <Command.List className="max-h-[50vh] overflow-y-auto p-2 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground">
          <Command.Empty className="py-8 text-center text-sm text-muted-foreground">{res.isFetching ? 'Searching…' : 'No results.'}</Command.Empty>
          {res.data && (
            <>
              {res.data.orders.length > 0 && (
                <Command.Group heading="Orders">
                  {res.data.orders.map((o) => (
                    <Item key={o.id} value={`order ${o.orderNumber} ${o.shippingName}`} onSelect={() => go(`/admin/orders/${o.id}`)}>
                      <span className="font-medium tabular">{o.orderNumber}</span>
                      <span className="truncate text-muted-foreground">{o.shippingName}</span>
                      <StatusBadge status={o.status} className="ml-auto" />
                    </Item>
                  ))}
                </Command.Group>
              )}
              {res.data.products.length > 0 && (
                <Command.Group heading="Products">
                  {res.data.products.map((p) => (
                    <Item key={p.id} value={`product ${p.name}`} onSelect={() => go(`/admin/products/${p.id}`)}>
                      {p.name}
                    </Item>
                  ))}
                </Command.Group>
              )}
              {res.data.customers.length > 0 && (
                <Command.Group heading="Customers">
                  {res.data.customers.map((c) => (
                    <Item key={c.id} value={`customer ${c.name} ${c.phone}`} onSelect={() => go(`/admin/customers/${c.id}`)}>
                      {c.name} <span className="text-muted-foreground tabular">{c.phone}</span>
                    </Item>
                  ))}
                </Command.Group>
              )}
            </>
          )}
          <Command.Group heading="Quick actions">
            {QUICK.filter((a) => canAny(me, ...a.perms)).map((a) => (
              <Item key={a.href} value={a.label} onSelect={() => go(a.href)}>
                <a.icon className="h-4 w-4 text-muted-foreground" /> {a.label}
              </Item>
            ))}
          </Command.Group>
          <Command.Group heading="Go to">
            {nav.map((i) => (
              <Item key={i.href} value={`go ${i.label}`} onSelect={() => go(i.href)}>
                <i.icon className="h-4 w-4 text-muted-foreground" /> {i.label}
              </Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command>
    </div>
  );
}

function Item({ children, ...p }: React.ComponentPropsWithoutRef<typeof Command.Item>) {
  return (
    <Command.Item className="flex cursor-default items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] data-[selected=true]:bg-accent" {...p}>
      {children}
    </Command.Item>
  );
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const logout = useLogout();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobile, setMobile] = React.useState(false);
  const [palette, setPalette] = React.useState(false);

  React.useEffect(() => {
    setCollapsed(localStorage.getItem('rd:sidebar') === '1');
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  React.useEffect(() => {
    if (me.isFetched && (!me.data || me.data.type !== 'STAFF')) router.replace(`/admin/login?next=${encodeURIComponent(window.location.pathname)}`);
  }, [me.isFetched, me.data, router]);

  if (!me.data || me.data.type !== 'STAFF') {
    return (
      <div className="flex min-h-dvh">
        <div className="hidden w-60 border-r p-4 lg:block">
          <Skeleton className="h-7 w-32" />
          <div className="mt-8 space-y-2">{Array.from({ length: 10 }).map((_, i) => <Skeleton key={i} className="h-7 w-full" />)}</div>
        </div>
        <div className="flex-1 p-8">
          <Skeleton className="h-7 w-48" />
          <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>
        </div>
      </div>
    );
  }
  const u = me.data;
  const toggle = () => {
    setCollapsed((c) => {
      localStorage.setItem('rd:sidebar', c ? '0' : '1');
      return !c;
    });
  };

  return (
    <div className="flex min-h-dvh bg-background">
      {/* Desktop sidebar */}
      <aside className={cn('glass sticky top-0 hidden h-dvh shrink-0 flex-col border-r transition-[width] duration-200 lg:flex', collapsed ? 'w-[60px]' : 'w-60')}>
        <div className={cn('flex h-14 items-center border-b px-4', collapsed && 'justify-center px-0')}>
          <Link href="/admin" aria-label="RD-Sun admin">{collapsed ? <LogoMark /> : <Logo />}</Link>
        </div>
        <SidebarNav me={u} collapsed={collapsed} />
        <div className="border-t p-2">
          <Button variant="ghost" size="sm" className={cn('w-full justify-start text-muted-foreground', collapsed && 'justify-center')} onClick={toggle} aria-label="Collapse sidebar">
            <ChevronsLeft className={cn('transition-transform', collapsed && 'rotate-180')} />
            {!collapsed && 'Collapse'}
          </Button>
        </div>
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={mobile} onOpenChange={setMobile} title={<Logo />} side="left">
        <SidebarNav me={u} collapsed={false} onNavigate={() => setMobile(false)} />
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="glass sticky top-0 z-30 flex h-14 items-center gap-3 border-b px-4 lg:px-6">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" onClick={() => setMobile(true)} aria-label="Open menu">
            <Menu />
          </Button>
          <Breadcrumbs />
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={() => setPalette(true)} className="mr-1 hidden h-8 items-center gap-2 rounded-md border bg-card/60 px-2.5 text-xs text-muted-foreground shadow-soft hover:text-foreground sm:flex">
              <Search className="h-3.5 w-3.5" /> Search
              <kbd className="ml-4 rounded border px-1 text-[10px]">⌘K</kbd>
            </button>
            <Button variant="ghost" size="icon-sm" className="sm:hidden" onClick={() => setPalette(true)} aria-label="Search">
              <Search />
            </Button>
            <Notifications />
            <ThemeToggle />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="ml-1 grid h-8 w-8 place-items-center rounded-full bg-brand-soft text-xs font-semibold text-brand focus-ring" aria-label="Account menu">
                  {u.name.split(' ').map((s) => s[0]).slice(0, 2).join('').toUpperCase()}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56">
                <DropdownMenuLabel className="normal-case tracking-normal">
                  <div className="text-[13px] font-medium text-foreground">{u.name}</div>
                  <div className="truncate text-xs font-normal">{u.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => router.push('/admin/account')}>
                  <User /> My account
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => window.open('/', '_blank')}>
                  <LogoMark className="h-4 w-4" /> View storefront
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => logout('/admin/login')}>
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
      </div>
      <CommandPalette me={u} open={palette} setOpen={setPalette} />
    </div>
  );
}
