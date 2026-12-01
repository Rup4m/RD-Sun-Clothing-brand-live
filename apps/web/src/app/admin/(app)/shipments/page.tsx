'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { DateRange } from '@/components/admin/date-range';
import { Money, PageHeader, StatusBadge } from '@/components/admin/kit';
import { Badge } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { useProviders } from '@/lib/hooks';
import { date, qs, titleCase } from '@/lib/utils';
import { useRouter } from 'next/navigation';

/* eslint-disable @typescript-eslint/no-explicit-any */
const STATUSES = ['BOOKED', 'BOOKING_FAILED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'DELIVERY_FAILED', 'RETURNING', 'RETURNED', 'CANCELLED'];

export default function Shipments() {
  const router = useRouter();
  const t = useTableState();
  const providers = useProviders();
  const query = { page: t.page, pageSize: t.pageSize, q: t.get('q'), status: t.get('status'), providerId: t.get('providerId'), codStatus: t.get('codStatus'), from: t.get('from'), to: t.get('to') };
  const q = useQuery({ queryKey: ['shipments', query], queryFn: () => api<Paged<any>>(`/admin/shipments${qs(query)}`), placeholderData: (p) => p });
  const cols: Column<any>[] = [
    { id: 'order', header: 'Order', cell: (r) => <Link href={`/admin/orders/${r.order.id}`} onClick={(e) => e.stopPropagation()} className="font-medium tabular link">{r.order.orderNumber}</Link> },
    { id: 'courier', header: 'Courier', cell: (r) => <span>{r.provider.name} {r.isManual && <Badge>manual</Badge>}</span> },
    { id: 'cn', header: 'Consignment / tracking', cell: (r) => <div className="font-mono text-xs"><div>{r.consignmentId ?? '—'}</div><div className="text-muted-foreground">{r.trackingCode}</div></div> },
    { id: 'to', header: 'Recipient', cell: (r) => <div><div>{r.order.shippingName}</div><div className="text-xs text-muted-foreground">{r.order.shippingDistrict}</div></div> },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'cod', header: 'COD', align: 'right', cell: (r) => <div><Money value={r.codAmount} /><div><StatusBadge status={r.codStatus} /></div></div> },
    { id: 'fees', header: 'Fees', align: 'right', cell: (r) => <Money value={Number(r.deliveryFee) + Number(r.codFee)} muted /> },
    { id: 'booked', header: 'Booked', cell: (r) => <span className="text-muted-foreground">{date(r.bookedAt ?? r.createdAt, true)}</span> },
    { id: 'err', header: 'Last error', cell: (r) => <span className="line-clamp-1 max-w-[200px] text-xs text-danger">{r.lastError}</span>, defaultHidden: true },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Shipments" description="All courier parcels. Statuses update from courier webhooks, a 30-minute tracking sync, or manual updates for merchant-panel bookings." />
      <DataTable storageKey="shipments" columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} onRowClick={(r) => router.push(`/admin/orders/${r.order.id}`)}
        toolbar={
          <>
            <SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="Order #, CN, tracking, phone…" />
            <FilterSelect value={t.get('status')} onChange={(v) => t.set({ status: v })} placeholder="Any status" options={STATUSES.map((s) => ({ value: s, label: titleCase(s) }))} />
            <FilterSelect value={t.get('providerId')} onChange={(v) => t.set({ providerId: v })} placeholder="All couriers" options={(providers.data ?? []).map((p) => ({ value: p.id, label: p.name }))} />
            <FilterSelect value={t.get('codStatus')} onChange={(v) => t.set({ codStatus: v })} placeholder="Any COD state" options={['PENDING', 'COLLECTED', 'SETTLED', 'NOT_APPLICABLE'].map((s) => ({ value: s, label: titleCase(s) }))} />
            <DateRange from={t.get('from')} to={t.get('to')} onChange={(r) => t.set(r)} />
          </>
        }
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false), onPageSize: (s) => t.set({ pageSize: s }) } : undefined}
        empty={{ title: 'No shipments', description: 'Book couriers from an order page or in bulk from the orders list.' }} />
    </div>
  );
}
