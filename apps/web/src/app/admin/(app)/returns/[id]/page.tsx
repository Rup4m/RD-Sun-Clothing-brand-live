'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { DetailSkeleton, ErrorState, Money, PageHeader, Section, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Field, Input, KV, Select } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useWarehouses } from '@/lib/hooks';
import { cn, date, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function ReturnDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const { data: me } = useMe();
  const whs = useWarehouses();
  const q = useQuery({ queryKey: ['return', id], queryFn: () => api<any>(`/admin/returns/${id}`) });
  const [dlg, setDlg] = useState<null | 'reject' | 'pickup' | 'complete'>(null);
  const [text, setText] = useState('');
  const [inspect, setInspect] = useState<Record<string, { result: string; note: string }>>({});
  const [wh, setWh] = useState('');
  const [refundMethod, setRefundMethod] = useState('');
  const act = useMutation({
    mutationFn: (x: { a: string; body?: any }) => api<any>(`/admin/returns/${id}/${x.a}`, { body: x.body ?? {} }),
    onSuccess: (r, x) => { toast.success(x.a === 'complete' && r.exchangeOrderNumber ? `Completed — exchange order ${r.exchangeOrderNumber} created` : 'Return updated'); setDlg(null); setText(''); qc.invalidateQueries({ queryKey: ['return', id] }); qc.invalidateQueries({ queryKey: ['returns'] }); },
  });
  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const r = q.data;
  const manage = can(me, 'returns.manage');
  const warehouseId = wh || r.order.warehouseId || whs.data?.find((w) => w.isDefault)?.id || '';
  const allInspected = r.items.every((i: any) => inspect[i.id]?.result);
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/returns', label: 'Returns' }} title={<span className="flex items-center gap-2 tabular">{r.returnNo} <StatusBadge status={r.status} /> <Badge tone={r.type === 'EXCHANGE' ? 'info' : 'outline'}>{titleCase(r.type)}</Badge></span>} description={`Order ${r.order.orderNumber} · requested ${date(r.createdAt, true)}`}
        actions={manage && (
          <>
            {r.status === 'REQUESTED' && <><Button size="sm" variant="outline" onClick={() => setDlg('reject')}>Reject</Button><Button size="sm" loading={act.isPending} onClick={() => act.mutate({ a: 'approve' })}>Approve</Button></>}
            {r.status === 'APPROVED' && <><Button size="sm" variant="outline" onClick={() => setDlg('pickup')}>Schedule pickup</Button><Button size="sm" loading={act.isPending} onClick={() => act.mutate({ a: 'receive' })}>Mark received</Button></>}
            {r.status === 'PICKUP_SCHEDULED' && <Button size="sm" loading={act.isPending} onClick={() => act.mutate({ a: 'receive' })}>Mark received</Button>}
            {r.status === 'INSPECTED' && <Button size="sm" onClick={() => setDlg('complete')}>Complete {r.type === 'EXCHANGE' ? 'exchange' : 'return'}</Button>}
          </>
        )} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Items" className="lg:col-span-2" description={r.status === 'RECEIVED' ? 'Inspect each line. This is the only step where returned goods enter inventory.' : undefined} bodyClassName="p-0">
          <ul>
            {r.items.map((i: any) => (
              <li key={i.id} className="border-b px-5 py-4 last:border-0">
                <div className="flex gap-3">
                  <div className="h-14 w-11 shrink-0 overflow-hidden rounded bg-muted">{i.orderItem.imageUrl && <img src={i.orderItem.imageUrl} alt="" className="h-full w-full object-cover" />}</div>
                  <div className="min-w-0 flex-1 text-[13px]">
                    <div className="font-medium">{i.orderItem.productName} · {i.orderItem.variantLabel}</div>
                    <div className="text-xs text-muted-foreground">{i.orderItem.sku} · qty {i.quantity}{i.condition && ` · customer says: ${i.condition}`}{i.reason && ` · ${i.reason}`}</div>
                    {i.exchangeVariant && <div className="mt-1 text-xs">Exchange for <b>{i.exchangeVariant.color} / {i.exchangeVariant.size}</b> <span className="font-mono text-muted-foreground">{i.exchangeVariant.sku}</span></div>}
                    {i.inspectionResult !== 'PENDING' && <div className="mt-1 flex items-center gap-2"><StatusBadge status={i.inspectionResult} />{i.inspectionNote && <span className="text-xs text-muted-foreground">{i.inspectionNote}</span>}</div>}
                  </div>
                </div>
                {r.status === 'RECEIVED' && manage && (
                  <div className="mt-3 grid gap-2 sm:grid-cols-[auto_1fr]">
                    <div className="flex gap-1">
                      {['SELLABLE', 'DAMAGED', 'REJECTED'].map((res) => <button key={res} onClick={() => setInspect({ ...inspect, [i.id]: { result: res, note: inspect[i.id]?.note ?? '' } })} className={cn('h-8 rounded-md border px-3 text-xs font-medium', inspect[i.id]?.result === res ? (res === 'SELLABLE' ? 'border-success bg-success-soft text-success' : res === 'DAMAGED' ? 'border-danger bg-danger-soft text-danger' : 'border-foreground/30 bg-muted') : 'text-muted-foreground hover:bg-accent')}>{titleCase(res)}</button>)}
                    </div>
                    <Input className="h-8" placeholder="Inspection note (optional)" value={inspect[i.id]?.note ?? ''} onChange={(e) => setInspect({ ...inspect, [i.id]: { result: inspect[i.id]?.result ?? '', note: e.target.value } })} />
                  </div>
                )}
              </li>
            ))}
          </ul>
          {r.status === 'RECEIVED' && manage && (
            <div className="flex flex-wrap items-end gap-3 border-t px-5 py-4">
              <Field label="Restock into"><Select value={warehouseId} onChange={(e) => setWh(e.target.value)}>{whs.data?.map((w) => <option key={w.id} value={w.id}>{w.code} — {w.name}</option>)}</Select></Field>
              <Button disabled={!allInspected || !warehouseId} loading={act.isPending} onClick={() => act.mutate({ a: 'inspect', body: { warehouseId, items: r.items.map((i: any) => ({ id: i.id, result: inspect[i.id].result, note: inspect[i.id].note || undefined })) } })}>Save inspection</Button>
            </div>
          )}
        </Section>
        <div className="space-y-5">
          <Section title="Details">
            <KV items={[
              ['Customer', <Link key="c" href={`/admin/customers/${r.customer.id}`} className="link">{r.customer.name}</Link>],
              ['Phone', r.customer.phone],
              ['Order', <Link key="o" href={`/admin/orders/${r.order.id}`} className="tabular link">{r.order.orderNumber}</Link>],
              ['Reason', r.reason],
              ['Customer note', r.customerNote],
              ['Admin note', r.adminNote],
              ['Pickup tracking', r.pickupTrackingCode],
              ['Refund amount', Number(r.refundAmount) ? <Money key="m" value={r.refundAmount} /> : '—'],
              ['Received', date(r.receivedAt, true)],
              ['Inspected', date(r.inspectedAt, true)],
            ]} />
          </Section>
          {r.refunds.length > 0 && <Section title="Refunds"><ul className="space-y-2 text-[13px]">{r.refunds.map((f: any) => <li key={f.id} className="flex items-center justify-between"><span className="tabular">{f.refundNo}</span><span className="flex items-center gap-2"><Money value={f.amount} /><StatusBadge status={f.status} /></span></li>)}</ul><Link href="/admin/finance/refunds" className="mt-3 inline-block text-xs link">Process in Finance →</Link></Section>}
        </div>
      </div>
      <Dialog open={dlg === 'reject' || dlg === 'pickup'} onOpenChange={(o) => !o && setDlg(null)}>
        <DialogContent title={dlg === 'reject' ? 'Reject request' : 'Schedule pickup'} size="sm">
          <Field label={dlg === 'reject' ? 'Reason (sent to customer by SMS)' : 'Courier tracking code (optional)'}><Input value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <DialogFooter><Button variant="outline" onClick={() => setDlg(null)}>Cancel</Button><Button variant={dlg === 'reject' ? 'destructive' : 'default'} loading={act.isPending} disabled={dlg === 'reject' && text.length < 3} onClick={() => act.mutate(dlg === 'reject' ? { a: 'reject', body: { reason: text } } : { a: 'pickup', body: { trackingCode: text || undefined } })}>Confirm</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={dlg === 'complete'} onOpenChange={(o) => !o && setDlg(null)}>
        <DialogContent title={`Complete ${r.type === 'EXCHANGE' ? 'exchange' : 'return'}`} description={r.type === 'EXCHANGE' ? 'Creates a free replacement order for the chosen sizes (stock is reserved) which then goes through picking and packing.' : `Creates a pending refund of up to ${Number(r.refundAmount).toFixed(2)} for the accepted items (if the order was paid), and updates the order status.`}>
          {r.type === 'RETURN' && <Field label="Refund method"><Select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value)}><option value="">Same as original payment</option>{['BKASH', 'NAGAD', 'BANK_TRANSFER', 'CARD', 'MANUAL'].map((m) => <option key={m} value={m}>{titleCase(m)}</option>)}</Select></Field>}
          <DialogFooter><Button variant="outline" onClick={() => setDlg(null)}>Cancel</Button><Button loading={act.isPending} onClick={() => act.mutate({ a: 'complete', body: refundMethod ? { refundMethod } : {} })}>Complete</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
