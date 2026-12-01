'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, Trash2 } from 'lucide-react';
import { DataTable, Paged, useTableState, type Column } from '@/components/admin/data-table';
import { InventoryTabs } from '@/components/admin/inventory-tabs';
import { PageHeader, StatusBadge } from '@/components/admin/kit';
import { VariantPicker, type VariantHit } from '@/components/admin/variant-picker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Field, Input, KV, Select } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useWarehouses } from '@/lib/hooks';
import { date, qs } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Transfers() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const t = useTableState();
  const q = useQuery({ queryKey: ['transfers', t.page], queryFn: () => api<Paged<any>>(`/admin/inventory/transfers${qs({ page: t.page })}`) });
  const [create, setCreate] = useState(false);
  const [view, setView] = useState<string | null>(null);
  const cols: Column<any>[] = [
    { id: 'no', header: 'Transfer', cell: (r) => <span className="font-medium tabular">{r.transferNo}</span> },
    { id: 'route', header: 'Route', cell: (r) => `${r.fromWarehouse.code} → ${r.toWarehouse.code}` },
    { id: 'units', header: 'Units', align: 'right', cell: (r) => r.units },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'date', header: 'Created', cell: (r) => <span className="text-muted-foreground">{date(r.createdAt, true)}</span> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Inventory" description="Move stock between warehouses. Dispatch deducts from the source; receiving adds to the destination." actions={can(me, 'inventory.transfer') && <Button size="sm" onClick={() => setCreate(true)}><Plus /> New transfer</Button>} />
      <InventoryTabs />
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => setView(r.id)} pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined} empty={{ title: 'No transfers yet', description: 'Add a second warehouse to move stock between locations.' }} />
      {create && <CreateTransfer onClose={() => { setCreate(false); qc.invalidateQueries({ queryKey: ['transfers'] }); }} />}
      {view && <TransferView id={view} onClose={() => { setView(null); qc.invalidateQueries({ queryKey: ['transfers'] }); }} canAct={can(me, 'inventory.transfer')} />}
    </div>
  );
}

function CreateTransfer({ onClose }: { onClose: () => void }) {
  const whs = useWarehouses();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [note, setNote] = useState('');
  const [items, setItems] = useState<Array<{ v: VariantHit; qty: number }>>([]);
  const m = useMutation({ mutationFn: () => api('/admin/inventory/transfers', { body: { fromWarehouseId: from, toWarehouseId: to, note, items: items.map((i) => ({ variantId: i.v.id, quantity: i.qty })) } }), onSuccess: () => { toast.success('Transfer drafted — dispatch it when goods leave'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="New stock transfer" size="lg">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From"><Select value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Select…</option>{whs.data?.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select></Field>
            <Field label="To"><Select value={to} onChange={(e) => setTo(e.target.value)}><option value="">Select…</option>{whs.data?.filter((w) => w.id !== from).map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select></Field>
          </div>
          <VariantPicker warehouseId={from || undefined} onPick={(v) => !items.find((i) => i.v.id === v.id) && setItems([...items, { v, qty: 1 }])} />
          <div className="divide-y">
            {items.map((i) => (
              <div key={i.v.id} className="flex items-center gap-3 py-2 text-[13px]">
                <span className="flex-1 truncate">{i.v.productName} · {i.v.color}/{i.v.size} <span className="text-muted-foreground">({i.v.available} avail.)</span></span>
                <Input type="number" min={1} className="w-20" value={i.qty} onChange={(e) => setItems(items.map((x) => (x.v.id === i.v.id ? { ...x, qty: Math.max(1, Number(e.target.value)) } : x)))} />
                <Button size="icon-sm" variant="ghost" onClick={() => setItems(items.filter((x) => x.v.id !== i.v.id))} aria-label="Remove"><Trash2 /></Button>
              </div>
            ))}
          </div>
          <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!from || !to || !items.length} onClick={() => m.mutate()}>Create draft</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TransferView({ id, onClose, canAct }: { id: string; onClose: () => void; canAct: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['transfer', id], queryFn: () => api<any>(`/admin/inventory/transfers/${id}`) });
  const [recv, setRecv] = useState<Record<string, number>>({});
  const act = useMutation({
    mutationFn: (a: 'dispatch' | 'receive' | 'cancel') => api(`/admin/inventory/transfers/${id}/${a}`, { body: a === 'receive' ? { items: Object.entries(recv).map(([itemId, receivedQty]) => ({ itemId, receivedQty })) } : {} }),
    onSuccess: () => { toast.success('Transfer updated'); qc.invalidateQueries({ queryKey: ['transfer', id] }); qc.invalidateQueries({ queryKey: ['inventory'] }); onClose(); },
  });
  const t = q.data;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={t ? `Transfer ${t.transferNo}` : 'Transfer'} size="lg">
        {t && (
          <div className="space-y-4 text-[13px]">
            <KV items={[['Status', <StatusBadge key="s" status={t.status} />], ['Route', `${t.fromWarehouse.name} → ${t.toWarehouse.name}`], ['Dispatched', date(t.dispatchedAt, true)], ['Received', date(t.receivedAt, true)], ['Note', t.note]]} />
            <table className="w-full">
              <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Item</th><th className="text-right">Qty</th><th className="text-right">Received</th></tr></thead>
              <tbody>
                {t.items.map((i: any) => (
                  <tr key={i.id} className="border-t">
                    <td className="py-2">{i.variant.product.name} · {i.variant.color}/{i.variant.size} <span className="font-mono text-xs text-muted-foreground">{i.variant.sku}</span></td>
                    <td className="text-right tabular">{i.quantity}</td>
                    <td className="text-right">{t.status === 'IN_TRANSIT' && canAct ? <Input type="number" className="ml-auto h-8 w-20" min={0} max={i.quantity} defaultValue={i.quantity} onChange={(e) => setRecv({ ...recv, [i.id]: Number(e.target.value) })} /> : <span className="tabular">{i.receivedQty}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <DialogFooter>
          {t?.status === 'DRAFT' && canAct && (
            <>
              <Button variant="outline" loading={act.isPending} onClick={() => act.mutate('cancel')}>Cancel transfer</Button>
              <Button loading={act.isPending} onClick={() => act.mutate('dispatch')}>Dispatch (deduct from {t.fromWarehouse.code})</Button>
            </>
          )}
          {t?.status === 'IN_TRANSIT' && canAct && <Button loading={act.isPending} onClick={() => act.mutate('receive')}>Receive into {t.toWarehouse.code}</Button>}
          {t && !['DRAFT', 'IN_TRANSIT'].includes(t.status) && <Button variant="outline" onClick={onClose}>Close</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
