'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus } from 'lucide-react';
import { DataTable, type Column } from '@/components/admin/data-table';
import { PageHeader, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Field, Input, Switch } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useWarehouses, type Warehouse } from '@/lib/hooks';
import { num } from '@/lib/utils';

export default function Warehouses() {
  const router = useRouter();
  const { data: me } = useMe();
  const q = useWarehouses();
  const [edit, setEdit] = useState<Partial<Warehouse> | null>(null);
  const cols: Column<Warehouse>[] = [
    { id: 'name', header: 'Warehouse', cell: (r) => <div><div className="font-medium">{r.code} — {r.name} {r.isDefault && <Badge tone="brand">Default</Badge>}</div><div className="text-xs text-muted-foreground">{r.address}</div></div> },
    { id: 'bins', header: 'Bins', align: 'right', cell: (r) => num(r._count.bins) },
    { id: 'onhand', header: 'On hand', align: 'right', cell: (r) => num(r.onHand) },
    { id: 'reserved', header: 'Reserved', align: 'right', cell: (r) => num(r.reserved) },
    { id: 'damaged', header: 'Damaged', align: 'right', cell: (r) => num(r.damaged) },
    { id: 'priority', header: 'Priority', align: 'right', cell: (r) => r.priority },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.isActive ? 'ACTIVE' : 'ARCHIVED'} /> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Warehouses" description="Warehouse → Zone → Rack → Shelf → Bin. Orders reserve from the highest-priority warehouse that can fulfil every line." actions={can(me, 'warehouses.manage') && <Button size="sm" onClick={() => setEdit({ code: '', name: '', priority: 100, isActive: true, isDefault: false })}><Plus /> Add warehouse</Button>} />
      <DataTable columns={cols} rows={q.data} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => router.push(`/admin/warehouses/${r.id}`)} rowActions={(r) => [{ label: 'Edit', onClick: () => setEdit(r), hidden: !can(me, 'warehouses.manage') }]} />
      {edit && <WarehouseDialog w={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function WarehouseDialog({ w, onClose }: { w: Partial<Warehouse>; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ code: w.code ?? '', name: w.name ?? '', address: w.address ?? '', phone: w.phone ?? '', priority: w.priority ?? 100, isActive: w.isActive ?? true, isDefault: w.isDefault ?? false });
  const m = useMutation({ mutationFn: () => (w.id ? api(`/admin/warehouses/${w.id}`, { method: 'PUT', body: f }) : api('/admin/warehouses', { body: f })), onSuccess: () => { toast.success('Saved'); qc.invalidateQueries({ queryKey: ['warehouses'] }); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={w.id ? `Edit ${w.code}` : 'New warehouse'}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code" hint="Used in bin labels, e.g. DHK"><Input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} /></Field>
          <Field label="Name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Address" className="sm:col-span-2"><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Priority" hint="Lower = picked first"><Input type="number" value={f.priority} onChange={(e) => setF({ ...f, priority: Number(e.target.value) })} /></Field>
          <label className="flex items-center gap-2 text-[13px]"><Switch checked={f.isActive} onCheckedChange={(c) => setF({ ...f, isActive: c })} /> Active</label>
          <label className="flex items-center gap-2 text-[13px]"><Switch checked={f.isDefault} onCheckedChange={(c) => setF({ ...f, isDefault: c })} /> Default warehouse</label>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
