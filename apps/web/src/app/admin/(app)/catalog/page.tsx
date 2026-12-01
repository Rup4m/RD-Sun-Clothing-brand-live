'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Pencil, Plus, Star, Trash2, X } from 'lucide-react';
import { DataTable, Paged, type Column } from '@/components/admin/data-table';
import { PageHeader, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Field, Input, Select, Switch, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useCategories } from '@/lib/hooks';
import { date, money } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function CatalogPage() {
  const { data: me } = useMe();
  return (
    <div className="animate-fade-in">
      <PageHeader title="Catalog" description="Categories, collections, coupon codes and customer reviews." />
      <Tabs defaultValue={can(me, 'categories.manage') ? 'categories' : can(me, 'coupons.manage') ? 'coupons' : 'reviews'}>
        <TabsList>
          {can(me, 'categories.manage') && <TabsTrigger value="categories">Categories</TabsTrigger>}
          {can(me, 'categories.manage') && <TabsTrigger value="collections">Collections</TabsTrigger>}
          {can(me, 'coupons.manage') && <TabsTrigger value="coupons">Coupons</TabsTrigger>}
          {can(me, 'reviews.moderate') && <TabsTrigger value="reviews">Reviews</TabsTrigger>}
        </TabsList>
        <TabsContent value="categories"><Taxonomy kind="categories" /></TabsContent>
        <TabsContent value="collections"><Taxonomy kind="collections" /></TabsContent>
        <TabsContent value="coupons"><Coupons /></TabsContent>
        <TabsContent value="reviews"><Reviews /></TabsContent>
      </Tabs>
    </div>
  );
}

function Taxonomy({ kind }: { kind: 'categories' | 'collections' }) {
  const qc = useQueryClient();
  const cats = useCategories();
  const q = useQuery({ queryKey: [kind], queryFn: () => api<any[]>(`/admin/${kind}`) });
  const [edit, setEdit] = useState<any | null>(null);
  const [del, setDel] = useState<any | null>(null);
  const save = useMutation({ mutationFn: (b: any) => (b.id ? api(`/admin/${kind}/${b.id}`, { method: 'PUT', body: b }) : api(`/admin/${kind}`, { body: b })), onSuccess: () => { toast.success('Saved'); setEdit(null); qc.invalidateQueries({ queryKey: [kind] }); } });
  const remove = useMutation({ mutationFn: (id: string) => api(`/admin/${kind}/${id}`, { method: 'DELETE' }), onSuccess: () => { toast.success('Deleted'); setDel(null); qc.invalidateQueries({ queryKey: [kind] }); } });
  const cols: Column<any>[] = [
    { id: 'name', header: 'Name', cell: (r) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-muted-foreground">/{r.slug}</div></div> },
    ...(kind === 'categories' ? [{ id: 'parent', header: 'Parent', cell: (r: any) => r.parent?.name ?? '—' }, { id: 'order', header: 'Sort', align: 'right' as const, cell: (r: any) => r.sortOrder }] : []),
    { id: 'products', header: 'Products', align: 'right', cell: (r) => r._count.products },
    { id: 'active', header: 'Status', cell: (r) => <StatusBadge status={r.isActive ? 'ACTIVE' : 'ARCHIVED'} /> },
  ];
  return (
    <>
      <div className="mb-3 flex justify-end"><Button size="sm" onClick={() => setEdit({ name: '', slug: '', description: '', parentId: '', sortOrder: 0, isActive: true, imageUrl: '' })}><Plus /> New {kind === 'categories' ? 'category' : 'collection'}</Button></div>
      <DataTable columns={cols} rows={q.data} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} onRowClick={(r) => setEdit({ ...r, parentId: r.parentId ?? '', imageUrl: r.imageUrl ?? '', description: r.description ?? '' })} rowActions={(r) => [{ label: 'Edit', icon: <Pencil />, onClick: () => setEdit({ ...r, parentId: r.parentId ?? '' }) }, { label: 'Delete', icon: <Trash2 />, destructive: true, onClick: () => setDel(r) }]} empty={{ title: `No ${kind} yet` }} />
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={edit.id ? `Edit ${edit.name}` : `New ${kind === 'categories' ? 'category' : 'collection'}`}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" required><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Slug" hint="Auto from name if empty"><Input value={edit.slug} onChange={(e) => setEdit({ ...edit, slug: e.target.value })} /></Field>
              {kind === 'categories' && <Field label="Parent"><Select value={edit.parentId} onChange={(e) => setEdit({ ...edit, parentId: e.target.value })}><option value="">— Top level —</option>{cats.data?.filter((c) => c.id !== edit.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>}
              {kind === 'categories' && <Field label="Sort order"><Input type="number" value={edit.sortOrder} onChange={(e) => setEdit({ ...edit, sortOrder: Number(e.target.value) })} /></Field>}
              <Field label="Image URL" className="sm:col-span-2" hint="Optional — defaults to a product image"><Input value={edit.imageUrl} onChange={(e) => setEdit({ ...edit, imageUrl: e.target.value })} /></Field>
              <Field label="Description" className="sm:col-span-2"><Textarea rows={2} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} /></Field>
              <label className="flex items-center gap-2 text-[13px]"><Switch checked={edit.isActive} onCheckedChange={(c) => setEdit({ ...edit, isActive: c })} /> Active</label>
            </div>
            <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} disabled={edit.name.length < 2} onClick={() => save.mutate({ id: edit.id, name: edit.name, slug: edit.slug || null, description: edit.description || null, imageUrl: edit.imageUrl || null, isActive: edit.isActive, ...(kind === 'categories' ? { parentId: edit.parentId || null, sortOrder: edit.sortOrder } : {}) })}>Save</Button></DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title={`Delete ${del?.name}?`} description={kind === 'categories' ? 'Categories that still have products cannot be deleted.' : 'Products in this collection are kept but un-assigned.'} destructive confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate(del.id)} />
    </>
  );
}

