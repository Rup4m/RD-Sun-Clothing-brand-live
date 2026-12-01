'use client';

import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { Money, PageHeader, StatusBadge } from '@/components/admin/kit';
import { Badge } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { cn, date, num, qs, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
const TABS = [['', 'All'], ['REQUESTED', 'Requested'], ['APPROVED,PICKUP_SCHEDULED', 'Awaiting goods'], ['RECEIVED', 'To inspect'], ['INSPECTED', 'To complete'], ['COMPLETED', 'Completed'], ['REJECTED,CANCELLED', 'Closed']];

export default function Returns() {
  const router = useRouter();
  const t = useTableState();
  const query = { page: t.page, pageSize: t.pageSize, q: t.get('q'), status: t.get('status'), type: t.get('type') };
  const q = useQuery({ queryKey: ['returns', query], queryFn: () => api<Paged<any> & { statusCounts: Record<string, number> }>(`/admin/returns${qs(query)}`), placeholderData: (p) => p });
  const cnt = (v: string) => (v ? v.split(',').reduce((a, s) => a + (q.data?.statusCounts[s] ?? 0), 0) : Object.values(q.data?.statusCounts ?? {}).reduce((a, b) => a + b, 0));
  const cols: Column<any>[] = [
    { id: 'no', header: 'Return', cell: (r) => <span className="font-medium tabular">{r.returnNo}</span> },
    { id: 'type', header: 'Type', cell: (r) => <Badge tone={r.type === 'EXCHANGE' ? 'info' : 'outline'}>{titleCase(r.type)}</Badge> },
    { id: 'order', header: 'Order', cell: (r) => <span className="tabular">{r.order.orderNumber}</span> },
    { id: 'cust', header: 'Customer', cell: (r) => <div><div>{r.customer.name}</div><div className="text-xs text-muted-foreground tabular">{r.customer.phone}</div></div> },
    { id: 'reason', header: 'Reason', cell: (r) => <span className="line-clamp-1 max-w-[220px] text-muted-foreground">{r.reason}</span> },
    { id: 'units', header: 'Units', align: 'right', cell: (r) => r.items.reduce((a: number, i: any) => a + i.quantity, 0) },
    { id: 'refund', header: 'Refund', align: 'right', cell: (r) => (Number(r.refundAmount) ? <Money value={r.refundAmount} /> : <span className="text-muted-foreground">—</span>) },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'date', header: 'Requested', cell: (r) => <span className="text-muted-foreground">{date(r.createdAt)}</span> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Returns & exchanges" description="Inspection decides where goods go: sellable → back to stock, damaged → damaged stock, rejected → not restocked." />
      <div className="no-scrollbar mb-3 flex gap-1 overflow-x-auto">
        {TABS.map(([v, l]) => <button key={l} onClick={() => t.set({ status: v })} className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px]', t.get('status') === v ? 'border-foreground/20 bg-card font-medium shadow-soft' : 'border-transparent text-muted-foreground hover:bg-accent')}>{l}{q.data && <span className="text-xs text-muted-foreground tabular">{num(cnt(v))}</span>}</button>)}
      </div>
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => router.push(`/admin/returns/${r.id}`)}
        toolbar={<><SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="Return #, order #, phone" /><FilterSelect value={t.get('type')} onChange={(v) => t.set({ type: v })} placeholder="Returns & exchanges" options={[{ value: 'RETURN', label: 'Returns' }, { value: 'EXCHANGE', label: 'Exchanges' }]} /></>}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined}
        empty={{ title: 'No returns', description: 'Customer requests and undelivered parcels (RTO) appear here.' }} />
    </div>
  );
}
