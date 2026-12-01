'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ClipboardList, Download, Plus, Printer, Truck, UserPlus } from 'lucide-react';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { Money, PageHeader, StatusBadge } from '@/components/admin/kit';
import { DateRange } from '@/components/admin/date-range';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/overlay';
import { Field, Select, Textarea } from '@/components/ui/primitives';
import { api, download } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { ORDER_STATUSES, useProviders, useStaff } from '@/lib/hooks';
import { cn, date, num, qs, titleCase } from '@/lib/utils';

interface Row {
  id: string; orderNumber: string; createdAt: string; status: string; paymentStatus: string; paymentMethod: string; channel: string;
  shippingName: string; shippingPhone: string; shippingDistrict: string; grandTotal: string; _count: { items: number };
  assignedTo: { id: string; name: string } | null; shipments: Array<{ status: string; trackingCode: string | null; provider: { name: string } }>;
}

const TABS = [
  { label: 'All', value: '' },
  { label: 'Pending', value: 'PENDING' },
  { label: 'Confirmed', value: 'CONFIRMED,PROCESSING' },
  { label: 'Warehouse', value: 'PICKING,PACKING,READY_FOR_PICKUP' },
  { label: 'In delivery', value: 'SHIPPED,IN_TRANSIT,OUT_FOR_DELIVERY' },
  { label: 'Delivered', value: 'DELIVERED' },
  { label: 'Issues', value: 'ON_HOLD,DELIVERY_FAILED' },
  { label: 'Returns', value: 'RETURNED,PARTIALLY_RETURNED,REFUNDED' },
  { label: 'Cancelled', value: 'CANCELLED' },
];

