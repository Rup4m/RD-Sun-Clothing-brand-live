'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink, PackageSearch } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, Skeleton } from '@/components/ui/primitives';
import { CUSTOMER_LABEL, OrderProgress } from '@/components/store/order-status';
import { api, errorMessage } from '@/lib/api';
import { date, money, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Track() {
  const sp = useSearchParams();
  const token = sp.get('token');
  const [order, setOrder] = useState(sp.get('order') ?? '');
  const [phone, setPhone] = useState('');
  const [submitted, setSubmitted] = useState<{ order: string; phone: string } | null>(null);
  const q = useQuery({
    queryKey: ['track', token, submitted],
    queryFn: () => api<any>(token ? `/store/track?token=${encodeURIComponent(token)}` : `/store/track?order=${encodeURIComponent(submitted!.order)}&phone=${encodeURIComponent(submitted!.phone)}`),
    enabled: !!token || !!submitted,
    retry: false,
  });
  const pay = useMutation({ mutationFn: () => api<{ redirectUrl: string }>(`/store/orders/${q.data.orderNumber}/pay`, { body: { token } }), onSuccess: (r) => (window.location.href = r.redirectUrl), onError: (e) => toast.error(errorMessage(e)) });
  const t = q.data;
  return (
    <div className="container max-w-3xl py-12">
      <h1 className="text-3xl font-light tracking-tight">Track your order</h1>
      {!token && (
        <form onSubmit={(e) => { e.preventDefault(); setSubmitted({ order: order.trim(), phone: phone.trim() }); }} className="mt-6 grid gap-4 rounded-xl border p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Order number"><Input value={order} onChange={(e) => setOrder(e.target.value.toUpperCase())} placeholder="RDS-2026-000123" required /></Field>
          <Field label="Phone used at checkout"><Input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" required /></Field>
          <Button type="submit" loading={q.isFetching}>Track</Button>
        </form>
      )}
      {q.isPending && (token || submitted) && <Skeleton className="mt-8 h-72 rounded-xl" />}
      {q.error && <p className="mt-6 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">{errorMessage(q.error)}</p>}
      {!t && !(token || submitted) && !q.error && <div className="mt-16 text-center text-muted-foreground"><PackageSearch className="mx-auto h-8 w-8" /><p className="mt-3 text-sm">Enter your order number and phone number.</p></div>}
      {t && (
        <div className="mt-8 space-y-6 animate-fade-in">
          <div className="rounded-xl border p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2"><div><div className="text-xs text-muted-foreground">Order</div><div className="text-lg font-medium tabular">{t.orderNumber}</div></div><div className="text-right"><div className="text-xs text-muted-foreground">Status</div><div className="text-lg font-medium">{CUSTOMER_LABEL[t.status] ?? titleCase(t.status)}</div></div></div>
            <div className="mt-8"><OrderProgress status={t.status} timeline={t.timeline} /></div>
            {t.canPay && <div className="mt-6 rounded-lg bg-warning-soft p-4 text-[13px]"><p>Payment for this order hasn’t been completed yet.</p><Button size="sm" className="mt-3" loading={pay.isPending} onClick={() => pay.mutate()}>Complete payment</Button></div>}
          </div>
          {t.shipment && (
            <div className="rounded-xl border p-6">
              <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-sm font-medium">{t.shipment.courier}</div>{t.shipment.trackingUrl ? <a className="inline-flex items-center gap-1 text-sm link" href={t.shipment.trackingUrl} target="_blank" rel="noreferrer">{t.shipment.trackingCode}<ExternalLink className="h-3.5 w-3.5" /></a> : <span className="font-mono text-sm">{t.shipment.trackingCode}</span>}</div>
              <ul className="mt-4 space-y-3 border-l pl-4">{t.shipment.events.map((e: any, i: number) => <li key={i} className="text-[13px]"><div>{e.message ?? titleCase(e.status)}</div><div className="text-xs text-muted-foreground">{date(e.occurredAt, true)}</div></li>)}</ul>
            </div>
          )}
          <div className="rounded-xl border p-6">
            <div className="mb-3 text-sm font-medium">Items</div>
            <ul className="space-y-3">{t.items.map((i: any, idx: number) => <li key={idx} className="flex justify-between text-[13px]"><span>{i.productName} · {i.variantLabel} × {i.quantity}</span><span className="tabular">{money(i.lineTotal)}</span></li>)}</ul>
            <div className="mt-4 flex justify-between border-t pt-3 text-sm font-medium"><span>Total</span><span className="tabular">{money(t.grandTotal)}</span></div>
            {t.due > 0 && t.status !== 'CANCELLED' && <div className="mt-1 flex justify-between text-[13px] text-muted-foreground"><span>{t.paymentMethod === 'COD' ? 'Pay on delivery' : 'Due'}</span><span className="tabular">{money(t.due)}</span></div>}
            <div className="mt-4 text-xs text-muted-foreground">Delivering to {t.shipTo.name} · {t.shipTo.area}, {t.shipTo.district} · {t.shipTo.phone}</div>
          </div>
          <p className="text-center text-xs text-muted-foreground">Questions? <Link href="/contact" className="underline">Contact us</Link> with your order number.</p>
        </div>
      )}
    </div>
  );
}
