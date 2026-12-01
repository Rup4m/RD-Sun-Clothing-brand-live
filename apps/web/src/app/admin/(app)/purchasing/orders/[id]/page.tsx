'use client';

import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { PackageCheck, Undo2, Wallet } from 'lucide-react';
import { DetailSkeleton, ErrorState, Money, PageHeader, Section, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Field, Input, KV, Select, Switch } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { date, money, toISODate } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function PODetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['po', id], queryFn: () => api<any>(`/admin/purchasing/orders/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['po', id] }); qc.invalidateQueries({ queryKey: ['pos'] }); };
  const [dlg, setDlg] = useState<null | 'receive' | 'return' | 'pay'>(null);
  const status = useMutation({ mutationFn: (s: string) => api(`/admin/purchasing/orders/${id}/status`, { body: { status: s } }), onSuccess: () => { toast.success('Updated'); refresh(); } });
  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const po = q.data;
  const manage = can(me, 'purchasing.manage');
  const receivable = ['ORDERED', 'PARTIALLY_RECEIVED'].includes(po.status);
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/purchasing', label: 'Purchasing' }} title={<span className="flex items-center gap-2 tabular">{po.poNumber} <StatusBadge status={po.status} /></span>} description={`${po.supplier.name} → ${po.warehouse.name}`}
        actions={manage && (
          <>
            {po.status === 'DRAFT' && <><Button size="sm" variant="outline" loading={status.isPending} onClick={() => status.mutate('CANCELLED')}>Cancel</Button><Button size="sm" loading={status.isPending} onClick={() => status.mutate('ORDERED')}>Mark as ordered</Button></>}
            {po.status === 'ORDERED' && <Button size="sm" variant="outline" onClick={() => status.mutate('CANCELLED')}>Cancel</Button>}
            {receivable && <Button size="sm" onClick={() => setDlg('receive')}><PackageCheck /> Receive goods</Button>}
            {['PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'].includes(po.status) && <Button size="sm" variant="outline" onClick={() => setDlg('return')}><Undo2 /> Return to supplier</Button>}
            {['PARTIALLY_RECEIVED', 'RECEIVED'].includes(po.status) && <Button size="sm" variant="outline" onClick={() => status.mutate('CLOSED')}>Close PO</Button>}
            {po.status !== 'DRAFT' && po.status !== 'CANCELLED' && Number(po.paidAmount) < Number(po.total) && <Button size="sm" variant="outline" onClick={() => setDlg('pay')}><Wallet /> Pay</Button>}
          </>
        )} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Lines" className="lg:col-span-2" bodyClassName="p-0">
          <table className="w-full text-[13px]">
            <thead><tr className="border-b bg-subtle/60 text-left text-xs text-muted-foreground"><th className="px-5 py-2">Variant</th><th className="text-right">Ordered</th><th className="text-right">Received</th><th className="text-right">Returned</th><th className="text-right">Unit cost</th><th className="pr-5 text-right">Total</th></tr></thead>
            <tbody>{po.items.map((i: any) => (
              <tr key={i.id} className="border-b last:border-0"><td className="px-5 py-2.5"><div className="font-medium">{i.variant.product.name}</div><div className="text-xs text-muted-foreground">{i.variant.color}/{i.variant.size} · {i.variant.sku}</div></td><td className="text-right tabular">{i.quantity}</td><td className="text-right tabular">{i.receivedQty}</td><td className="text-right tabular">{i.returnedQty}</td><td className="text-right tabular">{money(i.unitCost)}</td><td className="pr-5 text-right tabular">{money(i.lineTotal)}</td></tr>
            ))}</tbody>
          </table>
        </Section>
        <div className="space-y-5">
          <Section title="Summary"><KV items={[['Order date', date(po.orderDate)], ['Expected', date(po.expectedDate)], ['Subtotal', money(po.subtotal)], ['Shipping + other', money(Number(po.shippingCost) + Number(po.otherCost))], ['Total', <b key="t">{money(po.total)}</b>], ['Paid', money(po.paidAmount)], ['Balance', <Money key="b" value={Number(po.total) - Number(po.paidAmount)} className="font-medium" />], ['Note', po.note]]} /></Section>
          <Section title="Goods receipts">{po.receipts.length === 0 ? <p className="text-[13px] text-muted-foreground">Nothing received yet.</p> : <ul className="space-y-2 text-[13px]">{po.receipts.map((r: any) => <li key={r.id} className="flex justify-between"><span className="tabular">{r.receiptNo}</span><span className="text-muted-foreground">{r.items.reduce((a: number, x: any) => a + x.quantity, 0)} units · {date(r.receivedAt)}</span></li>)}</ul>}</Section>
          {po.payments.length > 0 && <Section title="Payments"><ul className="space-y-2 text-[13px]">{po.payments.map((p: any) => <li key={p.id} className="flex justify-between"><span>{p.method} {p.reference && <span className="text-xs text-muted-foreground">· {p.reference}</span>}</span><Money value={p.amount} /></li>)}</ul></Section>}
        </div>
      </div>
      {dlg === 'receive' && <ReceiveDialog po={po} onClose={() => { setDlg(null); refresh(); }} />}
      {dlg === 'return' && <ReturnDialog po={po} onClose={() => { setDlg(null); refresh(); }} />}
      {dlg === 'pay' && <PayDialog po={po} onClose={() => { setDlg(null); refresh(); }} />}
    </div>
  );
}

function ReceiveDialog({ po, onClose }: { po: any; onClose: () => void }) {
  const bins = useQuery({ queryKey: ['bins', po.warehouseId], queryFn: () => api<Array<{ id: string; label: string }>>(`/admin/warehouses/${po.warehouseId}/bins`) });
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(po.items.map((i: any) => [i.id, i.quantity - i.receivedQty])));
  const [binFor, setBin] = useState<Record<string, string>>({});
  const [updateCost, setUpdateCost] = useState(true);
  const [note, setNote] = useState('');
  const m = useMutation({ mutationFn: () => api<{ receiptNo: string }>(`/admin/purchasing/orders/${po.id}/receive`, { body: { note: note || undefined, updateCost, items: po.items.map((i: any) => ({ poItemId: i.id, quantity: qty[i.id] ?? 0, binId: binFor[i.id] || null })) } }), onSuccess: (r) => { toast.success(`${r.receiptNo} recorded — stock updated`); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Receive goods" size="xl" description="Partial receiving is fine. Each line becomes a PURCHASE_RECEIVE ledger entry at landed cost.">
        <table className="w-full text-[13px]">
          <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1">Variant</th><th className="text-right">Outstanding</th><th className="w-24">Receive</th><th className="w-48">Put away to bin</th></tr></thead>
          <tbody>{po.items.map((i: any) => {
            const left = i.quantity - i.receivedQty;
            return (
              <tr key={i.id} className="border-t"><td className="py-2">{i.variant.product.name} · {i.variant.color}/{i.variant.size}</td><td className="text-right tabular">{left}</td>
                <td><Input type="number" min={0} max={left} disabled={left === 0} className="h-8" value={qty[i.id] ?? 0} onChange={(e) => setQty({ ...qty, [i.id]: Math.max(0, Math.min(left, Number(e.target.value))) })} /></td>
                <td><Select className="h-8 text-xs" value={binFor[i.id] ?? ''} onChange={(e) => setBin({ ...binFor, [i.id]: e.target.value })}><option value="">No change</option>{bins.data?.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}</Select></td></tr>
            );
          })}</tbody>
        </table>
        <div className="mt-4 flex flex-wrap items-center gap-4"><label className="flex items-center gap-2 text-[13px]"><Switch checked={updateCost} onCheckedChange={setUpdateCost} /> Update weighted-average cost</label><Input className="flex-1" placeholder="Note (e.g. challan #)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!Object.values(qty).some((v) => v > 0)} onClick={() => m.mutate()}>Receive</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReturnDialog({ po, onClose }: { po: any; onClose: () => void }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const m = useMutation({ mutationFn: () => api(`/admin/purchasing/orders/${po.id}/return`, { body: { note: note || undefined, items: Object.entries(qty).map(([poItemId, quantity]) => ({ poItemId, quantity })) } }), onSuccess: () => { toast.success('Purchase return recorded — stock reduced'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Return to supplier" size="lg">
        <div className="space-y-2">{po.items.filter((i: any) => i.receivedQty - i.returnedQty > 0).map((i: any) => <div key={i.id} className="flex items-center justify-between gap-3 text-[13px]"><span>{i.variant.product.name} · {i.variant.color}/{i.variant.size} <span className="text-muted-foreground">(max {i.receivedQty - i.returnedQty})</span></span><Input type="number" min={0} max={i.receivedQty - i.returnedQty} className="h-8 w-20" value={qty[i.id] ?? 0} onChange={(e) => setQty({ ...qty, [i.id]: Math.max(0, Math.min(i.receivedQty - i.returnedQty, Number(e.target.value))) })} /></div>)}</div>
        <Field label="Reason" className="mt-4"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!Object.values(qty).some((v) => v > 0)} onClick={() => m.mutate()}>Record return</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PayDialog({ po, onClose }: { po: any; onClose: () => void }) {
  const [f, setF] = useState({ amount: String(Number(po.total) - Number(po.paidAmount)), method: 'Bank transfer', reference: '', paidAt: toISODate(new Date()) });
  const m = useMutation({ mutationFn: () => api('/admin/purchasing/suppliers/payments', { body: { supplierId: po.supplierId, poId: po.id, ...f, amount: Number(f.amount) } }), onSuccess: () => { toast.success('Payment recorded'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Pay ${po.supplier.name}`} size="sm">
        <div className="space-y-4"><Field label="Amount (৳)"><Input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field><Field label="Method"><Input value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} /></Field><Field label="Reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field><Field label="Date"><Input type="date" value={f.paidAt} onChange={(e) => setF({ ...f, paidAt: e.target.value })} /></Field></div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!Number(f.amount)} onClick={() => m.mutate()}>Record</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
