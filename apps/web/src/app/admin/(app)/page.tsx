'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Boxes, CheckCircle2, Clock, Coins, PackageX, ShoppingBag, TrendingUp, Truck, Users, Wallet } from 'lucide-react';
import { PageHeader, StatCard, Section, StatusBadge, Money, ErrorState, CardsSkeleton } from '@/components/admin/kit';
import { BarList, TrendChart } from '@/components/admin/charts';
import { DateRange, defaultRange } from '@/components/admin/date-range';
import { useTableState, FilterSelect } from '@/components/admin/data-table';
import { Skeleton, TabsList, TabsTrigger, Tabs } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, canAny, useMe } from '@/lib/auth';
import { NAV } from '@/components/admin/nav';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ago, money, num, plural, titleCase } from '@/lib/utils';

interface Dash {
  kpis: Record<string, number>;
  statusCounts: Record<string, number>;
  recentOrders: Array<{ id: string; orderNumber: string; shippingName: string; status: string; paymentMethod: string; grandTotal: string; createdAt: string }>;
  paymentBreakdown: Array<{ method: string; orders: number; value?: number }>;
  series: Array<{ date: string; orders: number; sales?: number; units: number }>;
  bestSellers: Array<{ productId: string; name: string; units: number; sales?: string; image: string | null }>;
  categories: Array<{ category: string; units: number; sales?: string }>;
  couriers: Array<{ courier: string; shipments: number; delivered: number; failed: number; returned: number }>;
  activity: Array<{ id: string; toStatus: string; actorName: string | null; createdAt: string; order: { id: string; orderNumber: string } }>;
  financeVisible: boolean;
}

export default function DashboardGate() {
  const { data: me } = useMe();
  const router = useRouter();
  const allowed = can(me, 'dashboard.view');
  useEffect(() => {
    if (me && !allowed) {
      // Staff without dashboard access land on their first permitted module (e.g. Picking).
      const first = NAV.flatMap((g) => g.items).find((i) => i.href !== '/admin' && (!i.perms || canAny(me, ...i.perms)));
      if (first) router.replace(first.href);
    }
  }, [me, allowed, router]);
  if (!allowed) return <CardsSkeleton n={4} />;
  return <Dashboard />;
}

