'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { PageHeader, Section } from '@/components/admin/kit';
import { VariantPicker, type VariantHit } from '@/components/admin/variant-picker';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { BD_DISTRICTS } from '@/lib/hooks';
import { money, uid } from '@/lib/utils';

interface Line { v: VariantHit; qty: number }
interface Quote { subtotal: string; itemDiscount: string; coupon: { code: string; discount: string } | null; couponError?: string; shippingCharge: string; grandTotal: string; lines: Array<{ variantId: string; issue?: string; unitPrice: string }> }

export default function NewOrder() {
  const router = useRouter();
  const [lines, setLines] = useState<Line[]>([]);
  const [key] = useState(uid());
  const [f, setF] = useState({ name: '', phone: '', altPhone: '', email: '', district: 'Dhaka', area: '', address: '', instructions: '', paymentMethod: 'COD', couponCode: '', note: '', channel: 'PHONE', shippingOverride: '', extraDiscount: '' });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const items = useMemo(() => lines.map((l) => ({ variantId: l.v.id, quantity: l.qty })), [lines]);
  const [debounced, setDebounced] = useState({ items, f });
  useEffect(() => {
    const t = setTimeout(() => setDebounced({ items, f }), 300);
    return () => clearTimeout(t);
  }, [items, f]);
  const quote = useQuery({
    queryKey: ['order-quote', debounced],
    enabled: debounced.items.length > 0,
    queryFn: () => api<Quote>('/admin/orders/quote', { body: { items: debounced.items, couponCode: debounced.f.couponCode || null, district: debounced.f.district, shippingOverride: debounced.f.shippingOverride === '' ? null : Number(debounced.f.shippingOverride), extraDiscount: debounced.f.extraDiscount === '' ? null : Number(debounced.f.extraDiscount) } }),
  });

  const create = useMutation({
    mutationFn: () =>
      api<{ id: string; orderNumber: string }>('/admin/orders', {
        body: { ...f, items, idempotencyKey: key, altPhone: f.altPhone || undefined, email: f.email || undefined, couponCode: f.couponCode || null, shippingOverride: f.shippingOverride === '' ? null : Number(f.shippingOverride), extraDiscount: f.extraDiscount === '' ? null : Number(f.extraDiscount) },
      }),
    onSuccess: (o) => {
      toast.success(`Order ${o.orderNumber} created — stock reserved`);
      router.push(`/admin/orders/${o.id}`);
    },
  });

  const add = (v: VariantHit) => {
    if (v.available <= 0) return toast.error(`${v.sku} is out of stock`);
    setLines((ls) => (ls.find((l) => l.v.id === v.id) ? ls.map((l) => (l.v.id === v.id ? { ...l, qty: Math.min(l.qty + 1, v.available) } : l)) : [...ls, { v, qty: 1 }]));
  };

  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/orders', label: 'Orders' }} title="New order" description="Phone, social or walk-in orders. Prices and stock are verified by the server; stock is reserved when you create the order." />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title="Products">
            <VariantPicker onPick={add} />
            <div className="mt-4 divide-y">
              {lines.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Search or scan to add items.</p>}
              {lines.map((l) => {
                const issue = quote.data?.lines.find((x) => x.variantId === l.v.id)?.issue;
                return (
                  <div key={l.v.id} className="flex items-center gap-3 py-3 text-[13px]">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{l.v.productName}</div>
                      <div className="text-xs text-muted-foreground">{l.v.color} / {l.v.size} · {l.v.sku} · {l.v.available} available</div>
                      {issue && <div className="text-xs text-danger">{issue}</div>}
                    </div>
                    <Input type="number" min={1} max={l.v.available} value={l.qty} onChange={(e) => setLines(lines.map((x) => (x.v.id === l.v.id ? { ...x, qty: Math.max(1, Number(e.target.value)) } : x)))} className="w-20" aria-label="Quantity" />
                    <span className="w-24 text-right tabular">{money(Number(quote.data?.lines.find((x) => x.variantId === l.v.id)?.unitPrice ?? l.v.sellingPrice) * l.qty)}</span>
                    <Button variant="ghost" size="icon-sm" onClick={() => setLines(lines.filter((x) => x.v.id !== l.v.id))} aria-label="Remove"><Trash2 /></Button>
                  </div>
                );
              })}
            </div>
          </Section>
          <Section title="Customer & delivery">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Customer name" required><Input value={f.name} onChange={set('name')} /></Field>
              <Field label="Phone" required hint="Existing customers are matched by phone"><Input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="01XXXXXXXXX" /></Field>
              <Field label="Alternative phone"><Input value={f.altPhone} onChange={set('altPhone')} inputMode="tel" /></Field>
              <Field label="Email"><Input type="email" value={f.email} onChange={set('email')} /></Field>
              <Field label="District" required><Select value={f.district} onChange={set('district')}>{BD_DISTRICTS.map((d) => <option key={d}>{d}</option>)}</Select></Field>
              <Field label="Area / thana" required><Input value={f.area} onChange={set('area')} /></Field>
              <Field label="Full address" required className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
              <Field label="Delivery instructions" className="sm:col-span-2"><Input value={f.instructions} onChange={set('instructions')} /></Field>
            </div>
          </Section>
        </div>
        <div className="space-y-5">
          <Section title="Payment & pricing">
            <div className="space-y-4">
              <Field label="Channel"><Select value={f.channel} onChange={set('channel')}><option value="PHONE">Phone</option><option value="SOCIAL">Social / Messenger</option><option value="ADMIN">Walk-in / other</option></Select></Field>
              <Field label="Payment method"><Select value={f.paymentMethod} onChange={set('paymentMethod')}><option value="COD">Cash on delivery</option><option value="BANK_TRANSFER">Bank transfer</option><option value="BKASH">bKash</option><option value="NAGAD">Nagad</option><option value="MANUAL">Other / manual</option></Select></Field>
              <Field label="Coupon code" error={quote.data?.couponError}><Input value={f.couponCode} onChange={set('couponCode')} className="uppercase" /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Delivery override (৳)"><Input type="number" value={f.shippingOverride} onChange={set('shippingOverride')} placeholder="Auto" /></Field>
                <Field label="Extra discount (৳)"><Input type="number" value={f.extraDiscount} onChange={set('extraDiscount')} placeholder="0" /></Field>
              </div>
              <Field label="Customer note"><Textarea rows={2} value={f.note} onChange={set('note')} /></Field>
            </div>
          </Section>
          <Section title="Summary">
            <div className="space-y-1.5 text-[13px]">
              <div className="flex justify-between"><span>Subtotal</span><span className="tabular">{money(quote.data?.subtotal ?? 0)}</span></div>
              <div className="flex justify-between text-muted-foreground"><span>Discounts</span><span className="tabular">−{money(Number(quote.data?.itemDiscount ?? 0) + Number(quote.data?.coupon?.discount ?? 0))}</span></div>
              <div className="flex justify-between text-muted-foreground"><span>Delivery</span><span className="tabular">{money(quote.data?.shippingCharge ?? 0)}</span></div>
              <div className="flex justify-between border-t pt-2 text-[15px] font-semibold"><span>Total</span><span className="tabular">{money(quote.data?.grandTotal ?? 0)}</span></div>
            </div>
            <Button className="mt-5 w-full" loading={create.isPending} disabled={!lines.length || !f.name || !f.phone || !f.area || f.address.length < 8} onClick={() => create.mutate()}>Create order</Button>
          </Section>
        </div>
      </div>
    </div>
  );
}
