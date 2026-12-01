'use client';

import { useQuery } from '@tanstack/react-query';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { DateRange } from '@/components/admin/date-range';
import { InventoryTabs } from '@/components/admin/inventory-tabs';
import { PageHeader } from '@/components/admin/kit';
import { Badge } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { useWarehouses } from '@/lib/hooks';
import { cn, date, qs, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
const TYPES = ['STOCK_IN', 'STOCK_OUT', 'RESERVE', 'RELEASE', 'SALE', 'ADJUSTMENT_IN', 'ADJUSTMENT_OUT', 'TRANSFER_OUT', 'TRANSFER_IN', 'DAMAGED', 'DAMAGED_WRITE_OFF', 'RETURN_RESTOCK', 'RETURN_DAMAGED', 'PURCHASE_RECEIVE', 'PURCHASE_RETURN', 'AUDIT_ADJUSTMENT'];
const delta = (n: number) => (n ? <span className={cn('tabular', n > 0 ? 'text-success' : 'text-danger')}>{n > 0 ? '+' : ''}{n}</span> : <span className="text-muted-foreground/50">·</span>);

export default function Movements() {
  const t = useTableState({ pageSize: '50' });
  const whs = useWarehouses();
  const query = { page: t.page, pageSize: t.get('pageSize'), q: t.get('q'), type: t.get('type'), warehouseId: t.get('warehouseId'), from: t.get('from'), to: t.get('to') };
  const q = useQuery({ queryKey: ['movements', query], queryFn: () => api<Paged<any>>(`/admin/inventory/movements${qs(query)}`), placeholderData: (p) => p });
  const cols: Column<any>[] = [
    { id: 'time', header: 'Time', cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{date(r.createdAt, true)}</span> },
    { id: 'type', header: 'Type', cell: (r) => <Badge tone="outline">{titleCase(r.type)}</Badge> },
    { id: 'variant', header: 'Variant', cell: (r) => <div><div className="font-mono text-xs">{r.variant.sku}</div><div className="text-xs text-muted-foreground">{r.variant.product.name} · {r.variant.color}/{r.variant.size}</div></div> },
    { id: 'wh', header: 'WH', cell: (r) => r.warehouse.code },
    { id: 'onhand', header: 'On hand Δ', align: 'right', cell: (r) => delta(r.onHandDelta) },
    { id: 'reserved', header: 'Reserved Δ', align: 'right', cell: (r) => delta(r.reservedDelta) },
    { id: 'damaged', header: 'Damaged Δ', align: 'right', cell: (r) => delta(r.damagedDelta) },
    { id: 'balance', header: 'Balance', align: 'right', cell: (r) => <span className="tabular">{r.onHandAfter}<span className="text-muted-foreground"> / {r.reservedAfter}r</span></span> },
    { id: 'reason', header: 'Reason', cell: (r) => <span className="line-clamp-1 max-w-[260px] text-muted-foreground" title={r.reason}>{r.reason}</span> },
    { id: 'by', header: 'By', cell: (r) => <span className="text-muted-foreground">{r.actorName ?? 'System'}</span> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Inventory" description="Append-only stock ledger. Entries can never be edited or deleted — corrections are new entries." />
      <InventoryTabs />
      <DataTable
        dense
        storageKey="movements"
        columns={cols}
        rows={q.data?.items}
        rowId={(r) => r.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        toolbar={
          <>
            <SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="SKU…" />
            <FilterSelect value={t.get('type')} onChange={(v) => t.set({ type: v })} placeholder="All movement types" options={TYPES.map((x) => ({ value: x, label: titleCase(x) }))} />
            <FilterSelect value={t.get('warehouseId')} onChange={(v) => t.set({ warehouseId: v })} placeholder="All warehouses" options={(whs.data ?? []).map((w) => ({ value: w.id, label: w.code }))} />
            <DateRange from={t.get('from')} to={t.get('to')} onChange={(r) => t.set(r)} />
          </>
        }
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false), onPageSize: (s) => t.set({ pageSize: s }) } : undefined}
        empty={{ title: 'No movements' }}
      />
    </div>
  );
}