function Dashboard() {
  const def = defaultRange(30);
  const t = useTableState({ from: def.from, to: def.to, bucket: 'day' });
  const cats = useQuery({ queryKey: ['categories'], queryFn: () => api<Array<{ id: string; name: string }>>('/admin/categories') });
  const q = useQuery({
    queryKey: ['dashboard', t.params],
    queryFn: () => api<Dash>(`/admin/dashboard?from=${t.get('from')}&to=${t.get('to')}&bucket=${t.get('bucket')}${t.get('categoryId') ? `&categoryId=${t.get('categoryId')}` : ''}`),
    placeholderData: (p) => p,
  });
  const d = q.data;
  const k = d?.kpis ?? {};
  const fin = d?.financeVisible;
  const metric = fin ? 'sales' : 'orders';

  return (
    <div className="space-y-6 animate-fade-in">
      <PageHeader
        title="Dashboard"
        description="Live view of orders, stock and money — every number comes straight from the ledger."
        actions={
          <>
            <FilterSelect value={t.get('categoryId')} onChange={(v) => t.set({ categoryId: v })} placeholder="All categories" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
            <DateRange from={t.get('from')} to={t.get('to')} onChange={(r) => t.set(r)} />
          </>
        }
      />
      {q.error && !d ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : null}

      {!d ? (
        <CardsSkeleton n={8} />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {fin ? (
            <>
              <StatCard label="Booked sales" value={money(k.bookedSales)} hint={`${plural(k.totalOrders - k.cancelled, 'order')} · AOV ${money(k.averageOrderValue)}`} icon={TrendingUp} />
              <StatCard label="Today" value={money(k.todaySales)} hint={`${plural(k.todayOrders, 'order')} today`} icon={Clock} />
              <StatCard label="Delivered revenue" value={money(k.deliveredRevenue)} hint="Net of refunds, in range" icon={Wallet} tone="success" />
              <StatCard label="COD with couriers" value={money(k.codPendingAmount)} hint={`${plural(k.codPendingCount, 'parcel')} not yet settled`} icon={Coins} href="/admin/finance/cod" />
            </>
          ) : (
            <>
              <StatCard label="Orders" value={num(k.totalOrders)} hint="In selected range" icon={ShoppingBag} />
              <StatCard label="Today" value={num(k.todayOrders)} hint="Orders placed today" icon={Clock} />
              <StatCard label="Delivered" value={num(k.delivered)} icon={CheckCircle2} tone="success" />
              <StatCard label="Unsettled COD parcels" value={num(k.codPendingCount)} icon={Coins} />
            </>
          )}
          <StatCard label="Pending confirmation" value={num(k.pending)} hint={`${num(k.confirmed)} confirmed · ${num(k.processing)} in warehouse`} icon={AlertTriangle} tone={k.pending ? 'warning' : undefined} href="/admin/orders?status=PENDING" />
          <StatCard label="In delivery" value={num(k.shipped)} hint={`${num(k.onHold)} on hold / failed`} icon={Truck} href="/admin/orders?status=SHIPPED,IN_TRANSIT,OUT_FOR_DELIVERY" />
          <StatCard label="Inventory units" value={num(k.inventoryUnits)} hint={`${num(k.reservedUnits)} reserved · ${num(k.totalProducts)} products`} icon={Boxes} href="/admin/inventory" />
          <StatCard label="Stock alerts" value={`${num(k.lowStock)} low · ${num(k.outOfStock)} out`} hint="Variants at or below reorder level" icon={PackageX} tone={k.outOfStock ? 'danger' : k.lowStock ? 'warning' : undefined} href="/admin/inventory?status=low" />
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-3">
        <Section
          className="xl:col-span-2"
          title={fin ? 'Net sales' : 'Orders'}
          description="Excludes cancelled orders"
          action={
            <Tabs value={t.get('bucket')} onValueChange={(v) => t.set({ bucket: v, ...(v === 'month' ? { from: defaultRange(365).from } : v === 'year' ? { from: defaultRange(365 * 4).from } : {}) })}>
              <TabsList className="h-8">
                <TabsTrigger value="day" className="h-6 text-xs">Daily</TabsTrigger>
                <TabsTrigger value="month" className="h-6 text-xs">Monthly</TabsTrigger>
                <TabsTrigger value="year" className="h-6 text-xs">Yearly</TabsTrigger>
              </TabsList>
            </Tabs>
          }
        >
          {!d ? <Skeleton className="h-[240px] w-full" /> : <TrendChart data={d.series} x="date" y={metric} isMoney={fin} kind={t.get('bucket') === 'day' ? 'area' : 'bar'} />}
        </Section>
        <Section title="Order pipeline" description="Orders in range by status">
          {!d ? (
            <Skeleton className="h-[240px] w-full" />
          ) : (
            <BarList rows={['PENDING', 'CONFIRMED', 'PICKING', 'PACKING', 'READY_FOR_PICKUP', 'SHIPPED', 'IN_TRANSIT', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNED', 'CANCELLED'].filter((s) => d.statusCounts[s]).map((s) => ({ label: titleCase(s), value: d.statusCounts[s] }))} />
          )}
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Best sellers" description="By units in range" bodyClassName="p-0">
          {!d ? (
            <div className="space-y-3 p-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : d.bestSellers.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No sales in this period.</p>
          ) : (
            <ul>
              {d.bestSellers.map((b, i) => (
                <li key={b.productId} className="flex items-center gap-3 border-b px-5 py-2.5 last:border-0">
                  <span className="w-4 text-xs text-muted-foreground tabular">{i + 1}</span>
                  <div className="h-9 w-9 shrink-0 overflow-hidden rounded-md bg-muted">{b.image && <img src={b.image} alt="" className="h-full w-full object-cover" />}</div>
                  <Link href={`/admin/products/${b.productId}`} className="min-w-0 flex-1 truncate text-[13px] hover:underline">{b.name}</Link>
                  <span className="text-xs tabular text-muted-foreground">{num(b.units)} units</span>
                  {b.sales !== undefined && <span className="w-20 text-right text-[13px] tabular">{money(b.sales)}</span>}
                </li>
              ))}
            </ul>
          )}
        </Section>
        <Section title="Category performance" description={fin ? 'Net sales' : 'Units sold'}>
          {!d ? <Skeleton className="h-48 w-full" /> : <BarList rows={d.categories.map((c) => ({ label: c.category, value: fin ? Number(c.sales) : c.units }))} format={fin ? (v) => money(v) : num} />}
        </Section>
        <Section title="Payment methods" description="Orders in range">
          {!d ? <Skeleton className="h-48 w-full" /> : <BarList rows={d.paymentBreakdown.map((p) => ({ label: titleCase(p.method), value: fin ? p.value ?? 0 : p.orders, sub: fin ? plural(p.orders, 'order') : undefined }))} format={fin ? (v) => money(v) : num} />}
        </Section>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Recent orders" className="lg:col-span-2" action={<Link href="/admin/orders" className="text-xs text-muted-foreground hover:text-foreground">View all</Link>} bodyClassName="p-0">
          {!d ? (
            <div className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}</div>
          ) : d.recentOrders.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">No orders yet. They’ll appear here the moment a customer checks out.</p>
          ) : (
            <table className="w-full text-[13px]">
              <tbody>
                {d.recentOrders.map((o) => (
                  <tr key={o.id} className="border-b last:border-0 hover:bg-subtle/60">
                    <td className="px-5 py-2.5"><Link href={`/admin/orders/${o.id}`} className="font-medium tabular hover:underline">{o.orderNumber}</Link></td>
                    <td className="truncate px-2 py-2.5 text-muted-foreground">{o.shippingName}</td>
                    <td className="px-2 py-2.5"><StatusBadge status={o.status} /></td>
                    <td className="hidden px-2 py-2.5 text-xs text-muted-foreground sm:table-cell">{o.paymentMethod}</td>
                    <td className="px-5 py-2.5 text-right"><Money value={o.grandTotal} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
        <Section title="Courier performance" description="Shipments booked in range">
          {!d ? (
            <Skeleton className="h-40 w-full" />
          ) : d.couriers.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No shipments in this period.</p>
          ) : (
            <ul className="space-y-3">
              {d.couriers.map((c) => (
                <li key={c.courier} className="text-[13px]">
                  <div className="flex justify-between"><span className="font-medium">{c.courier}</span><span className="tabular text-muted-foreground">{c.shipments} parcels</span></div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {c.shipments ? Math.round((c.delivered / c.shipments) * 100) : 0}% delivered · {c.failed} failed · {c.returned} returned
                  </div>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-5 border-t pt-4">
            <div className="mb-2 text-xs font-medium text-muted-foreground">Recent activity</div>
            <ul className="space-y-2">
              {d?.activity.slice(0, 6).map((a) => (
                <li key={a.id} className="flex items-center gap-2 text-xs">
                  <Users className="h-3 w-3 text-muted-foreground" />
                  <span className="truncate"><span className="text-foreground">{a.actorName ?? 'System'}</span> <span className="text-muted-foreground">→ {titleCase(a.toStatus)}</span> <Link href={`/admin/orders/${a.order.id}`} className="tabular hover:underline">{a.order.orderNumber}</Link></span>
                  <span className="ml-auto shrink-0 text-muted-foreground">{ago(a.createdAt)}</span>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      </div>
    </div>
  );
}
