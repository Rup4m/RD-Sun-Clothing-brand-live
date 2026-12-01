'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowDownToLine, ArrowUpFromLine, Download, History, MapPin, PackageX, SlidersHorizontal } from 'lucide-react';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { InventoryTabs } from '@/components/admin/inventory-tabs';
import { Money, PageHeader, StatCard, StatusBadge, Timeline } from '@/components/admin/kit';
import { VariantPicker } from '@/components/admin/variant-picker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, Sheet } from '@/components/ui/overlay';
import { Badge, Field, Input, Select, Skeleton } from '@/components/ui/primitives';
import { api, download } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useCategories, useWarehouses } from '@/lib/hooks';
import { date, money, num, qs, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Row { id: string; sku: string; size: string; color: string; productName: string; productId: string; reorderLevel: number; onHand: number; reserved: number; damaged: number; available: number; status: string; barcode: string | null; image: string | null; costPrice: string; warehouses: Array<{ warehouseId: string; code: string; onHand: number; reserved: number; damaged: number; available: number }> }

const OPS = [
  { value: 'STOCK_IN', label: 'Stock in (received)', icon: ArrowDownToLine },
  { value: 'STOCK_OUT', label: 'Stock out (removed)', icon: ArrowUpFromLine },
  { value: 'ADJUST_SET', label: 'Set exact quantity (correction)', icon: SlidersHorizontal },
  { value: 'DAMAGED', label: 'Mark as damaged', icon: PackageX },
  { value: 'DAMAGED_RESTORE', label: 'Restore damaged → sellable', icon: ArrowDownToLine },
  { value: 'DAMAGED_WRITE_OFF', label: 'Write off damaged', icon: PackageX },
];

export default function InventoryPage() {
  const { data: me } = useMe();
  const t = useTableState();
  const whs = useWarehouses();
  const cats = useCategories();
  const query = { page: t.page, pageSize: t.pageSize, q: t.get('q'), warehouseId: t.get('warehouseId'), categoryId: t.get('categoryId'), status: t.get('status') };
  const q = useQuery({ queryKey: ['inventory', query], queryFn: () => api<Paged<Row>>(`/admin/inventory${qs(query)}`), placeholderData: (p) => p });
  const val = useQuery({ queryKey: ['valuation', t.get('warehouseId')], queryFn: () => api<{ total: { units: number; reserved: number; damaged: number; costValue: number; retailValue: number } }>(`/admin/inventory/valuation${qs({ warehouseId: t.get('warehouseId') })}`), enabled: can(me, 'inventory.read') });
  const [op, setOp] = useState<{ row?: Row; op: string } | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  useEffect(() => {
    const o = t.get('op');
    if (o) setOp({ op: o });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const fin = can(me, 'finance.read') || can(me, 'pricing.write');

  const columns: Column<Row>[] = [
    { id: 'item', header: 'Variant', hideable: false, cell: (r) => (<div className="flex items-center gap-3"><div className="h-10 w-8 shrink-0 overflow-hidden rounded bg-muted">{r.image && <img src={r.image} alt="" className="h-full w-full object-cover" loading="lazy" />}</div><div className="min-w-0"><div className="truncate font-medium">{r.productName}</div><div className="text-xs text-muted-foreground">{r.color} / {r.size}</div></div></div>) },
    { id: 'sku', header: 'SKU / Barcode', cell: (r) => <div className="font-mono text-xs"><div>{r.sku}</div><div className="text-muted-foreground">{r.barcode}</div></div> },
    { id: 'wh', header: 'By warehouse', cell: (r) => <div className="flex flex-wrap gap-1">{r.warehouses.map((w) => <Badge key={w.code} tone="outline">{w.code} {w.available}</Badge>)}</div>, defaultHidden: whs.data ? whs.data.length < 2 : true },
    { id: 'onHand', header: 'On hand', align: 'right', cell: (r) => num(r.onHand) },
    { id: 'reserved', header: 'Reserved', align: 'right', cell: (r) => <span className="text-muted-foreground">{num(r.reserved)}</span> },
    { id: 'available', header: 'Available', align: 'right', cell: (r) => <span className="font-semibold">{num(r.available)}</span> },
    { id: 'damaged', header: 'Damaged', align: 'right', cell: (r) => (r.damaged ? <span className="text-danger">{r.damaged}</span> : <span className="text-muted-foreground">0</span>) },
    { id: 'reorder', header: 'Reorder at', align: 'right', cell: (r) => <span className="text-muted-foreground">{r.reorderLevel}</span>, defaultHidden: true },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Inventory"
        description="Available = on hand − reserved. Every change is written to the immutable stock ledger."
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => download(`/admin/inventory/export${qs({ ...query, page: undefined, format: 'xlsx' })}`).catch((e) => toast.error(e.message))}><Download /> Export</Button>
            {can(me, 'inventory.adjust') && <Button size="sm" onClick={() => setOp({ op: 'STOCK_IN' })}><ArrowDownToLine /> Stock operation</Button>}
          </>
        }
      />
      <InventoryTabs />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Units on hand" value={num(val.data?.total.units)} hint={`${num(val.data?.total.reserved)} reserved for orders`} loading={val.isLoading} />
        <StatCard label="Damaged units" value={num(val.data?.total.damaged)} hint="Not sellable" loading={val.isLoading} tone={val.data?.total.damaged ? 'danger' : undefined} />
        {fin && <StatCard label="Value at cost" value={money(val.data?.total.costValue)} hint="Weighted-average cost" loading={val.isLoading} />}
        {fin && <StatCard label="Value at retail" value={money(val.data?.total.retailValue)} loading={val.isLoading} />}
      </div>
      <DataTable
        storageKey="inventory"
        columns={columns}
        rows={q.data?.items}
        rowId={(r) => r.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        onRowClick={(r) => setDetail(r.id)}
        toolbar={
          <>
            <SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="Product, SKU or scan barcode…" />
            <FilterSelect value={t.get('warehouseId')} onChange={(v) => t.set({ warehouseId: v })} placeholder="All warehouses" options={(whs.data ?? []).map((w) => ({ value: w.id, label: `${w.code} — ${w.name}` }))} />
            <FilterSelect value={t.get('categoryId')} onChange={(v) => t.set({ categoryId: v })} placeholder="All categories" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
            <FilterSelect value={t.get('status')} onChange={(v) => t.set({ status: v })} placeholder="Any status" options={[{ value: 'in', label: 'In stock' }, { value: 'low', label: 'Low stock' }, { value: 'out', label: 'Out of stock' }, { value: 'damaged', label: 'Has damaged' }]} />
          </>
        }
        rowActions={(r) => (can(me, 'inventory.adjust') ? OPS.slice(0, 4).map((o) => ({ label: o.label, icon: <o.icon />, onClick: () => setOp({ row: r, op: o.value }) })) : [])}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false), onPageSize: (s) => t.set({ pageSize: s }) } : undefined}
        empty={{ title: 'No variants found' }}
      />
      {op && <StockOpDialog init={op} onClose={() => setOp(null)} />}
      <VariantSheet id={detail} onClose={() => setDetail(null)} onOp={(row, o) => { setDetail(null); setOp({ row, op: o }); }} canAdjust={can(me, 'inventory.adjust')} />
    </div>
  );
}

