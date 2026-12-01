'use client';

import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, MapPin, Minus, Plus } from 'lucide-react';
import { DetailSkeleton, ErrorState, PageHeader, StatusBadge } from '@/components/admin/kit';
import { ScanInput, beep } from '@/components/admin/scan-input';
import { Button } from '@/components/ui/button';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function PickList({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['picklist', id], queryFn: () => api<any>(`/admin/fulfilment/pick-lists/${id}`) });
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['picklist', id] });
  const scan = useMutation({
    mutationFn: (code: string) => api<{ ok: boolean; message?: string; sku?: string; picked?: number; of?: number; complete?: boolean }>(`/admin/fulfilment/pick-lists/${id}/scan`, { body: { code } }),
    onSuccess: (r) => {
      beep(r.ok);
      setFlash({ ok: r.ok, text: r.ok ? `✓ ${r.sku} — ${r.picked}/${r.of}${r.complete ? ' · All items picked' : ''}` : r.message ?? 'Not accepted' });
      refresh();
    },
    onError: (e) => { beep(false); setFlash({ ok: false, text: errorMessage(e) }); },
  });
  const setQty = useMutation({ mutationFn: (b: { itemId: string; pickedQty: number }) => api(`/admin/fulfilment/pick-lists/${id}/items/${b.itemId}`, { method: 'PUT', body: { pickedQty: b.pickedQty } }), onSuccess: refresh });
  const complete = useMutation({ mutationFn: () => api<{ orderId: string }>(`/admin/fulfilment/pick-lists/${id}/complete`, { method: 'POST' }), onSuccess: (r) => { toast.success('Picking complete — order moved to packing'); router.push(`/admin/warehouse/packing/${r.orderId}`); } });

  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const p = q.data;
  const open = ['OPEN', 'IN_PROGRESS'].includes(p.status);
  const done = p.items.every((i: any) => i.pickedQty === i.quantity);
  return (
    <div className="mx-auto max-w-3xl animate-fade-in pb-24">
      <PageHeader back={{ href: '/admin/warehouse/picking', label: 'Picking' }} title={<span className="flex items-center gap-2 tabular">{p.order.orderNumber} <StatusBadge status={p.status} /></span>} description={`${p.pickNo} · ${p.warehouse.code} · ${p.order.shippingName}`} />
      {p.order.customerNote && <p className="mb-4 rounded-lg bg-warning-soft px-3 py-2 text-[13px] text-warning">Customer note: {p.order.customerNote}</p>}
      {open && <ScanInput onScan={(c) => scan.mutate(c)} busy={scan.isPending} placeholder="Scan item barcode" />}
      {flash && <div className={cn('mt-3 rounded-xl px-4 py-3 text-[15px] font-medium', flash.ok ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')} role="status">{flash.text}</div>}
      <ul className="mt-5 space-y-3">
        {p.items.map((i: any) => {
          const full = i.pickedQty === i.quantity;
          return (
            <li key={i.id} className={cn('surface flex gap-4 p-4 transition-colors', full && 'border-success/40 bg-success-soft/30')}>
              <div className="h-24 w-[72px] shrink-0 overflow-hidden rounded-lg bg-muted">{i.variant.product.images[0] && <img src={i.variant.product.images[0].url} alt="" className="h-full w-full object-cover" />}</div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 font-mono text-[15px] font-semibold"><MapPin className="h-4 w-4 text-brand" />{i.binLabel ?? 'No bin assigned'}</div>
                <div className="mt-1 truncate text-[15px]">{i.variant.product.name}</div>
                <div className="text-lg font-semibold">{i.variant.color} · Size {i.variant.size}</div>
                <div className="font-mono text-xs text-muted-foreground">{i.sku} · {i.variant.barcodes[0]?.code}</div>
              </div>
              <div className="flex flex-col items-end justify-between">
                <div className={cn('text-3xl font-semibold tabular', full ? 'text-success' : '')}>{i.pickedQty}<span className="text-lg text-muted-foreground">/{i.quantity}</span></div>
                {open && (
                  <div className="flex gap-1">
                    <Button size="icon-sm" variant="outline" disabled={i.pickedQty <= 0} onClick={() => setQty.mutate({ itemId: i.id, pickedQty: i.pickedQty - 1 })} aria-label="Decrease"><Minus /></Button>
                    <Button size="icon-sm" variant="outline" disabled={full} onClick={() => setQty.mutate({ itemId: i.id, pickedQty: i.pickedQty + 1 })} aria-label="Increase (manual confirm)"><Plus /></Button>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {open && (
        <div className="glass fixed inset-x-0 bottom-0 z-20 border-t p-4 lg:left-60">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
            <span className="text-sm text-muted-foreground">{p.items.reduce((a: number, i: any) => a + i.pickedQty, 0)} of {p.items.reduce((a: number, i: any) => a + i.quantity, 0)} units</span>
            <Button size="lg" disabled={!done} loading={complete.isPending} onClick={() => complete.mutate()}><Check /> Confirm picking</Button>
          </div>
        </div>
      )}
    </div>
  );
}
