'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Plus, Wallet } from 'lucide-react';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { Money, PageHeader, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Field, Input, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { date, qs, titleCase, toISODate } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Purchasing() {
  const router = useRouter();
  const { data: me } = useMe();
  const t = useTableState({ tab: 'orders' });
  return (
    <div className="animate-fade-in">
      <PageHeader title="Purchasing" description="Suppliers, purchase orders, goods receiving and supplier payments. Received goods enter stock through the ledger at landed cost." actions={can(me, 'purchasing.manage') && <Button size="sm" asChild><Link href="/admin/purchasing/orders/new"><Plus /> New purchase order</Link></Button>} />
      <Tabs value={t.get('tab')} onValueChange={(v) => t.set({ tab: v })}>
        <TabsList><TabsTrigger value="orders">Purchase orders</TabsTrigger><TabsTrigger value="suppliers">Suppliers</TabsTrigger></TabsList>
        <TabsContent value="orders"><Orders onOpen={(id) => router.push(`/admin/purchasing/orders/${id}`)} /></TabsContent>
        <TabsContent value="suppliers"><Suppliers manage={can(me, 'purchasing.manage')} /></TabsContent>
      </Tabs>
    </div>
  );
}

function Orders({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useTableState();
  const query = { page: t.page, q: t.get('q'), status: t.get('status') };
  const q = useQuery({ queryKey: ['pos', query], queryFn: () => api<Paged<any>>(`/admin/purchasing/orders${qs(query)}`), placeholderData: (p) => p });
  const cols: Column<any>[] = [
    { id: 'no', header: 'PO', cell: (r) => <span className="font-medium tabular">{r.poNumber}</span> },
    { id: 'supplier', header: 'Supplier', cell: (r) => r.supplier.name },
    { id: 'wh', header: 'Warehouse', cell: (r) => r.warehouse.code },
    { id: 'units', header: 'Received', align: 'right', cell: (r) => `${r.received} / ${r.units}` },
    { id: 'total', header: 'Total', align: 'right', cell: (r) => <Money value={r.total} /> },
    { id: 'paid', header: 'Paid', align: 'right', cell: (r) => <Money value={r.paidAmount} muted /> },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'expected', header: 'Expected', cell: (r) => <span className="text-muted-foreground">{date(r.expectedDate)}</span> },
  ];
  return <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => onOpen(r.id)}
    toolbar={<><SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="PO # or supplier" /><FilterSelect value={t.get('status')} onChange={(v) => t.set({ status: v })} placeholder="Any status" options={['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED'].map((s) => ({ value: s, label: titleCase(s) }))} /></>}
    pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined} empty={{ title: 'No purchase orders' }} />;
}

function Suppliers({ manage }: { manage: boolean }) {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const q = useQuery({ queryKey: ['suppliers', search], queryFn: () => api<Paged<any>>(`/admin/purchasing/suppliers${qs({ q: search, pageSize: 200 })}`) });
  const [edit, setEdit] = useState<any | null>(null);
  const [pay, setPay] = useState<any | null>(null);
  const save = useMutation({ mutationFn: (b: any) => { const { id, ...body } = b; for (const k of ['orders', 'purchased', 'paid', 'balance', 'createdAt', 'updatedAt']) delete body[k]; return id ? api(`/admin/purchasing/suppliers/${id}`, { method: 'PUT', body }) : api('/admin/purchasing/suppliers', { body }); }, onSuccess: () => { toast.success('Supplier saved'); setEdit(null); qc.invalidateQueries({ queryKey: ['suppliers'] }); } });
  const cols: Column<any>[] = [
    { id: 'name', header: 'Supplier', cell: (r) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-muted-foreground">{r.company}</div></div> },
    { id: 'contact', header: 'Contact', cell: (r) => <div className="text-xs"><div>{r.phone}</div><div className="text-muted-foreground">{r.email}</div></div> },
    { id: 'terms', header: 'Terms', cell: (r) => <span className="text-muted-foreground">{r.paymentTerms ?? '—'}</span> },
    { id: 'orders', header: 'POs', align: 'right', cell: (r) => r.orders },
    { id: 'purchased', header: 'Purchased', align: 'right', cell: (r) => <Money value={r.purchased} /> },
    { id: 'balance', header: 'Balance owed', align: 'right', cell: (r) => <Money value={r.balance} className={r.balance > 0 ? 'font-medium text-danger' : ''} /> },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.isActive ? 'ACTIVE' : 'ARCHIVED'} /> },
  ];
  const blank = { name: '', company: '', phone: '', email: '', address: '', businessInfo: '', paymentTerms: '', notes: '', isActive: true };
  const s = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEdit({ ...edit, [k]: e.target.value });
  return (
    <>
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={manage ? (r) => setEdit(r) : undefined}
        toolbar={<><SearchInput value={search} onChange={setSearch} />{manage && <Button size="sm" className="ml-auto" onClick={() => setEdit(blank)}><Plus /> Add supplier</Button>}</>}
        rowActions={manage ? (r) => [{ label: 'Record payment', icon: <Wallet />, onClick: () => setPay(r) }, { label: 'Edit', onClick: () => setEdit(r) }] : undefined} empty={{ title: 'No suppliers' }} />
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={edit.id ? edit.name : 'New supplier'}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" required><Input value={edit.name} onChange={s('name')} /></Field>
              <Field label="Company"><Input value={edit.company ?? ''} onChange={s('company')} /></Field>
              <Field label="Phone"><Input value={edit.phone ?? ''} onChange={s('phone')} /></Field>
              <Field label="Email"><Input value={edit.email ?? ''} onChange={s('email')} /></Field>
              <Field label="Address" className="sm:col-span-2"><Input value={edit.address ?? ''} onChange={s('address')} /></Field>
              <Field label="Payment terms"><Input value={edit.paymentTerms ?? ''} onChange={s('paymentTerms')} placeholder="e.g. 50% advance, rest on delivery" /></Field>
              <Field label="Trade licence / BIN"><Input value={edit.businessInfo ?? ''} onChange={s('businessInfo')} /></Field>
              <Field label="Notes" className="sm:col-span-2"><Textarea rows={2} value={edit.notes ?? ''} onChange={s('notes')} /></Field>
              <label className="flex items-center gap-2 text-[13px]"><Switch checked={edit.isActive} onCheckedChange={(c) => setEdit({ ...edit, isActive: c })} /> Active</label>
            </div>
            <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} disabled={edit.name.length < 2} onClick={() => save.mutate({ ...edit, email: edit.email || null })}>Save</Button></DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      {pay && <SupplierPayment supplier={pay} onClose={() => { setPay(null); qc.invalidateQueries({ queryKey: ['suppliers'] }); }} />}
    </>
  );
}

function SupplierPayment({ supplier, onClose, poId }: { supplier: { id: string; name: string }; onClose: () => void; poId?: string }) {
  const [f, setF] = useState({ amount: '', method: 'Bank transfer', reference: '', note: '', paidAt: toISODate(new Date()) });
  const m = useMutation({ mutationFn: () => api('/admin/purchasing/suppliers/payments', { body: { supplierId: supplier.id, poId: poId ?? null, ...f, amount: Number(f.amount) } }), onSuccess: () => { toast.success('Payment recorded'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Pay ${supplier.name}`}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Amount (৳)"><Input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Method"><Input value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} /></Field>
          <Field label="Reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="Date"><Input type="date" value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} /></Field>
          <Field label="Note" className="sm:col-span-2"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!Number(f.amount)} onClick={() => m.mutate()}>Record</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