function Coupons() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['coupons'], queryFn: () => api<Paged<any>>('/admin/coupons?pageSize=200') });
  const [edit, setEdit] = useState<any | null>(null);
  const save = useMutation({
    mutationFn: (b: any) => {
      const body = { ...b, value: Number(b.value), minOrderAmount: Number(b.minOrderAmount || 0), maxDiscount: b.maxDiscount ? Number(b.maxDiscount) : null, usageLimit: b.usageLimit ? Number(b.usageLimit) : null, perCustomerLimit: b.perCustomerLimit ? Number(b.perCustomerLimit) : null, startsAt: b.startsAt || null, endsAt: b.endsAt || null };
      delete body.id; delete body.usedCount; delete body.createdAt;
      return b.id ? api(`/admin/coupons/${b.id}`, { method: 'PUT', body }) : api('/admin/coupons', { body });
    },
    onSuccess: () => { toast.success('Coupon saved'); setEdit(null); qc.invalidateQueries({ queryKey: ['coupons'] }); },
  });
  const remove = useMutation({ mutationFn: (id: string) => api<{ deactivated?: boolean }>(`/admin/coupons/${id}`, { method: 'DELETE' }), onSuccess: (r) => { toast.success(r.deactivated ? 'Coupon has been used — deactivated instead' : 'Deleted'); qc.invalidateQueries({ queryKey: ['coupons'] }); } });
  const cols: Column<any>[] = [
    { id: 'code', header: 'Code', cell: (r) => <div><div className="font-mono font-medium">{r.code}</div><div className="text-xs text-muted-foreground">{r.description}</div></div> },
    { id: 'value', header: 'Discount', cell: (r) => (r.type === 'PERCENT' ? `${Number(r.value)}%${r.maxDiscount ? ` (max ${money(r.maxDiscount)})` : ''}` : r.type === 'FIXED' ? money(r.value) : 'Free delivery') },
    { id: 'min', header: 'Min. order', align: 'right', cell: (r) => money(r.minOrderAmount) },
    { id: 'used', header: 'Used', align: 'right', cell: (r) => `${r.usedCount}${r.usageLimit ? ` / ${r.usageLimit}` : ''}` },
    { id: 'valid', header: 'Valid', cell: (r) => <span className="text-xs text-muted-foreground">{r.startsAt ? date(r.startsAt) : 'Now'} → {r.endsAt ? date(r.endsAt) : 'No end'}</span> },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.isActive && (!r.endsAt || new Date(r.endsAt) > new Date()) ? 'ACTIVE' : 'EXPIRED'} /> },
  ];
  const blank = { code: '', description: '', type: 'PERCENT', value: '', minOrderAmount: '', maxDiscount: '', startsAt: '', endsAt: '', usageLimit: '', perCustomerLimit: '1', isActive: true };
  const s = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setEdit({ ...edit, [k]: e.target.value });
  return (
    <>
      <div className="mb-3 flex justify-end"><Button size="sm" onClick={() => setEdit(blank)}><Plus /> New coupon</Button></div>
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => setEdit({ ...r, value: Number(r.value), minOrderAmount: Number(r.minOrderAmount), maxDiscount: r.maxDiscount ?? '', usageLimit: r.usageLimit ?? '', perCustomerLimit: r.perCustomerLimit ?? '', startsAt: r.startsAt?.slice(0, 10) ?? '', endsAt: r.endsAt?.slice(0, 10) ?? '', description: r.description ?? '' })} rowActions={(r) => [{ label: 'Delete', icon: <Trash2 />, destructive: true, onClick: () => remove.mutate(r.id) }]} empty={{ title: 'No coupons' }} />
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={edit.id ? `Edit ${edit.code}` : 'New coupon'}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Code" required><Input value={edit.code} onChange={s('code')} className="font-mono uppercase" /></Field>
              <Field label="Type"><Select value={edit.type} onChange={s('type')}><option value="PERCENT">Percent off</option><option value="FIXED">Fixed amount off</option><option value="FREE_SHIPPING">Free delivery</option></Select></Field>
              <Field label={edit.type === 'PERCENT' ? 'Percent' : 'Amount (৳)'}><Input type="number" value={edit.value} onChange={s('value')} disabled={edit.type === 'FREE_SHIPPING'} /></Field>
              <Field label="Max discount (৳)"><Input type="number" value={edit.maxDiscount} onChange={s('maxDiscount')} disabled={edit.type !== 'PERCENT'} /></Field>
              <Field label="Minimum order (৳)"><Input type="number" value={edit.minOrderAmount} onChange={s('minOrderAmount')} /></Field>
              <Field label="Total uses"><Input type="number" value={edit.usageLimit} onChange={s('usageLimit')} placeholder="Unlimited" /></Field>
              <Field label="Uses per customer"><Input type="number" value={edit.perCustomerLimit} onChange={s('perCustomerLimit')} placeholder="Unlimited" /></Field>
              <Field label="Description"><Input value={edit.description} onChange={s('description')} /></Field>
              <Field label="Starts"><Input type="date" value={edit.startsAt} onChange={s('startsAt')} /></Field>
              <Field label="Ends"><Input type="date" value={edit.endsAt} onChange={s('endsAt')} /></Field>
              <label className="flex items-center gap-2 text-[13px]"><Switch checked={edit.isActive} onCheckedChange={(c) => setEdit({ ...edit, isActive: c })} /> Active</label>
            </div>
            <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate({ ...edit, value: edit.type === 'FREE_SHIPPING' ? 0 : edit.value })}>Save</Button></DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function Reviews() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('PENDING');
  const q = useQuery({ queryKey: ['reviews', status], queryFn: () => api<Paged<any>>(`/admin/reviews?pageSize=100${status ? `&status=${status}` : ''}`) });
  const mod = useMutation({ mutationFn: (b: { id: string; status: string }) => api(`/admin/reviews/${b.id}`, { method: 'PATCH', body: { status: b.status } }), onSuccess: () => { toast.success('Review updated'); qc.invalidateQueries({ queryKey: ['reviews'] }); } });
  const cols: Column<any>[] = [
    { id: 'product', header: 'Product', cell: (r) => r.product.name },
    { id: 'rating', header: 'Rating', cell: (r) => <span className="inline-flex items-center gap-0.5 text-brand">{Array.from({ length: r.rating }).map((_, i) => <Star key={i} className="h-3 w-3 fill-current" />)}</span> },
    { id: 'body', header: 'Review', cell: (r) => <div className="max-w-md"><div className="font-medium">{r.title}</div><div className="line-clamp-2 text-xs text-muted-foreground">{r.body}</div></div> },
    { id: 'by', header: 'Customer', cell: (r) => <span>{r.customer.name} {r.verifiedPurchase && <Badge tone="success">Verified</Badge>}</span> },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <>
      <div className="mb-3 flex gap-2">{['PENDING', 'APPROVED', 'REJECTED', ''].map((s) => <Button key={s} size="xs" variant={status === s ? 'default' : 'outline'} onClick={() => setStatus(s)}>{s ? s.toLowerCase() : 'all'}</Button>)}</div>
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} rowActions={(r) => [{ label: 'Approve', icon: <Check />, onClick: () => mod.mutate({ id: r.id, status: 'APPROVED' }), hidden: r.status === 'APPROVED' }, { label: 'Reject', icon: <X />, destructive: true, onClick: () => mod.mutate({ id: r.id, status: 'REJECTED' }), hidden: r.status === 'REJECTED' }]} empty={{ title: 'No reviews', description: 'Reviews from verified buyers appear here for moderation.' }} />
    </>
  );
}
