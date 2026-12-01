'use client';

import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { DateRange } from '@/components/admin/date-range';
import { FinanceTabs } from '@/components/admin/finance-tabs';
import { Money, PageHeader, Section, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { ago, date, money, qs, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Payments() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const t = useTableState();
  const query = { page: t.page, pageSize: t.pageSize, q: t.get('q'), type: t.get('type'), method: t.get('method'), from: t.get('from'), to: t.get('to') };
  const q = useQuery({ queryKey: ['transactions', query], queryFn: () => api<Paged<any> & { totals: Record<string, number> }>(`/admin/payments/transactions${qs(query)}`), placeholderData: (p) => p });
  const pending = useQuery({ queryKey: ['pending-payments'], queryFn: () => api<any[]>('/admin/payments/pending') });
  const gw = useQuery({ queryKey: ['gateways'], queryFn: () => api<Record<string, boolean>>('/admin/payments/gateways') });
  const reverify = useMutation({ mutationFn: (id: string) => api<{ status: string }>(`/admin/payments/attempts/${id}/reverify`, { method: 'POST' }), onSuccess: (r) => { toast.success(`Gateway says: ${r.status}`); qc.invalidateQueries({ queryKey: ['pending-payments'] }); } });
  const cols: Column<any>[] = [
    { id: 'time', header: 'Time', cell: (r) => <span className="text-muted-foreground">{date(r.createdAt, true)}</span> },
    { id: 'type', header: 'Type', cell: (r) => <Badge tone={r.type === 'REFUND' ? 'warning' : r.type === 'COD_SETTLEMENT' ? 'success' : 'outline'}>{titleCase(r.type)}</Badge> },
    { id: 'method', header: 'Method', cell: (r) => r.method ?? '—' },
    { id: 'order', header: 'Order', cell: (r) => (r.order ? <Link href={`/admin/orders/${r.order.id}`} className="tabular link">{r.order.orderNumber}</Link> : <span className="text-muted-foreground">—</span>) },
    { id: 'ref', header: 'Reference', cell: (r) => <span className="font-mono text-xs">{r.reference ?? '—'}</span> },
    { id: 'note', header: 'Note', cell: (r) => <span className="line-clamp-1 max-w-[240px] text-xs text-muted-foreground">{r.note}</span>, defaultHidden: true },
    { id: 'amount', header: 'Amount', align: 'right', cell: (r) => <Money value={r.amount} className={Number(r.amount) < 0 ? 'text-danger' : 'font-medium'} /> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Finance" description="Money ledger: every charge, COD collection, settlement, fee and refund." />
      <FinanceTabs />
      <div className="mb-5 grid gap-5 lg:grid-cols-3">
        <Section title="Gateways">
          <ul className="space-y-2 text-[13px]">
            {[['bKash', gw.data?.bkash], ['Nagad', gw.data?.nagad], ['Card (SSLCommerz)', gw.data?.card]].map(([k, v]) => <li key={k as string} className="flex justify-between"><span>{k}</span><Badge tone={v ? 'success' : 'neutral'} dot>{v ? 'Configured' : 'Not configured'}</Badge></li>)}
            <li className="flex justify-between"><span>Cash on delivery</span><Badge tone="success" dot>Built-in</Badge></li>
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">Gateway credentials are read from server environment variables. An online payment is only marked paid after server-side verification with the gateway.</p>
        </Section>
        <Section title="Awaiting online payment" className="lg:col-span-2" bodyClassName="p-0">
          {pending.data?.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No pending online payments.</p>}
          <ul>{pending.data?.map((p) => (
            <li key={p.id} className="flex items-center gap-3 border-b px-5 py-2.5 text-[13px] last:border-0">
              <Link href={`/admin/orders/${p.order.id}`} className="font-medium tabular link">{p.order.orderNumber}</Link>
              <span className="text-muted-foreground">{p.order.shippingName}</span>
              <Badge tone="outline">{p.method}</Badge>
              <StatusBadge status={p.order.status} />
              <span className="ml-auto text-xs text-muted-foreground">{ago(p.createdAt)}</span>
              <Money value={p.amount} />
              {can(me, 'payments.manage') && p.method !== 'CARD' && <Button size="xs" variant="outline" loading={reverify.isPending && reverify.variables === p.id} onClick={() => reverify.mutate(p.id)}>Re-verify</Button>}
            </li>
          ))}</ul>
        </Section>
      </div>
      <DataTable storageKey="transactions" columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error}
        toolbar={<>
          <SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="Reference or order #" />
          <FilterSelect value={t.get('type')} onChange={(v) => t.set({ type: v })} placeholder="All types" options={['CHARGE', 'COD_COLLECTION', 'COD_SETTLEMENT', 'REFUND', 'GATEWAY_FEE', 'ADJUSTMENT'].map((x) => ({ value: x, label: titleCase(x) }))} />
          <FilterSelect value={t.get('method')} onChange={(v) => t.set({ method: v })} placeholder="All methods" options={['COD', 'BKASH', 'NAGAD', 'CARD', 'BANK_TRANSFER', 'MANUAL'].map((x) => ({ value: x, label: titleCase(x) }))} />
          <DateRange from={t.get('from')} to={t.get('to')} onChange={(r) => t.set(r)} />
        </>}
        bulkActions={undefined}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined}
        empty={{ title: 'No transactions' }} />
      {q.data && <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">{Object.entries(q.data.totals).map(([k, v]) => <span key={k}>{titleCase(k)}: <b className="text-foreground tabular">{money(v)}</b></span>)}</div>}
    </div>
  );
}
