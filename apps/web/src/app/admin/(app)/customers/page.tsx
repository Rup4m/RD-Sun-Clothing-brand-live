'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, LifeBuoy } from 'lucide-react';
import { DataTable, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { Money, PageHeader } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/primitives';
import { api, download } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { cn, date, num, qs } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
const SEGMENTS = [['', 'All'], ['new', 'New'], ['repeat', 'Repeat'], ['vip', 'VIP (৳20k+)'], ['at_risk', 'At risk (90d)'], ['high_return', 'High return'], ['blocked', 'Blocked']];

export default function Customers() {
  const router = useRouter();
  const { data: me } = useMe();
  const t = useTableState({ sort: 'createdAt', order: 'desc' });
  const query = { page: t.page, pageSize: t.pageSize, q: t.get('q'), segment: t.get('segment'), sort: t.get('sort'), order: t.get('order') };
  const q = useQuery({ queryKey: ['customers', query], queryFn: () => api<Paged<any>>(`/admin/customers${qs(query)}`), placeholderData: (p) => p, enabled: can(me, 'customers.read') });
  const cols: Column<any>[] = [
    { id: 'name', header: 'Customer', sortKey: 'name', cell: (r) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-muted-foreground">{r.email ?? '—'}</div></div> },
    { id: 'phone', header: 'Phone', cell: (r) => <span className="tabular">{r.phone}</span> },
    { id: 'orders', header: 'Orders', sortKey: 'orderCount', align: 'right', cell: (r) => num(r.orderCount) },
    { id: 'delivered', header: 'Delivered', align: 'right', cell: (r) => num(r.deliveredCount) },
    { id: 'issues', header: 'Cancel / return', align: 'right', cell: (r) => <span className={cn(r.cancelledCount + r.returnedCount > 2 && 'text-danger')}>{r.cancelledCount} / {r.returnedCount}</span> },
    { id: 'spent', header: 'Total spent', sortKey: 'totalSpent', align: 'right', cell: (r) => <Money value={r.totalSpent} /> },
    { id: 'points', header: 'Points', align: 'right', cell: (r) => num(r.loyaltyPoints), defaultHidden: true },
    { id: 'segments', header: 'Segments', cell: (r) => <div className="flex flex-wrap gap-1">{r.segments.map((s: string) => <Badge key={s} tone={s === 'VIP' ? 'brand' : s === 'Blocked' || s.startsWith('High') ? 'danger' : s === 'At risk' ? 'warning' : 'neutral'}>{s}</Badge>)}</div> },
    { id: 'last', header: 'Last order', sortKey: 'lastOrderAt', cell: (r) => <span className="text-muted-foreground">{date(r.lastOrderAt)}</span> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Customers" description="Profiles, order history and rule-based segments. Contact details are visible only to roles with customer access."
        actions={<>{can(me, 'support.manage') && <Button variant="outline" size="sm" asChild><Link href="/admin/customers/support"><LifeBuoy /> Support inbox</Link></Button>}{can(me, 'reports.export') && <Button variant="outline" size="sm" onClick={() => download(`/admin/customers/export${qs({ ...query, page: undefined, format: 'xlsx' })}`).catch((e) => toast.error(e.message))}><Download /> Export</Button>}</>} />
      {can(me, 'customers.read') ? (
        <>
          <div className="no-scrollbar mb-3 flex gap-1 overflow-x-auto">{SEGMENTS.map(([v, l]) => <button key={l} onClick={() => t.set({ segment: v })} className={cn('h-8 shrink-0 rounded-full border px-3 text-[13px]', t.get('segment') === v ? 'border-foreground/20 bg-card font-medium shadow-soft' : 'border-transparent text-muted-foreground hover:bg-accent')}>{l}</button>)}</div>
          <DataTable storageKey="customers" columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => router.push(`/admin/customers/${r.id}`)}
            sort={{ key: t.get('sort'), order: t.get('order') as 'asc', onSort: (sort, order) => t.set({ sort, order }) }}
            toolbar={<SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="Name, phone, email or order #" className="sm:w-80" />}
            pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false), onPageSize: (s) => t.set({ pageSize: s }) } : undefined}
            empty={{ title: 'No customers found' }} />
        </>
      ) : <p className="text-sm text-muted-foreground">Open the support inbox to handle customer messages.</p>}
    </div>
  );
}
