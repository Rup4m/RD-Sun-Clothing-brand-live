'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink } from 'lucide-react';
import { AccountShell } from '@/components/store/account-nav';
import { CUSTOMER_LABEL, OrderProgress } from '@/components/store/order-status';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Field, Input, Select, Skeleton } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';
import { date, money, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function MyOrder({ params }: { params: Promise<{ orderNumber: string }> }) {
  const { orderNumber } = use(params);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['my-order', orderNumber], queryFn: () => api<any>(`/account/orders/${orderNumber}`) });
  const [cancel, setCancel] = useState(false);
  const [reason, setReason] = useState('');
  const [ret, setRet] = useState(false);
  const doCancel = useMutation({ mutationFn: () => api(`/account/orders/${orderNumber}/cancel`, { body: { reason } }), onSuccess: () => { toast.success('Order cancelled'); setCancel(false); qc.invalidateQueries({ queryKey: ['my-order', orderNumber] }); }, onError: (e) => toast.error(errorMessage(e)) });
  const o = q.data;
  return (
    <AccountShell title={`Order ${orderNumber}`}>
      {!o ? <Skeleton className="h-80 rounded-xl" /> : (
        <div className="space-y-6">
          <div className="rounded-xl border p-6">
            <div className="mb-6 flex flex-wrap items-center justify-between gap-2"><span className="text-sm">{CUSTOMER_LABEL[o.status] ?? titleCase(o.status)}</span><span className="text-xs text-muted-foreground">Placed {date(o.createdAt, true)}</span></div>
            <OrderProgress status={o.status} timeline={o.history.map((h: any) => ({ status: h.toStatus, at: h.createdAt }))} />
            <div className="mt-6 flex flex-wrap gap-2">
              {o.cancellable && <Button variant="outline" size="sm" onClick={() => setCancel(true)}>Cancel order</Button>}
              {o.returnable && <Button variant="outline" size="sm" onClick={() => setRet(true)}>Request return / exchange</Button>}
              <Button variant="ghost" size="sm" asChild><Link href={`/track?token=${o.trackingToken}`}>Public tracking link</Link></Button>
            </div>
          </div>
          {o.shipments[0] && (
            <div className="rounded-xl border p-6 text-[13px]">
              <div className="flex justify-between"><span className="font-medium">{o.shipments[0].provider.name}</span>{o.shipments[0].trackingCode && (o.shipments[0].provider.trackingUrl ? <a href={o.shipments[0].provider.trackingUrl.replace('{code}', o.shipments[0].trackingCode)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 link">{o.shipments[0].trackingCode}<ExternalLink className="h-3 w-3" /></a> : <span className="font-mono">{o.shipments[0].trackingCode}</span>)}</div>
              <ul className="mt-3 space-y-2 border-l pl-4">{o.shipments[0].events.map((e: any) => <li key={e.id}>{e.message ?? titleCase(e.status)} <span className="text-xs text-muted-foreground">· {date(e.occurredAt, true)}</span></li>)}</ul>
            </div>
          )}
          {o.notes.length > 0 && <div className="rounded-xl border p-6 text-[13px]"><div className="mb-2 font-medium">Messages from RD-Sun</div>{o.notes.map((n: any) => <p key={n.id} className="mb-2">{n.body} <span className="text-xs text-muted-foreground">· {date(n.createdAt)}</span></p>)}</div>}
          <div className="rounded-xl border p-6">
            <ul className="divide-y">{o.items.map((i: any) => <li key={i.id} className="flex gap-3 py-3 text-[13px]"><div className="h-16 w-12 overflow-hidden rounded bg-muted">{i.imageUrl && <img src={i.imageUrl} alt="" className="h-full w-full object-cover" />}</div><div className="flex-1"><div>{i.productName}</div><div className="text-muted-foreground">{i.variantLabel} × {i.quantity}{i.returnedQty > 0 && ` · ${i.returnedQty} returned`}</div></div><span className="tabular">{money(i.lineTotal)}</span></li>)}</ul>
            <div className="mt-3 space-y-1 border-t pt-3 text-[13px]">
              <div className="flex justify-between text-muted-foreground"><span>Delivery</span><span>{money(o.shippingCharge)}</span></div>
              {Number(o.couponDiscount) > 0 && <div className="flex justify-between text-muted-foreground"><span>Coupon</span><span>−{money(o.couponDiscount)}</span></div>}
              <div className="flex justify-between font-medium"><span>Total</span><span>{money(o.grandTotal)}</span></div>
              <div className="flex justify-between text-muted-foreground"><span>Payment</span><span>{o.paymentMethod} · {titleCase(o.paymentStatus)}</span></div>
            </div>
            <div className="mt-4 text-xs text-muted-foreground">Delivery to {o.shippingName}, {o.shippingAddress}, {o.shippingArea}, {o.shippingDistrict} · {o.shippingPhone}</div>
          </div>
          {o.returns.length > 0 && <div className="rounded-xl border p-6 text-[13px]"><div className="mb-2 font-medium">Returns</div>{o.returns.map((r: any) => <div key={r.returnNo} className="flex justify-between"><span>{r.returnNo} · {titleCase(r.type)}</span><span>{titleCase(r.status)}</span></div>)}</div>}
        </div>
      )}
      <ConfirmDialog open={cancel} onOpenChange={setCancel} title="Cancel this order?" description="Orders can be cancelled until they are being prepared." destructive confirmLabel="Cancel order" loading={doCancel.isPending} onConfirm={() => (reason.length >= 3 ? doCancel.mutate() : toast.error('Tell us why (helps us improve)'))}>
        <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Ordered the wrong size" /></Field>
      </ConfirmDialog>
      {ret && o && <ReturnRequest order={o} onClose={() => { setRet(false); qc.invalidateQueries({ queryKey: ['my-order', orderNumber] }); }} />}
    </AccountShell>
  );
}

function ReturnRequest({ order, onClose }: { order: any; onClose: () => void }) {
  const [type, setType] = useState<'RETURN' | 'EXCHANGE'>('RETURN');
  const [reason, setReason] = useState('Size does not fit');
  const [note, setNote] = useState('');
  const [sel, setSel] = useState<Record<string, { quantity: number; exchangeVariantId?: string; condition?: string }>>({});
  const products = useQuery({
    queryKey: ['exchange-variants', order.orderNumber],
    enabled: type === 'EXCHANGE',
    queryFn: async () => {
      const out: Record<string, any> = {};
      for (const it of order.items) {
        if (out[it.productId] || !it.product?.slug) continue;
        out[it.productId] = await api<any>(`/store/products/${it.product.slug}`).catch(() => null);
      }
      return out;
    },
  });
  const m = useMutation({ mutationFn: () => api('/account/returns', { body: { orderNumber: order.orderNumber, type, reason, note: note || undefined, items: Object.entries(sel).filter(([, v]) => v.quantity > 0).map(([orderItemId, v]) => ({ orderItemId, ...v })) } }), onSuccess: () => { toast.success('Request submitted — we’ll be in touch'); onClose(); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Return or exchange" size="lg" description="Items must be unworn with tags attached. Choose what to send back.">
        <div className="space-y-4">
          <div className="flex gap-2">{(['RETURN', 'EXCHANGE'] as const).map((t) => <Button key={t} size="sm" variant={type === t ? 'default' : 'outline'} onClick={() => setType(t)}>{t === 'RETURN' ? 'Return for refund' : 'Exchange size / colour'}</Button>)}</div>
          {order.items.filter((i: any) => i.quantity > i.returnedQty).map((i: any) => {
            const variants = products.data?.[i.productId]?.variants?.filter((v: any) => v.stock !== 'out' && v.id !== i.variantId) ?? [];
            return (
              <div key={i.id} className="rounded-lg border p-3 text-[13px]">
                <div className="flex items-center justify-between gap-3"><span>{i.productName} · {i.variantLabel}</span><Select className="w-20" value={sel[i.id]?.quantity ?? 0} onChange={(e) => setSel({ ...sel, [i.id]: { ...sel[i.id], quantity: Number(e.target.value) } })}>{Array.from({ length: i.quantity - i.returnedQty + 1 }).map((_, n) => <option key={n} value={n}>{n}</option>)}</Select></div>
                {type === 'EXCHANGE' && (sel[i.id]?.quantity ?? 0) > 0 && <Select className="mt-2" value={sel[i.id]?.exchangeVariantId ?? ''} onChange={(e) => setSel({ ...sel, [i.id]: { ...sel[i.id], exchangeVariantId: e.target.value } })}><option value="">Choose replacement…</option>{variants.map((v: any) => <option key={v.id} value={v.id}>{v.color} / {v.size}</option>)}</Select>}
              </div>
            );
          })}
          <Field label="Reason"><Select value={reason} onChange={(e) => setReason(e.target.value)}>{['Size does not fit', 'Different from pictures', 'Quality issue / defect', 'Wrong item received', 'Changed my mind'].map((r) => <option key={r}>{r}</option>)}</Select></Field>
          <Field label="Anything else?"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!Object.values(sel).some((v) => v.quantity > 0) || (type === 'EXCHANGE' && Object.values(sel).some((v) => v.quantity > 0 && !v.exchangeVariantId))} onClick={() => m.mutate()}>Submit request</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
