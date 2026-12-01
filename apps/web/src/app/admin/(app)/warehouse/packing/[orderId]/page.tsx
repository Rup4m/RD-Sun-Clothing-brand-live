'use client';

import Link from 'next/link';
import { use, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Printer, RotateCcw, Truck } from 'lucide-react';
import { DetailSkeleton, ErrorState, Money, PageHeader, Section, StatusBadge } from '@/components/admin/kit';
import { ScanInput, beep } from '@/components/admin/scan-input';
import { Button } from '@/components/ui/button';
import { Field, Input, Switch } from '@/components/ui/primitives';
import { api, download, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function PackOrder({ params }: { params: Promise<{ orderId: string }> }) {
  const { orderId } = use(params);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['pack', orderId], queryFn: () => api<any>(`/admin/fulfilment/packing/${orderId}`) });
  const [scanned, setScanned] = useState<string[]>([]);
  const [verify, setVerify] = useState(true);
  const [dims, setDims] = useState({ weightGrams: '', lengthCm: '', widthCm: '', heightCm: '', packageCount: '1' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const items = q.data?.items ?? [];
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const code of scanned) {
      const it = items.find((i: any) => i.variant.barcodes[0]?.code === code || i.sku === code.toUpperCase());
      if (it) m.set(it.id, (m.get(it.id) ?? 0) + 1);
    }
    return m;
  }, [scanned, items]);
  const allScanned = items.length > 0 && items.every((i: any) => (counts.get(i.id) ?? 0) === i.quantity);
  const confirm = useMutation({
    mutationFn: () => api(`/admin/fulfilment/packing/${orderId}/confirm`, { body: { scanned: verify ? scanned : undefined, weightGrams: Number(dims.weightGrams || q.data?.estimatedWeightGrams) || undefined, lengthCm: Number(dims.lengthCm) || undefined, widthCm: Number(dims.widthCm) || undefined, heightCm: Number(dims.heightCm) || undefined, packageCount: Number(dims.packageCount) || 1 } }),
    onSuccess: () => { toast.success('Packed — order is ready for pickup'); qc.invalidateQueries({ queryKey: ['pack', orderId] }); qc.invalidateQueries({ queryKey: ['packing'] }); },
  });
  const reopen = useMutation({ mutationFn: () => api(`/admin/fulfilment/packing/${orderId}/reopen`, { body: { reason: 'Re-pack requested' } }), onSuccess: () => { setScanned([]); qc.invalidateQueries({ queryKey: ['pack', orderId] }); } });

  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const o = q.data;
  const packed = o.status !== 'PACKING';
  const onScan = (code: string) => {
    const it = items.find((i: any) => i.variant.barcodes[0]?.code === code || i.sku === code.toUpperCase());
    if (!it) { beep(false); setMsg({ ok: false, text: `${code} is not in this order` }); return; }
    if ((counts.get(it.id) ?? 0) >= it.quantity) { beep(false); setMsg({ ok: false, text: `Already scanned all ${it.quantity} × ${it.sku}` }); return; }
    beep(true);
    setScanned([...scanned, code]);
    setMsg({ ok: true, text: `✓ ${it.productName} · ${it.variantLabel}` });
  };
  const doc = (k: string) => download(`/admin/fulfilment/documents/${k}?ids=${orderId}`, { open: true }).catch((e) => toast.error(errorMessage(e)));
  const shipment = o.shipments[0];
  return (
    <div className="mx-auto max-w-4xl animate-fade-in">
      <PageHeader back={{ href: '/admin/warehouse/packing', label: 'Packing' }} title={<span className="flex items-center gap-2 tabular">{o.orderNumber} <StatusBadge status={o.status} /></span>} description={`${o.shippingName} · ${o.shippingArea}, ${o.shippingDistrict}`}
        actions={<><Button size="sm" variant="outline" onClick={() => doc('packing-slip')}><Printer /> Packing slip</Button><Button size="sm" variant="outline" onClick={() => doc('shipping-label')}><Printer /> Shipping label</Button></>} />
      {!packed && (
        <>
          <div className="mb-3 flex items-center justify-between text-[13px]"><label className="flex items-center gap-2"><Switch checked={verify} onCheckedChange={setVerify} /> Verify by scanning every unit</label>{scanned.length > 0 && <button className="text-muted-foreground hover:text-foreground" onClick={() => { setScanned([]); setMsg(null); }}>Reset scans</button>}</div>
          {verify && <ScanInput onScan={onScan} placeholder="Scan each item into the parcel" />}
          {msg && <div className={cn('mt-3 rounded-xl px-4 py-3 text-[15px] font-medium', msg.ok ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>{msg.text}</div>}
        </>
      )}
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <Section title="Items" className="lg:col-span-2" bodyClassName="p-0">
          <ul>
            {items.map((i: any) => {
              const c = counts.get(i.id) ?? 0;
              const ok = c === i.quantity;
              return (
                <li key={i.id} className={cn('flex items-center gap-4 border-b px-5 py-3 last:border-0', verify && !packed && ok && 'bg-success-soft/30')}>
                  <div className="h-16 w-12 shrink-0 overflow-hidden rounded bg-muted">{i.variant.product.images[0] && <img src={i.variant.product.images[0].url} alt="" className="h-full w-full object-cover" />}</div>
                  <div className="min-w-0 flex-1"><div className="truncate font-medium">{i.productName}</div><div className="text-[15px]">{i.variantLabel}</div><div className="font-mono text-xs text-muted-foreground">{i.sku}</div></div>
                  <div className={cn('text-2xl font-semibold tabular', verify && !packed && ok && 'text-success')}>{verify && !packed ? `${c}/` : '×'}{i.quantity}</div>
                </li>
              );
            })}
          </ul>
        </Section>
        <div className="space-y-5">
          <Section title="Parcel">
            {packed ? (
              <div className="space-y-2 text-[13px]">
                <p className="flex items-center gap-2 text-success"><Check className="h-4 w-4" /> Packed by {o.packing?.packedByName}{o.packing?.verified && ' (scan-verified)'}</p>
                {shipment ? <p>Courier: <b>{shipment.provider.name}</b> · {shipment.trackingCode ?? shipment.consignmentId}</p> : <Button size="sm" className="w-full" asChild><Link href={`/admin/orders/${o.id}`}><Truck /> Book courier</Link></Button>}
                {o.status === 'READY_FOR_PICKUP' && <Button size="sm" variant="ghost" className="w-full" loading={reopen.isPending} onClick={() => reopen.mutate()}><RotateCcw /> Re-open packing</Button>}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Weight (g)" className="col-span-2" hint={`Estimated ${o.estimatedWeightGrams} g`}><Input type="number" value={dims.weightGrams} onChange={(e) => setDims({ ...dims, weightGrams: e.target.value })} placeholder={String(o.estimatedWeightGrams)} /></Field>
                <Field label="L (cm)"><Input type="number" value={dims.lengthCm} onChange={(e) => setDims({ ...dims, lengthCm: e.target.value })} /></Field>
                <Field label="W (cm)"><Input type="number" value={dims.widthCm} onChange={(e) => setDims({ ...dims, widthCm: e.target.value })} /></Field>
                <Field label="H (cm)"><Input type="number" value={dims.heightCm} onChange={(e) => setDims({ ...dims, heightCm: e.target.value })} /></Field>
                <Field label="Packages"><Input type="number" min={1} value={dims.packageCount} onChange={(e) => setDims({ ...dims, packageCount: e.target.value })} /></Field>
              </div>
            )}
          </Section>
          <Section title="Collect">
            <div className="text-2xl font-semibold tabular"><Money value={Math.max(0, Number(o.grandTotal) - Number(o.paidAmount))} /></div>
            <div className="text-xs text-muted-foreground">{o.paymentMethod === 'COD' ? 'Cash on delivery' : 'Prepaid'}</div>
          </Section>
          {!packed && <Button size="lg" className="w-full" disabled={verify && !allScanned} loading={confirm.isPending} onClick={() => confirm.mutate()}><Check /> Confirm packed</Button>}
        </div>
      </div>
    </div>
  );
}
