'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Barcode, Printer, Trash2 } from 'lucide-react';
import { InventoryTabs } from '@/components/admin/inventory-tabs';
import { PageHeader, Section } from '@/components/admin/kit';
import { VariantPicker, type VariantHit } from '@/components/admin/variant-picker';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Switch } from '@/components/ui/primitives';
import { api, download } from '@/lib/api';

export default function Labels() {
  const [items, setItems] = useState<Array<{ v: VariantHit; copies: number }>>([]);
  const [template, setTemplate] = useState('thermal-50x30');
  const [showPrice, setShowPrice] = useState(true);
  const [withQr, setWithQr] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const gen = useMutation({ mutationFn: () => api<{ generated: number }>('/admin/barcodes/generate', { body: {} }), onSuccess: (r) => toast.success(r.generated ? `Generated ${r.generated} missing barcodes` : 'Every variant already has a barcode') });
  const print = async (format: 'pdf' | 'zpl') => {
    setBusy(format);
    try {
      await download('/admin/barcodes/labels', { method: 'POST', body: { items: items.map((i) => ({ variantId: i.v.id, copies: i.copies })), template, format, showPrice, withQr }, open: format === 'pdf', filename: format === 'zpl' ? 'labels.zpl' : undefined });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const total = items.reduce((a, i) => a + i.copies, 0);
  return (
    <div className="animate-fade-in">
      <PageHeader title="Inventory" description="Print SKU / barcode / QR labels for any variant." actions={<Button variant="outline" size="sm" loading={gen.isPending} onClick={() => gen.mutate()}><Barcode /> Generate missing barcodes</Button>} />
      <InventoryTabs />
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Labels to print" className="lg:col-span-2">
          <VariantPicker onPick={(v) => setItems((x) => (x.find((i) => i.v.id === v.id) ? x : [...x, { v, copies: Math.max(1, v.onHand) }]))} placeholder="Search or scan variants to add…" />
          <div className="mt-4 divide-y">
            {items.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">Add variants. Copies default to the on-hand quantity.</p>}
            {items.map((i) => (
              <div key={i.v.id} className="flex items-center gap-3 py-2.5 text-[13px]">
                <div className="min-w-0 flex-1"><div className="truncate font-medium">{i.v.productName}</div><div className="text-xs text-muted-foreground">{i.v.color} / {i.v.size} · <span className="font-mono">{i.v.sku}</span> · {i.v.barcode ?? 'no barcode'}</div></div>
                <Input type="number" min={1} max={500} value={i.copies} onChange={(e) => setItems(items.map((x) => (x.v.id === i.v.id ? { ...x, copies: Math.max(1, Math.min(500, Number(e.target.value))) } : x)))} className="w-20" aria-label="Copies" />
                <Button size="icon-sm" variant="ghost" onClick={() => setItems(items.filter((x) => x.v.id !== i.v.id))} aria-label="Remove"><Trash2 /></Button>
              </div>
            ))}
          </div>
        </Section>
        <Section title="Format">
          <div className="space-y-4">
            <Field label="Template"><Select value={template} onChange={(e) => setTemplate(e.target.value)}><option value="thermal-50x30">Thermal 50 × 30 mm</option><option value="thermal-38x25">Thermal 38 × 25 mm</option><option value="a4-3x8">A4 sheet (3 × 8)</option></Select></Field>
            <label className="flex items-center justify-between text-[13px]">Show price <Switch checked={showPrice} onCheckedChange={setShowPrice} /></label>
            <label className="flex items-center justify-between text-[13px]">Include QR code <Switch checked={withQr} onCheckedChange={setWithQr} /></label>
            <p className="text-xs text-muted-foreground">Labels include brand, product, size, colour, SKU, barcode (EAN-13 / Code 128) and price. QR codes link to an opaque token: the public sees only the product page; staff scanning it see stock.</p>
            <div className="space-y-2 border-t pt-4">
              <Button className="w-full" disabled={!items.length} loading={busy === 'pdf'} onClick={() => print('pdf')}><Printer /> Print PDF ({total})</Button>
              <Button className="w-full" variant="outline" disabled={!items.length} loading={busy === 'zpl'} onClick={() => print('zpl')}>Download ZPL (Zebra)</Button>
            </div>
          </div>
        </Section>
      </div>
    </div>
  );
}