export default function OrdersPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const t = useTableState({ sort: 'createdAt', order: 'desc' });
  const staff = useStaff();
  const providers = useProviders();
  const query = { page: t.page, pageSize: t.pageSize, q: t.get('q'), status: t.get('status'), paymentStatus: t.get('paymentStatus'), paymentMethod: t.get('paymentMethod'), assignedToId: t.get('assignedToId'), from: t.get('from'), to: t.get('to'), sort: t.get('sort'), order: t.get('order') };
  const q = useQuery({ queryKey: ['orders', query], queryFn: () => api<Paged<Row> & { statusCounts: Record<string, number> }>(`/admin/orders${qs(query)}`), placeholderData: (p) => p });

  const [bulk, setBulk] = useState<null | { kind: 'status' | 'assign' | 'courier' | 'pick'; ids: string[] }>(null);
  const [val, setVal] = useState('');
  const [note, setNote] = useState('');
  const run = useMutation({
    mutationFn: async () => {
      if (!bulk) return;
      if (bulk.kind === 'status') return api<{ succeeded: number; failed: number }>('/admin/orders/bulk/status', { body: { ids: bulk.ids, status: val, note: note || undefined } });
      if (bulk.kind === 'assign') return api<{ updated: number }>('/admin/orders/assign', { body: { ids: bulk.ids, userId: val || null } });
      if (bulk.kind === 'pick') return api<{ succeeded: number }>('/admin/fulfilment/pick-lists', { body: { orderIds: bulk.ids, assigneeId: val || null } });
      return api<{ succeeded: number; failed: number }>('/admin/shipments/bulk-book', { body: { orderIds: bulk.ids, providerCode: val } });
    },
    onSuccess: (r: unknown) => {
      const x = r as { succeeded?: number; failed?: number; updated?: number };
      if (x?.failed) toast.warning(`${x.succeeded} succeeded, ${x.failed} failed — open orders for details`);
      else toast.success(`Done${x?.succeeded ?? x?.updated ? ` (${x.succeeded ?? x.updated})` : ''}`);
      setBulk(null);
      qc.invalidateQueries({ queryKey: ['orders'] });
    },
  });

  const counts = q.data?.statusCounts ?? {};
  const countFor = (v: string) => (v ? v.split(',').reduce((a, s) => a + (counts[s] ?? 0), 0) : Object.values(counts).reduce((a, b) => a + b, 0));

  const columns: Column<Row>[] = [
    { id: 'order', header: 'Order', sortKey: 'orderNumber', cell: (r) => <span className="font-medium tabular">{r.orderNumber}</span>, hideable: false },
    { id: 'date', header: 'Date', sortKey: 'createdAt', cell: (r) => <span className="text-muted-foreground">{date(r.createdAt, true)}</span> },
    { id: 'customer', header: 'Customer', cell: (r) => (<div className="min-w-0"><div className="truncate">{r.shippingName}</div><div className="text-xs text-muted-foreground tabular">{r.shippingPhone} · {r.shippingDistrict}</div></div>) },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'payment', header: 'Payment', cell: (r) => (<div className="flex items-center gap-1.5"><span className="text-xs text-muted-foreground">{r.paymentMethod}</span><StatusBadge status={r.paymentStatus} /></div>) },
    { id: 'items', header: 'Items', align: 'right', cell: (r) => num(r._count.items), defaultHidden: true },
    { id: 'courier', header: 'Courier', cell: (r) => (r.shipments[0] ? <div className="text-xs"><div>{r.shipments[0].provider.name}</div><div className="text-muted-foreground tabular">{r.shipments[0].trackingCode ?? '—'}</div></div> : <span className="text-muted-foreground">—</span>) },
    { id: 'assigned', header: 'Assigned', cell: (r) => <span className="text-muted-foreground">{r.assignedTo?.name ?? '—'}</span>, defaultHidden: true },
    { id: 'channel', header: 'Channel', cell: (r) => <span className="text-xs text-muted-foreground">{titleCase(r.channel)}</span>, defaultHidden: true },
    { id: 'total', header: 'Total', sortKey: 'grandTotal', align: 'right', cell: (r) => <Money value={r.grandTotal} className="font-medium" /> },
  ];

  const exportAs = (format: string) => download(`/admin/orders/export${qs({ ...query, page: undefined, pageSize: undefined, format })}`).catch((e) => toast.error(e.message));

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Orders"
        description="Every order, its fulfilment stage and payment status."
        actions={
          <>
            {can(me, 'orders.export') && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Download /> Export</Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => exportAs('xlsx')}>Excel (.xlsx)</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => exportAs('csv')}>CSV</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => exportAs('pdf')}>PDF</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {can(me, 'orders.create') && <Button size="sm" asChild><Link href="/admin/orders/new"><Plus /> New order</Link></Button>}
          </>
        }
      />

      <div className="no-scrollbar -mx-1 mb-3 flex gap-1 overflow-x-auto px-1">
        {TABS.map((tab) => {
          const on = t.get('status') === tab.value;
          return (
            <button key={tab.label} onClick={() => t.set({ status: tab.value })} className={cn('inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors', on ? 'border-foreground/20 bg-card font-medium shadow-soft' : 'border-transparent text-muted-foreground hover:bg-accent')}>
              {tab.label}
              {q.data && <span className="text-xs tabular text-muted-foreground">{num(countFor(tab.value))}</span>}
            </button>
          );
        })}
      </div>

      <DataTable
        storageKey="orders"
        columns={columns}
        rows={q.data?.items}
        rowId={(r) => r.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        onRowClick={(r) => router.push(`/admin/orders/${r.id}`)}
        selectable
        sort={{ key: t.get('sort'), order: t.get('order') as 'asc' | 'desc', onSort: (sort, order) => t.set({ sort, order }) }}
        toolbar={
          <>
            <SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="Order #, phone, name, tracking…" />
            <FilterSelect value={t.get('paymentMethod')} onChange={(v) => t.set({ paymentMethod: v })} placeholder="Any payment" options={['COD', 'BKASH', 'NAGAD', 'CARD', 'BANK_TRANSFER', 'MANUAL'].map((m) => ({ value: m, label: titleCase(m) }))} />
            <FilterSelect value={t.get('paymentStatus')} onChange={(v) => t.set({ paymentStatus: v })} placeholder="Any pay status" options={['UNPAID', 'PENDING', 'PAID', 'FAILED', 'PARTIALLY_REFUNDED', 'REFUNDED'].map((m) => ({ value: m, label: titleCase(m) }))} />
            <FilterSelect value={t.get('assignedToId')} onChange={(v) => t.set({ assignedToId: v })} placeholder="Any staff" options={[{ value: 'unassigned', label: 'Unassigned' }, ...(staff.data ?? []).map((s) => ({ value: s.id, label: s.name }))]} />
            <DateRange from={t.get('from')} to={t.get('to')} onChange={(r) => t.set(r)} />
          </>
        }
        bulkActions={(ids) => (
          <>
            {can(me, 'orders.update') && <Button size="xs" variant="outline" onClick={() => { setVal('CONFIRMED'); setNote(''); setBulk({ kind: 'status', ids }); }}>Change status</Button>}
            {can(me, 'orders.assign') && <Button size="xs" variant="outline" onClick={() => { setVal(''); setBulk({ kind: 'assign', ids }); }}><UserPlus /> Assign</Button>}
            {can(me, 'fulfilment.manage') && <Button size="xs" variant="outline" onClick={() => { setVal(''); setBulk({ kind: 'pick', ids }); }}><ClipboardList /> Send to picking</Button>}
            {can(me, 'shipments.manage') && <Button size="xs" variant="outline" onClick={() => { setVal(providers.data?.find((p) => p.apiConfigured && p.isActive)?.code ?? ''); setBulk({ kind: 'courier', ids }); }}><Truck /> Book courier</Button>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="xs" variant="outline"><Printer /> Print</Button></DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {['invoice', 'packing-slip', 'shipping-label'].map((k) => (
                  <DropdownMenuItem key={k} onSelect={() => download(`/admin/fulfilment/documents/${k}?ids=${ids.join(',')}`, { open: true }).catch((e) => toast.error(e.message))}>{titleCase(k.replace('-', '_'))}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false), onPageSize: (s) => t.set({ pageSize: s }) } : undefined}
        empty={{ title: 'No orders found', description: t.get('q') || t.get('status') ? 'Try a different filter.' : 'New orders from the storefront appear here instantly.' }}
      />

      <Dialog open={!!bulk} onOpenChange={(o) => !o && setBulk(null)}>
        <DialogContent title={bulk?.kind === 'status' ? 'Change status' : bulk?.kind === 'assign' ? 'Assign orders' : bulk?.kind === 'pick' ? 'Create pick lists' : 'Book courier'} description={`${bulk?.ids.length ?? 0} order(s) selected. Each order is validated individually — invalid ones are skipped and reported.`}>
          <div className="space-y-4">
            {bulk?.kind === 'status' && (
              <>
                <Field label="New status">
                  <Select value={val} onChange={(e) => setVal(e.target.value)}>
                    {ORDER_STATUSES.filter((s) => !['PICKING', 'PACKING', 'READY_FOR_PICKUP', 'PARTIALLY_RETURNED', 'REFUNDED'].includes(s)).map((s) => <option key={s} value={s}>{titleCase(s)}</option>)}
                  </Select>
                </Field>
                <Field label="Note (recorded in history)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} /></Field>
              </>
            )}
            {(bulk?.kind === 'assign' || bulk?.kind === 'pick') && (
              <Field label={bulk.kind === 'pick' ? 'Picker (optional)' : 'Staff member'}>
                <Select value={val} onChange={(e) => setVal(e.target.value)}>
                  <option value="">{bulk.kind === 'pick' ? 'Any available picker' : 'Unassign'}</option>
                  {staff.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </Select>
              </Field>
            )}
            {bulk?.kind === 'courier' && (
              <Field label="Courier" hint="Only couriers with configured API credentials can be bulk-booked. Use the order page for manual bookings.">
                <Select value={val} onChange={(e) => setVal(e.target.value)}>
                  <option value="">Select courier…</option>
                  {providers.data?.filter((p) => p.supportsApi && p.isActive).map((p) => <option key={p.code} value={p.code} disabled={!p.apiConfigured}>{p.name}{p.apiConfigured ? '' : ' (not configured)'}</option>)}
                </Select>
              </Field>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulk(null)}>Cancel</Button>
            <Button loading={run.isPending} disabled={(bulk?.kind === 'courier' || bulk?.kind === 'status') && !val} onClick={() => run.mutate()}>Apply</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
