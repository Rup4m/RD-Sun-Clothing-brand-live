'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { DateRange } from '@/components/admin/date-range';
import { PageHeader } from '@/components/admin/kit';
import { Dialog, DialogContent } from '@/components/ui/overlay';
import { Badge, KV } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { useStaff } from '@/lib/hooks';
import { date, qs } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Audit() {
  const t = useTableState({ pageSize: '50' });
  const staff = useStaff();
  const query = { page: t.page, pageSize: t.get('pageSize'), q: t.get('q'), actorId: t.get('actorId'), entityType: t.get('entityType'), from: t.get('from'), to: t.get('to') };
  const q = useQuery({ queryKey: ['audit', query], queryFn: () => api<Paged<any>>(`/admin/audit-logs${qs(query)}`), placeholderData: (p) => p });
  const [open, setOpen] = useState<any | null>(null);
  const cols: Column<any>[] = [
    { id: 'time', header: 'Time', cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{date(r.createdAt, true)}</span> },
    { id: 'actor', header: 'Who', cell: (r) => r.actor?.name ?? 'System' },
    { id: 'action', header: 'Action', cell: (r) => <Badge tone={r.entityType === 'activity' ? 'neutral' : 'outline'} className="font-mono">{r.action}</Badge> },
    { id: 'entity', header: 'Entity', cell: (r) => <span className="text-xs text-muted-foreground">{r.entityType}{r.entityId ? ` · ${r.entityId.slice(-8)}` : ''}</span> },
    { id: 'summary', header: 'Summary', cell: (r) => <span className="line-clamp-1 max-w-[380px]">{r.summary}</span> },
    { id: 'ip', header: 'IP', cell: (r) => <span className="font-mono text-xs text-muted-foreground">{r.ip}</span>, defaultHidden: true },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Audit log" description="Append-only record of logins, staff activity, price changes, stock operations, refunds and configuration changes." />
      <DataTable dense storageKey="audit" columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={setOpen}
        toolbar={<>
          <SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} />
          <FilterSelect value={t.get('actorId')} onChange={(v) => t.set({ actorId: v })} placeholder="Everyone" options={(staff.data ?? []).map((s) => ({ value: s.id, label: s.name }))} />
          <FilterSelect value={t.get('entityType')} onChange={(v) => t.set({ entityType: v })} placeholder="All entities" options={['activity', 'Order', 'Product', 'ProductVariant', 'StockTransfer', 'InventoryAudit', 'PurchaseOrder', 'Refund', 'Shipment', 'CodSettlement', 'User', 'Role', 'Setting', 'Expense', 'Customer', 'Report'].map((x) => ({ value: x, label: x }))} />
          <DateRange from={t.get('from')} to={t.get('to')} onChange={(r) => t.set(r)} />
        </>}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false), onPageSize: (s) => t.set({ pageSize: s }) } : undefined} />
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open && (
          <DialogContent title={open.action} size="lg">
            <KV items={[['When', date(open.createdAt, true)], ['Who', open.actor?.name ?? 'System'], ['Entity', `${open.entityType} ${open.entityId ?? ''}`], ['Summary', open.summary], ['IP', open.ip], ['Device', open.userAgent]]} />
            {(open.before || open.after) && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div><div className="mb-1 text-xs text-muted-foreground">Before</div><pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 text-[11px]">{JSON.stringify(open.before, null, 2)}</pre></div>
                <div><div className="mb-1 text-xs text-muted-foreground">After</div><pre className="max-h-64 overflow-auto rounded-md bg-muted p-2 text-[11px]">{JSON.stringify(open.after, null, 2)}</pre></div>
              </div>
            )}
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
