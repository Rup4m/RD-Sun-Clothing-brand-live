'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { GripVertical, ImagePlus, Plus, Printer, Trash2, Wand2, X } from 'lucide-react';
import { PageHeader, Section, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Badge, Field, Input, Select, Switch, Textarea } from '@/components/ui/primitives';
import { api, download, errorMessage, ApiError } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useCategories } from '@/lib/hooks';
import { useQuery } from '@tanstack/react-query';
import { money } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface VariantRow { id?: string; size: string; color: string; colorHex: string; sku: string; barcode: string; costPrice: string; sellingPrice: string; reorderLevel: string; weightGrams: string; isActive: boolean; stock?: number }

const SIZE_PRESETS = { Apparel: ['S', 'M', 'L', 'XL', 'XXL'], 'Waist (in)': ['28', '30', '32', '34', '36', '38'], 'One size': ['OS'] };

export function ProductEditor({ product }: { product?: any }) {
  const router = useRouter();
  const qc = useQueryClient();
  const { data: me } = useMe();
  const cats = useCategories();
  const cols = useQuery({ queryKey: ['collections'], queryFn: () => api<Array<{ id: string; name: string }>>('/admin/collections') });
  const priceOk = can(me, 'pricing.write');

  const [f, setF] = useState(() => ({
    name: product?.name ?? '',
    slug: product?.slug ?? '',
    description: product?.description ?? '',
    categoryId: product?.categoryId ?? '',
    collectionId: product?.collectionId ?? '',
    brand: product?.brand ?? 'RD-Sun',
    gender: product?.gender ?? 'UNISEX',
    fabric: product?.fabric ?? '',
    careInstructions: product?.careInstructions ?? '',
    costPrice: product ? String(Number(product.costPrice)) : '',
    basePrice: product ? String(Number(product.basePrice)) : '',
    discountType: product?.discountType ?? 'NONE',
    discountValue: product ? String(Number(product.discountValue)) : '0',
    taxRate: product ? String(Number(product.taxRate)) : '0',
    taxInclusive: product?.taxInclusive ?? true,
    status: product?.status ?? 'DRAFT',
    isFeatured: product?.isFeatured ?? false,
    tags: (product?.tags ?? []).join(', '),
  }));
  const [variants, setVariants] = useState<VariantRow[]>(() =>
    (product?.variants ?? []).map((v: any) => ({ id: v.id, size: v.size, color: v.color, colorHex: v.colorHex ?? '', sku: v.sku, barcode: v.barcodes?.find((b: any) => b.isPrimary)?.code ?? '', costPrice: String(Number(v.costPrice)), sellingPrice: String(Number(v.sellingPrice)), reorderLevel: String(v.reorderLevel), weightGrams: String(v.weightGrams), isActive: v.isActive, stock: v.inventory?.reduce((a: number, i: any) => a + i.onHand, 0) ?? 0 })),
  );
  const [guide, setGuide] = useState<{ unit: 'in' | 'cm'; columns: string[]; rows: Array<{ size: string; values: string[] }> } | null>(product?.sizeGuide ?? null);
  const [gen, setGen] = useState({ sizes: 'S, M, L, XL', colors: 'Black, White' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const generate = () => {
    const sizes = gen.sizes.split(',').map((s) => s.trim()).filter(Boolean);
    const colors = gen.colors.split(',').map((s) => s.trim()).filter(Boolean);
    const existing = new Set(variants.map((v) => `${v.color.toLowerCase()}|${v.size.toLowerCase()}`));
    const add: VariantRow[] = [];
    for (const color of colors) for (const size of sizes) if (!existing.has(`${color.toLowerCase()}|${size.toLowerCase()}`)) add.push({ size, color, colorHex: '', sku: '', barcode: '', costPrice: f.costPrice, sellingPrice: f.basePrice, reorderLevel: '5', weightGrams: '300', isActive: true });
    if (!add.length) return toast.info('All combinations already exist');
    setVariants([...variants, ...add]);
  };

  const body = useMemo(() => ({
    ...f,
    slug: f.slug || null,
    collectionId: f.collectionId || null,
    fabric: f.fabric || null,
    careInstructions: f.careInstructions || null,
    costPrice: Number(f.costPrice || 0),
    basePrice: Number(f.basePrice || 0),
    discountValue: Number(f.discountValue || 0),
    taxRate: Number(f.taxRate || 0),
    tags: f.tags.split(',').map((t: string) => t.trim().toLowerCase()).filter(Boolean),
    sizeGuide: guide && guide.rows.length ? guide : null,
    variants: variants.map((v) => ({ id: v.id, size: v.size, color: v.color, colorHex: v.colorHex || null, sku: v.sku || null, barcode: v.barcode || null, costPrice: v.costPrice === '' ? null : Number(v.costPrice), sellingPrice: v.sellingPrice === '' ? null : Number(v.sellingPrice), reorderLevel: Number(v.reorderLevel || 0), weightGrams: Number(v.weightGrams || 0), isActive: v.isActive })),
  }), [f, variants, guide]);

  const save = useMutation({
    mutationFn: () => (product ? api<any>(`/admin/products/${product.id}`, { method: 'PUT', body }) : api<any>('/admin/products', { body })),
    onSuccess: (p) => {
      toast.success(product ? 'Product saved' : 'Product created');
      setErrors({});
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.setQueryData(['product', p.id], p);
      if (!product) router.replace(`/admin/products/${p.id}`);
      else setVariants(p.variants.map((v: any) => ({ id: v.id, size: v.size, color: v.color, colorHex: v.colorHex ?? '', sku: v.sku, barcode: v.barcodes?.find((b: any) => b.isPrimary)?.code ?? '', costPrice: String(Number(v.costPrice)), sellingPrice: String(Number(v.sellingPrice)), reorderLevel: String(v.reorderLevel), weightGrams: String(v.weightGrams), isActive: v.isActive, stock: v.inventory?.reduce((a: number, i: any) => a + i.onHand, 0) ?? 0 })));
    },
    onError: (e) => {
      if (e instanceof ApiError && e.issues) setErrors(Object.fromEntries(e.issues.map((i) => [i.path, i.message])));
      toast.error(errorMessage(e));
    },
  });

  const removeVariant = useMutation({
    mutationFn: (vid: string) => api(`/admin/products/${product.id}/variants/${vid}`, { method: 'DELETE' }),
    onSuccess: (_r, vid) => { setVariants(variants.filter((v) => v.id !== vid)); toast.success('Variant removed'); },
  });
  const [confirmDel, setConfirmDel] = useState<VariantRow | null>(null);
  const upd = (i: number, k: keyof VariantRow, v: string | boolean) => setVariants(variants.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const margin = Number(f.basePrice) > 0 ? ((Number(f.basePrice) - Number(f.costPrice || 0)) / Number(f.basePrice)) * 100 : 0;

  return (
    <div className="animate-fade-in pb-20">
      <PageHeader
        back={{ href: '/admin/products', label: 'Products' }}
        title={product ? product.name : 'New product'}
        description={product ? <span className="inline-flex items-center gap-2"><StatusBadge status={product.status} /> /{product.slug}</span> : 'Add the product, then generate its size × colour variants. Each variant gets its own SKU, barcode and stock.'}
        actions={
          <>
            {product && can(me, 'barcodes.print') && <Button variant="outline" size="sm" onClick={() => download('/admin/barcodes/labels', { method: 'POST', body: { items: product.variants.map((v: any) => ({ variantId: v.id, copies: 1 })) }, open: true }).catch((e) => toast.error(e.message))}><Printer /> Labels</Button>}
            {product?.status === 'ACTIVE' && <Button variant="outline" size="sm" asChild><a href={`/products/${product.slug}`} target="_blank" rel="noreferrer">View in store</a></Button>}
            <Button size="sm" loading={save.isPending} onClick={() => save.mutate()}>{product ? 'Save changes' : 'Create product'}</Button>
          </>
        }
      />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title="Details">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name" required error={errors.name} className="sm:col-span-2"><Input value={f.name} onChange={set('name')} /></Field>
              <Field label="Description" className="sm:col-span-2"><Textarea rows={5} value={f.description} onChange={set('description')} /></Field>
              <Field label="Category" required error={errors.categoryId}><Select value={f.categoryId} onChange={set('categoryId')}><option value="">Select…</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.parent ? `${c.parent.name} › ` : ''}{c.name}</option>)}</Select></Field>
              <Field label="Collection"><Select value={f.collectionId} onChange={set('collectionId')}><option value="">None</option>{cols.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
              <Field label="Gender"><Select value={f.gender} onChange={set('gender')}><option value="MEN">Men</option><option value="WOMEN">Women</option><option value="UNISEX">Unisex</option><option value="KIDS">Kids</option></Select></Field>
              <Field label="Brand"><Input value={f.brand} onChange={set('brand')} /></Field>
              <Field label="Fabric"><Input value={f.fabric} onChange={set('fabric')} placeholder="e.g. 100% cotton, 240 GSM" /></Field>
              <Field label="Tags" hint="Comma separated"><Input value={f.tags} onChange={set('tags')} /></Field>
              <Field label="Care instructions" className="sm:col-span-2"><Input value={f.careInstructions} onChange={set('careInstructions')} /></Field>
            </div>
          </Section>

          {product && <ImagesSection product={product} colors={[...new Set(variants.map((v) => v.color))]} />}

          <Section title={`Variants (${variants.length})`} description="Every size/colour is an independent stock item with its own SKU and barcode. Leave SKU/barcode blank to auto-generate.">
            <div className="mb-4 grid gap-3 rounded-lg border border-dashed p-3 sm:grid-cols-[1fr_1fr_auto]">
              <Field label="Sizes"><Input value={gen.sizes} onChange={(e) => setGen({ ...gen, sizes: e.target.value })} /></Field>
              <Field label="Colours"><Input value={gen.colors} onChange={(e) => setGen({ ...gen, colors: e.target.value })} /></Field>
              <div className="flex items-end gap-2">
                <Select className="w-32" onChange={(e) => e.target.value && setGen({ ...gen, sizes: SIZE_PRESETS[e.target.value as keyof typeof SIZE_PRESETS].join(', ') })} defaultValue=""><option value="">Presets</option>{Object.keys(SIZE_PRESETS).map((k) => <option key={k}>{k}</option>)}</Select>
                <Button variant="outline" onClick={generate}><Wand2 /> Generate</Button>
              </div>
            </div>
            {errors.variants && <p className="mb-2 text-xs text-danger">{errors.variants}</p>}
            <div className="-mx-5 overflow-x-auto">
              <table className="w-full min-w-[880px] text-[13px]">
                <thead><tr className="border-y bg-subtle/60 text-left text-xs text-muted-foreground"><th className="px-3 py-2 pl-5">Colour</th><th className="px-2">Hex</th><th className="px-2">Size</th><th className="px-2">SKU</th><th className="px-2">Barcode</th><th className="px-2">Cost ৳</th><th className="px-2">Price ৳</th><th className="px-2">Reorder</th><th className="px-2">g</th><th className="px-2">On</th><th className="px-2 text-right">Stock</th><th className="pr-5" /></tr></thead>
                <tbody>
                  {variants.map((v, i) => (
                    <tr key={v.id ?? i} className="border-b last:border-0">
                      <td className="py-1.5 pl-5 pr-1"><Input value={v.color} onChange={(e) => upd(i, 'color', e.target.value)} className="h-8 w-24" /></td>
                      <td className="px-1"><div className="flex items-center gap-1"><input type="color" value={v.colorHex || '#888888'} onChange={(e) => upd(i, 'colorHex', e.target.value)} className="h-7 w-7 cursor-pointer rounded border bg-transparent" aria-label="Colour swatch" /></div></td>
                      <td className="px-1"><Input value={v.size} onChange={(e) => upd(i, 'size', e.target.value)} className="h-8 w-16" /></td>
                      <td className="px-1"><Input value={v.sku} onChange={(e) => upd(i, 'sku', e.target.value)} className="h-8 w-40 font-mono text-xs" placeholder="Auto" /></td>
                      <td className="px-1"><Input value={v.barcode} onChange={(e) => upd(i, 'barcode', e.target.value)} className="h-8 w-36 font-mono text-xs" placeholder="Auto EAN-13" /></td>
                      <td className="px-1"><Input type="number" value={v.costPrice} disabled={!priceOk} onChange={(e) => upd(i, 'costPrice', e.target.value)} className="h-8 w-20" /></td>
                      <td className="px-1"><Input type="number" value={v.sellingPrice} disabled={!priceOk} onChange={(e) => upd(i, 'sellingPrice', e.target.value)} className="h-8 w-20" /></td>
                      <td className="px-1"><Input type="number" value={v.reorderLevel} onChange={(e) => upd(i, 'reorderLevel', e.target.value)} className="h-8 w-16" /></td>
                      <td className="px-1"><Input type="number" value={v.weightGrams} onChange={(e) => upd(i, 'weightGrams', e.target.value)} className="h-8 w-16" /></td>
                      <td className="px-1"><Switch checked={v.isActive} onCheckedChange={(c) => upd(i, 'isActive', c)} aria-label="Active" /></td>
                      <td className="px-2 text-right tabular text-muted-foreground">{v.id ? v.stock : '—'}</td>
                      <td className="pr-5 text-right"><Button variant="ghost" size="icon-sm" aria-label="Remove variant" onClick={() => (v.id ? setConfirmDel(v) : setVariants(variants.filter((_, j) => j !== i)))}><X /></Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setVariants([...variants, { size: '', color: '', colorHex: '', sku: '', barcode: '', costPrice: f.costPrice, sellingPrice: f.basePrice, reorderLevel: '5', weightGrams: '300', isActive: true }])}><Plus /> Add variant</Button>
          </Section>

          <SizeGuideSection guide={guide} setGuide={setGuide} sizes={[...new Set(variants.map((v) => v.size).filter(Boolean))]} />
        </div>

        <div className="space-y-5">
          <Section title="Status">
            <div className="space-y-4">
              <Field label="Visibility"><Select value={f.status} onChange={set('status')}><option value="DRAFT">Draft — hidden from store</option><option value="ACTIVE">Active — visible in store</option><option value="ARCHIVED">Archived</option></Select></Field>
              <label className="flex items-center justify-between text-[13px]">Featured on home page <Switch checked={f.isFeatured} onCheckedChange={(c) => setF({ ...f, isFeatured: c })} /></label>
            </div>
          </Section>
          <Section title="Pricing" description={!priceOk ? 'You can view but not change prices.' : 'Variant prices default to these values.'}>
            <div className="grid grid-cols-2 gap-4">
              <Field label="Cost price ৳" error={errors.costPrice}><Input type="number" value={f.costPrice} disabled={!priceOk} onChange={set('costPrice')} /></Field>
              <Field label="Selling price ৳" error={errors.basePrice}><Input type="number" value={f.basePrice} disabled={!priceOk} onChange={set('basePrice')} /></Field>
              <Field label="Discount"><Select value={f.discountType} disabled={!priceOk} onChange={set('discountType')}><option value="NONE">None</option><option value="PERCENT">Percent</option><option value="FIXED">Fixed ৳</option></Select></Field>
              <Field label="Discount value" error={errors.discountValue}><Input type="number" value={f.discountValue} disabled={!priceOk || f.discountType === 'NONE'} onChange={set('discountValue')} /></Field>
              <Field label="VAT %"><Input type="number" value={f.taxRate} disabled={!priceOk} onChange={set('taxRate')} /></Field>
              <label className="flex items-end gap-2 pb-2 text-[13px]"><Switch checked={f.taxInclusive} disabled={!priceOk} onCheckedChange={(c) => setF({ ...f, taxInclusive: c })} /> VAT included</label>
            </div>
            {Number(f.basePrice) > 0 && <div className="mt-4 flex justify-between rounded-md bg-muted px-3 py-2 text-xs"><span>Gross margin at list price</span><span className="tabular font-medium">{margin.toFixed(1)}% · {money(Number(f.basePrice) - Number(f.costPrice || 0))}</span></div>}
          </Section>
          <Section title="SEO">
            <Field label="URL slug" hint="Auto-generated from the name if empty" error={errors.slug}><Input value={f.slug} onChange={set('slug')} placeholder="oversized-tee" /></Field>
          </Section>
          {product && (
            <Section title="Stock by warehouse">
              <ul className="space-y-2 text-[13px]">
                {Object.entries(product.variants.flatMap((v: any) => v.inventory).reduce((a: Record<string, number>, i: any) => ({ ...a, [i.warehouse.code]: (a[i.warehouse.code] ?? 0) + i.onHand - i.reserved }), {})).map(([k, v]) => <li key={k} className="flex justify-between"><span>{k}</span><span className="tabular">{String(v)} available</span></li>)}
              </ul>
              <Button variant="link" size="sm" className="mt-2" onClick={() => router.push(`/admin/inventory?q=${encodeURIComponent(product.name)}`)}>Manage stock →</Button>
            </Section>
          )}
        </div>
      </div>
      <ConfirmDialog open={!!confirmDel} onOpenChange={(o) => !o && setConfirmDel(null)} title={`Remove ${confirmDel?.color} / ${confirmDel?.size}?`} description="Variants with sales or stock history are deactivated instead of deleted. Variants holding stock cannot be removed." destructive confirmLabel="Remove" loading={removeVariant.isPending} onConfirm={() => { if (confirmDel?.id) removeVariant.mutate(confirmDel.id, { onSettled: () => setConfirmDel(null) }); }} />
    </div>
  );
}

function ImagesSection({ product, colors }: { product: any; colors: string[] }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<any[]>(product.images);
  const [uploading, setUploading] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const upload = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      if (file.size > 5 * 1024 * 1024) { toast.error(`${file.name} is larger than 5 MB`); continue; }
      setUploading((n) => n + 1);
      try {
        const fd = new FormData();
        fd.append('file', file);
        const img = await api<any>(`/admin/products/${product.id}/images`, { body: fd });
        setImages((x) => [...x, img]);
      } catch (e) {
        toast.error(errorMessage(e));
      } finally {
        setUploading((n) => n - 1);
      }
    }
    qc.invalidateQueries({ queryKey: ['product', product.id] });
  };
  const reorder = async (from: number, to: number) => {
    const next = [...images];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    setImages(next);
    await api(`/admin/products/${product.id}/images/order`, { method: 'PUT', body: { ids: next.map((i) => i.id) } }).catch((e) => toast.error(errorMessage(e)));
  };
  const remove = async (id: string) => {
    await api(`/admin/products/${product.id}/images/${id}`, { method: 'DELETE' });
    setImages(images.filter((i) => i.id !== id));
  };
  const setColor = async (id: string, color: string) => {
    await api(`/admin/products/${product.id}/images/${id}`, { method: 'PATCH', body: { color: color || null } });
    setImages(images.map((i) => (i.id === id ? { ...i, color } : i)));
  };
  return (
    <Section title="Images" description="First image is the cover. Drag to reorder. Tag an image with a colour to show it when that colour is selected. JPEG/PNG/WEBP/AVIF, max 5 MB.">
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
        {images.map((img, i) => (
          <div key={img.id} draggable onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => drag !== null && drag !== i && reorder(drag, i)} className="group relative overflow-hidden rounded-lg border bg-muted">
            <img src={img.url} alt={img.alt ?? ''} className="aspect-[3/4] w-full object-cover" />
            {i === 0 && <Badge tone="brand" className="absolute left-1.5 top-1.5">Cover</Badge>}
            <GripVertical className="absolute right-1.5 top-1.5 h-4 w-4 text-white opacity-0 drop-shadow group-hover:opacity-100" />
            <button onClick={() => remove(img.id)} className="absolute bottom-9 right-1.5 rounded bg-black/60 p-1 text-white opacity-0 group-hover:opacity-100" aria-label="Delete image"><Trash2 className="h-3.5 w-3.5" /></button>
            <select value={img.color ?? ''} onChange={(e) => setColor(img.id, e.target.value)} className="w-full border-t bg-card px-1.5 py-1 text-[11px]" aria-label="Image colour">
              <option value="">All colours</option>
              {colors.map((c) => <option key={c}>{c}</option>)}
            </select>
          </div>
        ))}
        <button onClick={() => input.current?.click()} className="grid aspect-[3/4] place-items-center rounded-lg border border-dashed text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); upload(e.dataTransfer.files); }}>
          <div className="text-center text-xs"><ImagePlus className="mx-auto mb-1 h-5 w-5" />{uploading ? `Uploading ${uploading}…` : 'Add images'}</div>
        </button>
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden onChange={(e) => upload(e.target.files)} />
    </Section>
  );
}

