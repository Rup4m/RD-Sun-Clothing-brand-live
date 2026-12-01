'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { DateRange } from '@/components/admin/date-range';
import { FinanceTabs } from '@/components/admin/finance-tabs';
import { Money, PageHeader } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Field, Input, Select } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { date, money, qs, titleCase, toISODate } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
const CATS = ['MARKETING', 'PACKAGING', 'STAFF', 'RENT', 'UTILITIES', 'COURIER', 'PAYMENT_FEES', 'SOFTWARE', 'LOGISTICS', 'OTHER'];

export default function Expenses() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const t = useTableState();
  const query = { page: t.page, pageSize: t.pageSize, q: t.get('q'), category: t.get('category'), from: t.get('from'), to: t.get('to') };
  const q = useQuery({ queryKey: ['expenses', query], queryFn: () => api<Paged<any> & { total_amount: number }>(`/admin/finance/expenses${qs(query)}`), placeholderData: (p) => p });
  const [edit, setEdit] = useState<any | null>(null);
  const [del, setDel] = useState<any | null>(null);
  const save = useMutation({ mutationFn: (b: any) => (b.id ? api(`/admin/finance/expenses/${b.id}`, { method: 'PUT', body: b }) : api('/admin/finance/expenses', { body: b })), onSuccess: () => { toast.success('Expense saved'); setEdit(null); qc.invalidateQueries({ queryKey: ['expenses'] }); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`/admin/finance/expenses/${id}`, { method: 'DELETE' }), onSuccess: () => { toast.success('Expense removed'); setDel(null); qc.invalidateQueries({ queryKey: ['expenses'] }); } });
  const manage = can(me, 'expenses.manage');
  const cols: Column<any>[] = [
    { id: 'date', header: 'Date', cell: (r) => date(r.date) },
    { id: 'cat', header: 'Category', cell: (r) => <Badge tone="outline">{titleCase(r.category)}</Badge> },
    { id: 'desc', header: 'Description', cell: (r) => <div><div>{r.description}</div><div className="text-xs text-muted-foreground">{[r.vendor, r.reference, r.paymentMethod].filter(Boolean).join(' · ')}</div></div> },
    { id: 'amount', header: 'Amount', align: 'right', cell: (r) => <Money value={r.amount} className="font-medium" /> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Finance" description="Operating expenses — deducted from gross profit in the P&L." actions={manage && <Button size="sm" onClick={() => setEdit({ category: 'MARKETING', amount: '', date: toISODate(new Date()), description: '', vendor: '', reference: '', paymentMethod: '' })}><Plus /> Add expense</Button>} />
      <FinanceTabs />
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={manage ? (r) => setEdit({ ...r, amount: Number(r.amount), date: r.date.slice(0, 10) }) : undefined}
        toolbar={<>
          <SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} />
          <FilterSelect value={t.get('category')} onChange={(v) => t.set({ category: v })} placeholder="All categories" options={CATS.map((c) => ({ value: c, label: titleCase(c) }))} />
          <DateRange from={t.get('from')} to={t.get('to')} onChange={(r) => t.set(r)} />
          {q.data && <span className="ml-auto text-[13px] text-muted-foreground">Total <b className="text-foreground tabular">{money(q.data.total_amount)}</b></span>}
        </>}
        rowActions={manage ? (r) => [{ label: 'Edit', icon: <Pencil />, onClick: () => setEdit({ ...r, amount: Number(r.amount), date: r.date.slice(0, 10) }) }, { label: 'Delete', icon: <Trash2 />, destructive: true, onClick: () => setDel(r) }] : undefined}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined}
        empty={{ title: 'No expenses recorded' }} />
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={edit.id ? 'Edit expense' : 'Add expense'}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Category"><Select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>{CATS.map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select></Field>
              <Field label="Amount (৳)" required><Input type="number" value={edit.amount} onChange={(e) => setEdit({ ...edit, amount: e.target.value })} /></Field>
              <Field label="Date"><Input type="date" value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} /></Field>
              <Field label="Paid via"><Input value={edit.paymentMethod ?? ''} onChange={(e) => setEdit({ ...edit, paymentMethod: e.target.value })} placeholder="Cash, bank, bKash…" /></Field>
              <Field label="Description" required className="sm:col-span-2"><Input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
              <Field label="Vendor"><Input value={edit.vendor ?? ''} onChange={(e) => setEdit({ ...edit, vendor: e.target.value })} /></Field>
              <Field label="Reference / invoice #"><Input value={edit.reference ?? ''} onChange={(e) => setEdit({ ...edit, reference: e.target.value })} /></Field>
            </div>
            <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} disabled={!Number(edit.amount) || edit.description.length < 2} onClick={() => save.mutate({ id: edit.id, category: edit.category, amount: Number(edit.amount), date: edit.date, description: edit.description, vendor: edit.vendor || null, reference: edit.reference || null, paymentMethod: edit.paymentMethod || null })}>Save</Button></DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title="Delete expense?" description={del && `${del.description} — ${money(del.amount)}`} destructive confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate(del.id)} />
    </div>
  );
}
