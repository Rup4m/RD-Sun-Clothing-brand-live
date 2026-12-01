'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { PageHeader, Section } from '@/components/admin/kit';
import { VariantPicker, type VariantHit } from '@/components/admin/variant-picker';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { useWarehouses } from '@/lib/hooks';
import { money } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function NewPO() {
  const router = useRouter();
  const whs = useWarehouses();
  const suppliers = useQuery({ queryKey: ['suppliers-all'], queryFn: () => api<{ items: any[] }>('/admin/purchasing/suppliers?pageSize=200') });
  const [f, setF] = useState({ supplierId: '', warehouseId: '', expectedDate: '', shippingCost: '0', otherCost: '0', note: '' });
  const [lines, setLines] = useState<Array<{ v: VariantHit; qty: number; cost: number }>>([]);
  const sub = lines.reduce((a, l) => a + l.qty * l.cost, 0);
  const m = useMutation({ mutationFn: () => api<{ id: string }>('/admin/purchasing/orders', { body: { ...f, warehouseId: f.warehouseId || whs.data?.find((w) => w.isDefault)?.id, expectedDate: f.expectedDate || null, shippingCost: Number(f.shippingCost), otherCost: Number(f.otherCost), items: lines.map((l) => ({ variantId: l.v.id, quantity: l.qty, unitCost: l.cost })) } }), onSuccess: (p) => { toast.success('Purchase order drafted'); router.push(`/admin/purchasing/orders/${p.id}`); } });
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/purchasing', label: 'Purchasing' }} title="New purchase order" />
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Items" className="lg:col-span-2">
          <VariantPicker showCost onPick={(v) => !lines.find((l) => l.v.id === v.id) && setLines([...lines, { v, qty: 10, cost: Number(v.costPrice) }])} />
          <table className="mt-4 w-full text-[13px]">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Variant</th><th className="w-24">Qty</th><th className="w-28">Unit cost ৳</th><th className="w-24 text-right">Total</th><th className="w-10" /></tr></thead>
            <tbody>
              {lines.length === 0 && <tr><td colSpan={5} className="py-8 text-center text-muted-foreground">Add the variants you are ordering.</td></tr>}
              {lines.map((l, i) => (
                <tr key={l.v.id} className="border-t">
                  <td className="py-2"><div className="font-medium">{l.v.productName}</div><div className="text-xs text-muted-foreground">{l.v.color}/{l.v.size} · {l.v.sku}</div></td>
                  <td><Input type="number" min={1} className="h-8" value={l.qty} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Math.max(1, Number(e.target.value)) } : x)))} /></td>
                  <td><Input type="number" min={0} className="h-8" value={l.cost} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, cost: Number(e.target.value) } : x)))} /></td>
                  <td className="text-right tabular">{money(l.qty * l.cost)}</td>
                  <td><Button size="icon-sm" variant="ghost" onClick={() => setLines(lines.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 /></Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="Order">
          <div className="space-y-4">
            <Field label="Supplier" required><Select value={f.supplierId} onChange={(e) => setF({ ...f, supplierId: e.target.value })}><option value="">Select…</option>{suppliers.data?.items.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
            <Field label="Receive into"><Select value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })}><option value="">Default warehouse</option>{whs.data?.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select></Field>
            <Field label="Expected delivery"><Input type="date" value={f.expectedDate} onChange={(e) => setF({ ...f, expectedDate: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3"><Field label="Shipping ৳"><Input type="number" value={f.shippingCost} onChange={(e) => setF({ ...f, shippingCost: e.target.value })} /></Field><Field label="Other costs ৳"><Input type="number" value={f.otherCost} onChange={(e) => setF({ ...f, otherCost: e.target.value })} /></Field></div>
            <Field label="Note"><Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <div className="space-y-1 border-t pt-3 text-[13px]">
              <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular">{money(sub)}</span></div>
              <div className="flex justify-between font-semibold"><span>Total</span><span className="tabular">{money(sub + Number(f.shippingCost || 0) + Number(f.otherCost || 0))}</span></div>
              <p className="text-xs text-muted-foreground">Shipping and other costs are spread across units as landed cost when goods are received.</p>
            </div>
            <Button className="w-full" loading={m.isPending} disabled={!f.supplierId || !lines.length} onClick={() => m.mutate()}>Create draft PO</Button>
          </div>
        </Section>
      </div>
    </div>
  );
}