function SizeGuideSection({ guide, setGuide, sizes }: { guide: any; setGuide: (g: any) => void; sizes: string[] }) {
  if (!guide) {
    return (
      <Section title="Size guide" description="Shown on the product page.">
        <Button variant="outline" size="sm" onClick={() => setGuide({ unit: 'in', columns: ['Chest', 'Length'], rows: sizes.map((s) => ({ size: s, values: ['', ''] })) })}><Plus /> Add size guide</Button>
      </Section>
    );
  }
  return (
    <Section title="Size guide" action={<Button variant="ghost" size="xs" onClick={() => setGuide(null)}>Remove</Button>}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Select value={guide.unit} onChange={(e) => setGuide({ ...guide, unit: e.target.value })} className="w-24"><option value="in">inches</option><option value="cm">cm</option></Select>
        <Input placeholder="Measurements, comma separated" value={guide.columns.join(', ')} onChange={(e) => { const c = e.target.value.split(',').map((x: string) => x.trim()); setGuide({ ...guide, columns: c, rows: guide.rows.map((r: any) => ({ ...r, values: c.map((_: string, i: number) => r.values[i] ?? '') })) }); }} className="flex-1" />
        <Button variant="outline" size="sm" onClick={() => setGuide({ ...guide, rows: [...guide.rows, { size: '', values: guide.columns.map(() => '') }] })}><Plus /> Row</Button>
      </div>
      <table className="w-full text-[13px]">
        <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Size</th>{guide.columns.map((c: string) => <th key={c} className="py-1">{c}</th>)}<th /></tr></thead>
        <tbody>
          {guide.rows.map((r: any, i: number) => (
            <tr key={i}>
              <td className="py-1 pr-2"><Input className="h-8 w-20" value={r.size} onChange={(e) => setGuide({ ...guide, rows: guide.rows.map((x: any, j: number) => (j === i ? { ...x, size: e.target.value } : x)) })} /></td>
              {r.values.map((v: string, k: number) => <td key={k} className="py-1 pr-2"><Input className="h-8" value={v} onChange={(e) => setGuide({ ...guide, rows: guide.rows.map((x: any, j: number) => (j === i ? { ...x, values: x.values.map((y: string, m: number) => (m === k ? e.target.value : y)) } : x)) })} /></td>)}
              <td><Button variant="ghost" size="icon-sm" onClick={() => setGuide({ ...guide, rows: guide.rows.filter((_: any, j: number) => j !== i) })} aria-label="Remove row"><X /></Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
