'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { DataTable, Paged, useTableState, type Column } from '@/components/admin/data-table';
import { InventoryTabs } from '@/components/admin/inventory-tabs';
import { PageHeader, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Field, Input, Select } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useWarehouses } from '@/lib/hooks';
import { date } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Audits() {
  const router = useRouter();
  const { data: me } = useMe();
  const t = useTableState();
  const whs = useWarehouses();
  const q = useQuery({ queryKey: ['audits', t.page], queryFn: () => api<Paged<any>>(`/admin/inventory/audits?page=${t.page}`) });
  const [open, setOpen] = useState(false);
  const [wh, setWh] = useState('');
  const [note, setNote] = useState('');
  const start = useMutation({ mutationFn: () => api<{ id: string }>('/admin/inventory/audits', { body: { warehouseId: wh, note: note || undefined } }), onSuccess: (a) => router.push(`/admin/inventory/audits/${a.id}`) });
  const cols: Column<any>[] = [
    { id: 'no', header: 'Count', cell: (r) => <span className="font-medium tabular">{r.auditNo}</span> },
    { id: 'wh', header: 'Warehouse', cell: (r) => `${r.warehouse.code} — ${r.warehouse.name}` },
    { id: 'items', header: 'Variants counted', align: 'right', cell: (r) => r._count.items },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'started', header: 'Started', cell: (r) => <span className="text-muted-foreground">{date(r.startedAt, true)}</span> },
    { id: 'applied', header: 'Applied', cell: (r) => <span className="text-muted-foreground">{date(r.appliedAt, true)}</span> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Inventory" description="Physical stock counts. Scan every unit on the shelf, review discrepancies, then apply — differences become ledger adjustments." actions={can(me, 'inventory.audit') && <Button size="sm" onClick={() => setOpen(true)}><Plus /> Start count</Button>} />
      <InventoryTabs />
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => router.push(`/admin/inventory/audits/${r.id}`)} pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined} empty={{ title: 'No stock counts yet' }} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Start stock count" size="sm">
          <div className="space-y-4">
            <Field label="Warehouse"><Select value={wh} onChange={(e) => setWh(e.target.value)}><option value="">Select…</option>{whs.data?.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select></Field>
            <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Monthly count — Zone A" /></Field>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button disabled={!wh} loading={start.isPending} onClick={() => start.mutate()}>Start</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
