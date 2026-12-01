'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Download, Plus, Trash2, Upload } from 'lucide-react';
import { DataTable, FilterSelect, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { PageHeader, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Field, Input, Select } from '@/components/ui/primitives';
import { api, download } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useCategories } from '@/lib/hooks';
import { date, money, num, qs } from '@/lib/utils';

interface P { id: string; name: string; slug: string; status: string; image: string | null; category: { name: string }; variantCount: number; available: number; lowVariants: number; minPrice: number; maxPrice: number; discountType: string; discountValue: string; createdAt: string; soldCount: number }

export default function ProductsPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const t = useTableState({ sort: 'createdAt', order: 'desc' });
  const cats = useCategories();
  const query = { page: t.page, pageSize: t.pageSize, q: t.get('q'), categoryId: t.get('categoryId'), status: t.get('status'), stock: t.get('stock'), sort: t.get('sort'), order: t.get('order') };
  const q = useQuery({ queryKey: ['products', query], queryFn: () => api<Paged<P>>(`/admin/products${qs(query)}`), placeholderData: (p) => p });
  const [priceIds, setPriceIds] = useState<string[] | null>(null);
  const [price, setPrice] = useState({ field: 'sellingPrice', mode: 'increase_percent', value: '' });
  const [del, setDel] = useState<P | null>(null);

  const done = (msg: string) => { toast.success(msg); qc.invalidateQueries({ queryKey: ['products'] }); };
  const bulkStatus = useMutation({ mutationFn: (b: { productIds: string[]; status: string }) => api<{ updated: number }>('/admin/products/bulk/status', { body: b }), onSuccess: (r) => done(`${r.updated} updated`) });
  const bulkPrice = useMutation({ mutationFn: () => api<{ updated: number }>('/admin/products/bulk/price', { body: { productIds: priceIds, ...price, value: Number(price.value) } }), onSuccess: (r) => { done(`Prices updated on ${r.updated} variants`); setPriceIds(null); } });
  const remove = useMutation({ mutationFn: (id: string) => api<{ archived?: boolean }>(`/admin/products/${id}`, { method: 'DELETE' }), onSuccess: (r) => { done(r.archived ? 'Product has history, so it was archived' : 'Product deleted'); setDel(null); } });
  const dup = useMutation({ mutationFn: (id: string) => api<{ id: string }>(`/admin/products/${id}/duplicate`, { method: 'POST' }), onSuccess: (p) => { toast.success('Duplicated as draft'); router.push(`/admin/products/${p.id}`); } });

  const columns: Column<P>[] = [
    {
      id: 'product', header: 'Product', sortKey: 'name', hideable: false,
      cell: (r) => (
        <div className="flex items-center gap-3">
          <div className="h-11 w-9 shrink-0 overflow-hidden rounded-md bg-muted">{r.image && <img src={r.image} alt="" className="h-full w-full object-cover" loading="lazy" />}</div>
          <div className="min-w-0"><div className="truncate font-medium">{r.name}</div><div className="text-xs text-muted-foreground">{r.category.name} · {r.variantCount} variants</div></div>
        </div>
      ),
    },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'stock', header: 'Available', align: 'right', cell: (r) => (<div><span className={r.available <= 0 ? 'text-danger' : ''}>{num(r.available)}</span>{r.lowVariants > 0 && <Badge tone="warning" className="ml-2">{r.lowVariants} low</Badge>}</div>) },
    { id: 'price', header: 'Price', sortKey: 'basePrice', align: 'right', cell: (r) => (<div className="tabular">{r.minPrice === r.maxPrice ? money(r.minPrice) : `${money(r.minPrice)} – ${money(r.maxPrice)}`}{r.discountType !== 'NONE' && <div className="text-xs text-brand">−{r.discountType === 'PERCENT' ? `${Number(r.discountValue)}%` : money(r.discountValue)}</div>}</div>) },
    { id: 'sold', header: 'Sold', sortKey: 'soldCount', align: 'right', cell: (r) => num(r.soldCount) },
    { id: 'created', header: 'Created', sortKey: 'createdAt', cell: (r) => <span className="text-muted-foreground">{date(r.createdAt)}</span>, defaultHidden: true },
  ];

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Products"
        description="Every product, its size/colour variants and live availability."
        actions={
          <>
            {can(me, 'products.import') && (
              <>
                <Button variant="outline" size="sm" onClick={() => download('/admin/products/export?format=xlsx').catch((e) => toast.error(e.message))}><Download /> Export</Button>
                <Button variant="outline" size="sm" asChild><Link href="/admin/products/import"><Upload /> Import</Link></Button>
              </>
            )}
            {can(me, 'products.write') && <Button size="sm" asChild><Link href="/admin/products/new"><Plus /> New product</Link></Button>}
          </>
        }
      />
      <DataTable
        storageKey="products"
        columns={columns}
        rows={q.data?.items}
        rowId={(r) => r.id}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        onRowClick={(r) => router.push(`/admin/products/${r.id}`)}
        selectable={can(me, 'products.write')}
        sort={{ key: t.get('sort'), order: t.get('order') as 'asc', onSort: (sort, order) => t.set({ sort, order }) }}
        toolbar={
          <>
            <SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} placeholder="Name, SKU or barcode…" />
            <FilterSelect value={t.get('categoryId')} onChange={(v) => t.set({ categoryId: v })} placeholder="All categories" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
            <FilterSelect value={t.get('status')} onChange={(v) => t.set({ status: v })} placeholder="Any status" options={[{ value: 'ACTIVE', label: 'Active' }, { value: 'DRAFT', label: 'Draft' }, { value: 'ARCHIVED', label: 'Archived' }]} />
            <FilterSelect value={t.get('stock')} onChange={(v) => t.set({ stock: v })} placeholder="Any stock" options={[{ value: 'in', label: 'In stock' }, { value: 'low', label: 'Low stock' }, { value: 'out', label: 'Out of stock' }]} />
          </>
        }
        bulkActions={(ids, clear) => (
          <>
            <Button size="xs" variant="outline" onClick={() => bulkStatus.mutate({ productIds: ids, status: 'ACTIVE' }, { onSuccess: clear })}>Publish</Button>
            <Button size="xs" variant="outline" onClick={() => bulkStatus.mutate({ productIds: ids, status: 'DRAFT' }, { onSuccess: clear })}>Unpublish</Button>
            <Button size="xs" variant="outline" onClick={() => bulkStatus.mutate({ productIds: ids, status: 'ARCHIVED' }, { onSuccess: clear })}>Archive</Button>
            {can(me, 'pricing.write') && <Button size="xs" variant="outline" onClick={() => setPriceIds(ids)}>Update prices</Button>}
          </>
        )}
        rowActions={(r) => [
          { label: 'Duplicate', icon: <Copy />, onClick: () => dup.mutate(r.id), hidden: !can(me, 'products.write') },
          { label: 'Delete / archive', icon: <Trash2 />, destructive: true, onClick: () => setDel(r), hidden: !can(me, 'products.delete') },
        ]}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false), onPageSize: (s) => t.set({ pageSize: s }) } : undefined}
        empty={{ title: 'No products', description: 'Create your first product or import a spreadsheet.', action: can(me, 'products.write') ? <Button size="sm" asChild><Link href="/admin/products/new"><Plus /> New product</Link></Button> : undefined }}
      />

      <Dialog open={!!priceIds} onOpenChange={(o) => !o && setPriceIds(null)}>
        <DialogContent title="Bulk price update" description={`Applies to every variant of ${priceIds?.length} product(s). Logged in the audit trail.`}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Price"><Select value={price.field} onChange={(e) => setPrice({ ...price, field: e.target.value })}><option value="sellingPrice">Selling price</option><option value="costPrice">Cost price</option></Select></Field>
            <Field label="Change"><Select value={price.mode} onChange={(e) => setPrice({ ...price, mode: e.target.value })}><option value="increase_percent">Increase %</option><option value="decrease_percent">Decrease %</option><option value="increase_amount">Increase ৳</option><option value="decrease_amount">Decrease ৳</option><option value="set">Set to ৳</option></Select></Field>
            <Field label="Value"><Input type="number" value={price.value} onChange={(e) => setPrice({ ...price, value: e.target.value })} /></Field>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setPriceIds(null)}>Cancel</Button><Button loading={bulkPrice.isPending} disabled={!price.value} onClick={() => bulkPrice.mutate()}>Apply</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog open={!!del} onOpenChange={(o) => !o && setDel(null)} title={`Delete “${del?.name}”?`} description="Products with orders or stock history are archived instead of deleted, so your records stay intact." destructive confirmLabel="Delete" loading={remove.isPending} onConfirm={() => del && remove.mutate(del.id)} />
    </div>
  );
}