function StockOpDialog({ init, onClose }: { init: { row?: Row; op: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const whs = useWarehouses();
  const [row, setRow] = useState<{ id: string; label: string; warehouses?: Row['warehouses'] } | null>(init.row ? { id: init.row.id, label: `${init.row.productName} · ${init.row.color}/${init.row.size} · ${init.row.sku}`, warehouses: init.row.warehouses } : null);
  const [f, setF] = useState({ operation: init.op, warehouseId: '', quantity: '', reason: '', unitCost: '', binId: '' });
  useEffect(() => { if (!f.warehouseId && whs.data?.length) setF((x) => ({ ...x, warehouseId: whs.data!.find((w) => w.isDefault)?.id ?? whs.data![0].id })); }, [whs.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const bins = useQuery({ queryKey: ['bins', f.warehouseId], queryFn: () => api<Array<{ id: string; label: string }>>(`/admin/warehouses/${f.warehouseId}/bins`), enabled: !!f.warehouseId && f.operation === 'STOCK_IN' });
  const cur = row?.warehouses?.find((w) => w.warehouseId === f.warehouseId);
  const m = useMutation({
    mutationFn: () => api<{ onHand: number; reserved: number; damaged: number }>('/admin/inventory/operations', { body: { variantId: row!.id, warehouseId: f.warehouseId, operation: f.operation, quantity: Number(f.quantity), reason: f.reason, unitCost: f.unitCost ? Number(f.unitCost) : undefined, binId: f.binId || undefined } }),
    onSuccess: (r) => { toast.success(`Saved — now ${r.onHand} on hand, ${r.onHand - r.reserved} available`); qc.invalidateQueries({ queryKey: ['inventory'] }); qc.invalidateQueries({ queryKey: ['valuation'] }); onClose(); },
  });
  const REASONS: Record<string, string[]> = { STOCK_IN: ['Goods received from supplier', 'Opening stock', 'Found during count'], STOCK_OUT: ['Gift / sample', 'Lost', 'Used for photoshoot'], ADJUST_SET: ['Physical count correction', 'Data entry fix'], DAMAGED: ['Stain / defect found', 'Damaged in warehouse'], DAMAGED_RESTORE: ['Repaired', 'Mistakenly marked'], DAMAGED_WRITE_OFF: ['Disposed', 'Returned to supplier'] };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Stock operation" description="Recorded in the ledger with your name, time and reason. Stock can never go negative.">
        <div className="space-y-4">
          {row ? (
            <div className="flex items-center justify-between rounded-lg border bg-subtle/50 px-3 py-2 text-[13px]"><span className="truncate">{row.label}</span>{!init.row && <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setRow(null)}>Change</button>}</div>
          ) : (
            <VariantPicker onPick={(v) => setRow({ id: v.id, label: `${v.productName} · ${v.color}/${v.size} · ${v.sku}` })} />
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Operation"><Select value={f.operation} onChange={(e) => setF({ ...f, operation: e.target.value, reason: '' })}>{OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></Field>
            <Field label="Warehouse"><Select value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })}>{whs.data?.filter((w) => w.isActive).map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select></Field>
            <Field label={f.operation === 'ADJUST_SET' ? 'New on-hand quantity' : 'Quantity'} hint={cur ? `Now: ${cur.onHand} on hand · ${cur.reserved} reserved · ${cur.damaged} damaged` : undefined}><Input type="number" min={0} value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} autoFocus={!!row} /></Field>
            {f.operation === 'STOCK_IN' && <Field label="Unit cost (৳)" hint="Optional — defaults to current cost"><Input type="number" value={f.unitCost} onChange={(e) => setF({ ...f, unitCost: e.target.value })} /></Field>}
            {f.operation === 'STOCK_IN' && <Field label="Put away to bin" className="sm:col-span-2"><Select value={f.binId} onChange={(e) => setF({ ...f, binId: e.target.value })}><option value="">Keep current location</option>{bins.data?.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select></Field>}
          </div>
          <Field label="Reason" required>
            <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} list="reasons" placeholder="Why is stock changing?" />
            <datalist id="reasons">{REASONS[f.operation]?.map((r) => <option key={r} value={r} />)}</datalist>
          </Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!row || !f.warehouseId || f.quantity === '' || f.reason.length < 3} onClick={() => m.mutate()}>Record</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function VariantSheet({ id, onClose, onOp, canAdjust }: { id: string | null; onClose: () => void; onOp: (r: Row, op: string) => void; canAdjust: boolean }) {
  const q = useQuery({ queryKey: ['variant-inv', id], queryFn: () => api<any>(`/admin/inventory/variants/${id}`), enabled: !!id });
  const v = q.data;
  const row: Row | null = v ? { id: v.id, sku: v.sku, size: v.size, color: v.color, productName: v.product.name, productId: v.product.id, reorderLevel: v.reorderLevel, onHand: 0, reserved: 0, damaged: 0, available: 0, status: '', barcode: null, image: null, costPrice: v.costPrice, warehouses: v.inventory.map((i: any) => ({ warehouseId: i.warehouseId, code: i.warehouse.code, onHand: i.onHand, reserved: i.reserved, damaged: i.damaged, available: i.onHand - i.reserved })) } : null;
  return (
    <Sheet open={!!id} onOpenChange={(o) => !o && onClose()} title="Variant stock" className="max-w-md">
      {!v ? (
        <div className="space-y-3 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : (
        <div className="space-y-6 p-5 text-[13px]">
          <div>
            <div className="text-[15px] font-semibold">{v.product.name}</div>
            <div className="text-muted-foreground">{v.color} / {v.size}</div>
            <div className="mt-1 font-mono text-xs">{v.sku} · {v.barcodes.map((b: any) => b.code).join(', ')}</div>
          </div>
          <div className="space-y-2">
            {v.inventory.map((i: any) => (
              <div key={i.id} className="rounded-lg border p-3">
                <div className="mb-1 font-medium">{i.warehouse.code} — {i.warehouse.name}</div>
                <div className="grid grid-cols-4 gap-2 text-center text-xs"><Stat k="On hand" v={i.onHand} /><Stat k="Reserved" v={i.reserved} /><Stat k="Available" v={i.onHand - i.reserved} /><Stat k="Damaged" v={i.damaged} /></div>
              </div>
            ))}
            {v.locations.length > 0 && <div className="flex flex-wrap items-center gap-1.5 text-xs"><MapPin className="h-3.5 w-3.5 text-muted-foreground" />{v.locations.map((l: any) => <Badge key={l.id} tone={l.isPrimary ? 'brand' : 'outline'}>{l.bin.label}</Badge>)}</div>}
          </div>
          {canAdjust && row && <div className="flex flex-wrap gap-2">{OPS.map((o) => <Button key={o.value} size="xs" variant="outline" onClick={() => onOp(row, o.value)}>{titleCase(o.value)}</Button>)}</div>}
          {v.reservations.length > 0 && (
            <div>
              <div className="mb-2 font-medium">Reserved for</div>
              <ul className="space-y-1">{v.reservations.map((r: any) => <li key={r.id} className="flex justify-between text-xs"><span className="tabular">{r.order.orderNumber}</span><span>{r.quantity} · {titleCase(r.order.status)}</span></li>)}</ul>
            </div>
          )}
          <div>
            <div className="mb-3 flex items-center gap-1.5 font-medium"><History className="h-4 w-4" /> Recent movements</div>
            <Timeline items={v.movements.map((m: any) => ({ id: m.id, title: `${titleCase(m.type)} ${m.onHandDelta ? `${m.onHandDelta > 0 ? '+' : ''}${m.onHandDelta} on hand` : ''}${m.reservedDelta ? ` ${m.reservedDelta > 0 ? '+' : ''}${m.reservedDelta} reserved` : ''}${m.damagedDelta ? ` ${m.damagedDelta > 0 ? '+' : ''}${m.damagedDelta} damaged` : ''}`, meta: `${date(m.createdAt, true)} · ${m.warehouse.code} · balance ${m.onHandAfter}`, body: m.reason, tone: m.onHandDelta < 0 || m.damagedDelta > 0 ? 'muted' : undefined }))} />
          </div>
          {v.costPrice !== undefined && <div className="text-xs text-muted-foreground">Unit cost <Money value={v.costPrice} /></div>}
        </div>
      )}
    </Sheet>
  );
}

function Stat({ k, v }: { k: string; v: number }) {
  return <div><div className="text-base font-semibold tabular">{v}</div><div className="text-muted-foreground">{k}</div></div>;
}
