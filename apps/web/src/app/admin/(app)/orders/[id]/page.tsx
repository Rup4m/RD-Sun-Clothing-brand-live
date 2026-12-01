'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Ban, ClipboardList, Copy, CreditCard, ExternalLink, MapPin, MessageSquare, Pencil, Phone, Printer, RefreshCw, RotateCcw, Truck, UserPlus } from 'lucide-react';
import { DetailSkeleton, ErrorState, Money, PageHeader, Section, StatusBadge, Timeline } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/overlay';
import { Badge, Field, Input, KV, Select, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@/components/ui/primitives';
import { api, download, errorMessage } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { BD_DISTRICTS, TRANSITIONS, useProviders, useStaff } from '@/lib/hooks';
import { ago, date, money, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
type O = any;

export default function OrderDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['order', id], queryFn: () => api<O>(`/admin/orders/${id}`) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['order', id] });
    qc.invalidateQueries({ queryKey: ['orders'] });
  };
  const [dialog, setDialog] = useState<null | 'status' | 'cancel' | 'book' | 'manual' | 'payment' | 'refund' | 'address' | 'assign' | 'note' | 'shipStatus' | 'return'>(null);
  const quick = useMutation({ mutationFn: (b: { status: string; note?: string; force?: boolean }) => api(`/admin/orders/${q.data?.id ?? id}/status`, { body: b }), onSuccess: () => { toast.success('Status updated'); refresh(); setDialog(null); } });
  const pick = useMutation({ mutationFn: (assigneeId?: string) => api<{ results: Array<{ ok: boolean; message?: string }> }>('/admin/fulfilment/pick-lists', { body: { orderIds: [q.data?.id ?? id], assigneeId: assigneeId || null } }), onSuccess: (r) => { if (r.results[0]?.ok) toast.success('Pick list created'); else toast.error(r.results[0]?.message ?? 'Failed'); refresh(); } });
  const shipStatus = useMutation({ mutationFn: (b: { id: string; status: string; note?: string }) => api(`/admin/shipments/${b.id}/status`, { body: { status: b.status, note: b.note } }), onSuccess: () => { toast.success('Shipment updated'); refresh(); setDialog(null); } });

  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const o = q.data;
  const activeShipment = o.shipments.find((s: O) => !['CANCELLED', 'BOOKING_FAILED', 'RETURNED'].includes(s.status));
  const failedShipment = !activeShipment ? o.shipments.find((s: O) => s.status === 'BOOKING_FAILED') : null;
  const due = Number(o.grandTotal) - Number(o.paidAmount);
  const nextStates = (TRANSITIONS[o.status] ?? []).filter((s) => s !== 'CANCELLED');
  const canBook = ['CONFIRMED', 'PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP'].includes(o.status) && !activeShipment;
  const docs = (k: string) => download(`/admin/fulfilment/documents/${k}?ids=${o.id}`, { open: true }).catch((e) => toast.error(e.message));

  const primary = (() => {
    if (o.status === 'PENDING' && can(me, 'orders.update')) return { label: 'Confirm order', onClick: () => quick.mutate({ status: 'CONFIRMED' }) };
    if (['CONFIRMED', 'PROCESSING'].includes(o.status) && can(me, 'fulfilment.manage')) return { label: 'Send to picking', onClick: () => pick.mutate() };
    if (o.status === 'PICKING' && o.pickLists[0]) return { label: 'Open pick list', href: `/admin/warehouse/picking/${o.pickLists[0].id}` };
    if (o.status === 'PACKING' && can(me, 'packing.perform')) return { label: 'Pack order', href: `/admin/warehouse/packing/${o.id}` };
    if (o.status === 'READY_FOR_PICKUP' && !activeShipment && can(me, 'shipments.manage')) return { label: 'Book courier', onClick: () => setDialog('book') };
    if (o.status === 'READY_FOR_PICKUP' && activeShipment && can(me, 'shipments.manage')) return { label: 'Mark handed to courier', onClick: () => shipStatus.mutate({ id: activeShipment.id, status: 'PICKED_UP' }) };
    return null;
  })();

  return (
    <div className="animate-fade-in">
      <PageHeader
        back={{ href: '/admin/orders', label: 'Orders' }}
        title={
          <span className="flex flex-wrap items-center gap-2.5">
            <span className="tabular">{o.orderNumber}</span>
            <StatusBadge status={o.status} />
            <StatusBadge status={o.paymentStatus} />
          </span>
        }
        description={`${date(o.createdAt, true)} · ${titleCase(o.channel)} · ${o.paymentMethod}${o.warehouse ? ` · Ships from ${o.warehouse.code}` : ''}`}
        actions={
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm"><Printer /> Print</Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => docs('invoice')}>Invoice</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => docs('packing-slip')}>Packing slip</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => docs('shipping-label')}>Shipping label (4×6)</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="sm">More</Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                {can(me, 'orders.update') && nextStates.length > 0 && <DropdownMenuItem onSelect={() => setDialog('status')}><RefreshCw /> Change status</DropdownMenuItem>}
                {can(me, 'orders.assign') && <DropdownMenuItem onSelect={() => setDialog('assign')}><UserPlus /> Assign staff</DropdownMenuItem>}
                {can(me, 'orders.update') && ['PENDING', 'CONFIRMED', 'PROCESSING', 'PICKING', 'PACKING', 'READY_FOR_PICKUP', 'ON_HOLD'].includes(o.status) && <DropdownMenuItem onSelect={() => setDialog('address')}><Pencil /> Edit delivery address</DropdownMenuItem>}
                {can(me, 'payments.manage') && due > 0 && o.status !== 'CANCELLED' && <DropdownMenuItem onSelect={() => setDialog('payment')}><CreditCard /> Record payment</DropdownMenuItem>}
                {can(me, 'refunds.manage') && Number(o.paidAmount) - Number(o.refundedAmount) > 0 && <DropdownMenuItem onSelect={() => setDialog('refund')}><RotateCcw /> Issue refund</DropdownMenuItem>}
                {can(me, 'returns.manage') && ['DELIVERED', 'PARTIALLY_RETURNED'].includes(o.status) && <DropdownMenuItem onSelect={() => setDialog('return')}><RotateCcw /> Create return</DropdownMenuItem>}
                {can(me, 'orders.cancel') && (TRANSITIONS[o.status] ?? []).includes('CANCELLED') && <DropdownMenuItem destructive onSelect={() => setDialog('cancel')}><Ban /> Cancel order</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>
            {primary && ('href' in primary ? <Button size="sm" asChild><Link href={primary.href!}>{primary.label}</Link></Button> : <Button size="sm" onClick={primary.onClick} loading={quick.isPending || pick.isPending || shipStatus.isPending}>{primary.label}</Button>)}
          </>
        }
      />

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Section title={`Items (${o.items.reduce((a: number, i: O) => a + i.quantity, 0)})`} bodyClassName="p-0">
            <table className="w-full text-[13px]">
              <tbody>
                {o.items.map((it: O) => (
                  <tr key={it.id} className="border-b last:border-0">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <div className="h-12 w-10 shrink-0 overflow-hidden rounded-md bg-muted">{it.imageUrl && <img src={it.imageUrl} alt="" className="h-full w-full object-cover" />}</div>
                        <div className="min-w-0">
                          <div className="truncate font-medium">{it.productName}</div>
                          <div className="text-xs text-muted-foreground">{it.variantLabel} · <span className="tabular">{it.sku}</span>{it.variant?.locations?.[0] && <> · Bin <span className="tabular">{it.variant.locations[0].bin.label}</span></>}</div>
                          {it.returnedQty > 0 && <Badge tone="warning" className="mt-1">{it.returnedQty} returned</Badge>}
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-3 text-right text-muted-foreground tabular">{money(it.unitPrice)} × {it.quantity}</td>
                    <td className="px-5 py-3 text-right font-medium tabular">{money(it.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="ml-auto max-w-xs space-y-1.5 border-t px-5 py-4 text-[13px]">
              <Row label="Subtotal" value={money(o.subtotal)} />
              {Number(o.discountTotal) > 0 && <Row label="Discounts" value={`−${money(o.discountTotal)}`} />}
              {Number(o.couponDiscount) > 0 && <Row label={`Coupon ${o.couponCode}`} value={`−${money(o.couponDiscount)}`} />}
              <Row label="Delivery" value={money(o.shippingCharge)} />
              {Number(o.taxTotal) > 0 && <Row label="incl. VAT" value={money(o.taxTotal)} muted />}
              <Row label="Total" value={money(o.grandTotal)} bold />
              <Row label="Paid" value={money(o.paidAmount)} muted />
              {Number(o.refundedAmount) > 0 && <Row label="Refunded" value={`−${money(o.refundedAmount)}`} muted />}
              {due > 0 && o.status !== 'CANCELLED' && <Row label={o.paymentMethod === 'COD' ? 'Collect on delivery' : 'Balance due'} value={money(due)} bold />}
            </div>
          </Section>

          <Section
            title="Shipment"
            action={
              can(me, 'shipments.manage') && canBook ? (
                <div className="flex gap-2">
                  <Button size="xs" variant="outline" onClick={() => setDialog('manual')}>Record manual booking</Button>
                  <Button size="xs" onClick={() => setDialog('book')}><Truck /> Book via API</Button>
                </div>
              ) : undefined
            }
          >
            {o.shipments.length === 0 ? (
              <p className="text-sm text-muted-foreground">{canBook ? 'No courier booked yet.' : o.status === 'PENDING' ? 'Confirm the order before booking a courier.' : 'No shipment.'}</p>
            ) : (
              <div className="space-y-4">
                {o.shipments.map((s: O) => (
                  <div key={s.id} className="rounded-lg border p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{s.provider.name}</span>
                        <StatusBadge status={s.status} />
                        {s.isManual && <Badge>Manual</Badge>}
                        {s.codStatus !== 'NOT_APPLICABLE' && <Badge tone={s.codStatus === 'SETTLED' ? 'success' : 'warning'}>COD {titleCase(s.codStatus)}</Badge>}
                      </div>
                      <div className="flex gap-1.5">
                        {s.status === 'BOOKING_FAILED' && can(me, 'shipments.manage') && <RetryButton id={s.id} onDone={refresh} />}
                        {!s.isManual && s.consignmentId && !['DELIVERED', 'RETURNED', 'CANCELLED'].includes(s.status) && <RefreshButton id={s.id} onDone={refresh} />}
                        {!['DRAFT', 'BOOKING', 'BOOKING_FAILED', 'CANCELLED', 'DELIVERED', 'RETURNED'].includes(s.status) && can(me, 'shipments.manage') && <Button size="xs" variant="outline" onClick={() => setDialog('shipStatus')}>Update status</Button>}
                        {['BOOKED', 'BOOKING_FAILED'].includes(s.status) && can(me, 'shipments.manage') && <CancelShipment id={s.id} onDone={refresh} />}
                      </div>
                    </div>
                    <KV className="mt-3" items={[
                      ['Consignment', s.consignmentId ? <span className="inline-flex items-center gap-1 tabular">{s.consignmentId}<CopyBtn v={s.consignmentId} /></span> : '—'],
                      ['Tracking', s.trackingCode ? (s.provider.trackingUrl ? <a className="inline-flex items-center gap-1 tabular link" target="_blank" rel="noreferrer" href={s.provider.trackingUrl.replace('{code}', s.trackingCode)}>{s.trackingCode}<ExternalLink className="h-3 w-3" /></a> : s.trackingCode) : '—'],
                      ['COD amount', money(s.codAmount)],
                      ['Courier fees', `${money(s.deliveryFee)} + ${money(s.codFee)} COD`],
                      ...(s.lastError ? [['Last error', <span key="e" className="text-danger">{s.lastError}</span>] as [string, React.ReactNode]] : []),
                      ...(s.failureReason ? [['Failure reason', s.failureReason] as [string, React.ReactNode]] : []),
                    ]} />
                    {s.events.length > 0 && (
                      <div className="mt-4 border-t pt-4">
                        <Timeline items={s.events.slice(0, 8).map((e: O) => ({ id: e.id, title: titleCase(e.status), meta: `${date(e.occurredAt, true)} · ${titleCase(e.source)}`, body: e.message, tone: ['DELIVERY_FAILED', 'BOOKING_FAILED', 'RETURNED'].includes(e.status) ? 'danger' : undefined }))} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            {failedShipment && <p className="mt-3 text-xs text-muted-foreground">Booking failed — retry above, or record a booking made in the courier’s merchant panel.</p>}
          </Section>

          <Section title="Activity" bodyClassName="pt-2">
            <Tabs defaultValue="history">
              <TabsList>
                <TabsTrigger value="history">Status history</TabsTrigger>
                <TabsTrigger value="notes">Notes ({o.notes.length})</TabsTrigger>
                <TabsTrigger value="payments">Payments ({o.payments.length})</TabsTrigger>
              </TabsList>
              <TabsContent value="history">
                <Timeline items={[...o.history].reverse().map((h: O) => ({ id: h.id, title: h.fromStatus ? `${titleCase(h.fromStatus)} → ${titleCase(h.toStatus)}` : titleCase(h.toStatus), meta: `${date(h.createdAt, true)} · ${h.actorName ?? 'System'}`, body: h.note, tone: h.toStatus === 'CANCELLED' || h.toStatus === 'DELIVERY_FAILED' ? 'danger' : undefined }))} />
              </TabsContent>
              <TabsContent value="notes" className="space-y-3">
                <Button size="xs" variant="outline" onClick={() => setDialog('note')}><MessageSquare /> Add note</Button>
                {o.notes.map((n: O) => (
                  <div key={n.id} className="rounded-lg border p-3 text-[13px]">
                    <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
                      <Badge tone={n.type === 'CUSTOMER' ? 'info' : 'neutral'}>{n.type === 'CUSTOMER' ? 'Visible to customer' : 'Internal'}</Badge>
                      {n.authorName ?? 'System'} · {ago(n.createdAt)}
                    </div>
                    <p className="whitespace-pre-wrap">{n.body}</p>
                  </div>
                ))}
                {o.customerNote && <div className="rounded-lg border border-dashed p-3 text-[13px]"><div className="mb-1 text-xs text-muted-foreground">Customer note at checkout</div>{o.customerNote}</div>}
              </TabsContent>
              <TabsContent value="payments" className="space-y-2">
                {o.payments.map((p: O) => (
                  <div key={p.id} className="flex items-center justify-between rounded-lg border p-3 text-[13px]">
                    <div>
                      <div className="flex items-center gap-2 font-medium">{p.method} <StatusBadge status={p.status} /></div>
                      <div className="text-xs text-muted-foreground">{date(p.createdAt, true)}{p.gatewayTrxId && <> · TRX <span className="tabular">{p.gatewayTrxId}</span></>}{p.reference && <> · Ref {p.reference}</>}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      {p.status === 'PENDING' && ['BKASH', 'NAGAD'].includes(p.method) && can(me, 'payments.manage') && <ReverifyButton id={p.id} onDone={refresh} />}
                      <Money value={p.amount} className="font-medium" />
                    </div>
                  </div>
                ))}
                {o.refunds.map((r: O) => (
                  <div key={r.id} className="flex items-center justify-between rounded-lg border border-dashed p-3 text-[13px]">
                    <div><div className="flex items-center gap-2 font-medium">Refund {r.refundNo} <StatusBadge status={r.status} /></div><div className="text-xs text-muted-foreground">{r.reason}</div></div>
                    <Money value={-Number(r.amount)} />
                  </div>
                ))}
              </TabsContent>
            </Tabs>
          </Section>
        </div>

        <div className="space-y-5">
          <Section title="Customer" action={<Link href={`/admin/customers/${o.customer.id}`} className="text-xs text-muted-foreground hover:text-foreground">Profile</Link>}>
            <div className="space-y-3 text-[13px]">
              <div className="font-medium">{o.shippingName}</div>
              <a href={`tel:${o.shippingPhone}`} className="flex items-center gap-2 tabular hover:underline"><Phone className="h-3.5 w-3.5 text-muted-foreground" />{o.shippingPhone}{o.shippingAltPhone && ` / ${o.shippingAltPhone}`}</a>
              <div className="flex gap-2"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" /><span>{o.shippingAddress}<br />{o.shippingArea}, {o.shippingDistrict}</span></div>
              {o.deliveryInstructions && <p className="rounded-md bg-muted px-2.5 py-2 text-xs">{o.deliveryInstructions}</p>}
              <div className="flex flex-wrap gap-1.5 border-t pt-3 text-xs text-muted-foreground">
                <span>{o.customer.orderCount} orders</span>·<span>{o.customer.deliveredCount} delivered</span>·<span className={o.customer.cancelledCount > 1 ? 'text-warning' : ''}>{o.customer.cancelledCount} cancelled</span>·<span className={o.customer.returnedCount > 1 ? 'text-danger' : ''}>{o.customer.returnedCount} returned</span>
              </div>
              {o.customer.isBlocked && <Badge tone="danger">Blocked customer</Badge>}
            </div>
          </Section>
          <Section title="Fulfilment">
            <KV items={[
              ['Assigned to', o.assignedTo?.name ?? <span className="text-muted-foreground">Unassigned</span>],
              ['Warehouse', o.warehouse ? `${o.warehouse.code} — ${o.warehouse.name}` : '—'],
              ['Pick list', o.pickLists[0] ? <Link href={`/admin/warehouse/picking/${o.pickLists[0].id}`} className="link tabular">{o.pickLists[0].pickNo} · {titleCase(o.pickLists[0].status)}</Link> : '—'],
              ['Packed', o.packing ? `${date(o.packing.packedAt, true)} by ${o.packing.packedByName ?? '—'}${o.packing.verified ? ' ✓ scan-verified' : ''}` : '—'],
              ['Stock', o.reservations.length ? o.reservations.map((r: O) => `${r.quantity}× ${titleCase(r.status)} @${r.warehouse.code}`).join(', ') : '—'],
            ]} />
          </Section>
          {o.returns.length > 0 && (
            <Section title="Returns">
              <ul className="space-y-2 text-[13px]">
                {o.returns.map((r: O) => <li key={r.id} className="flex items-center justify-between"><Link href={`/admin/returns/${r.id}`} className="link tabular">{r.returnNo}</Link><StatusBadge status={r.status} /></li>)}
              </ul>
            </Section>
          )}
        </div>
      </div>

      <StatusDialog open={dialog === 'status'} onClose={() => setDialog(null)} current={o.status} options={nextStates} loading={quick.isPending} onSubmit={(status, note, force) => quick.mutate({ status, note, force })} isOnlineUnpaid={['BKASH', 'NAGAD', 'CARD'].includes(o.paymentMethod) && o.paymentStatus !== 'PAID'} canForce={can(me, 'payments.manage')} />
      <CancelDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} loading={quick.isPending} onSubmit={(note) => quick.mutate({ status: 'CANCELLED', note })} prepaid={Number(o.paidAmount) > 0} />
      <BookDialog open={dialog === 'book'} onClose={() => setDialog(null)} orderId={o.id} onDone={refresh} weight={o.packing?.weightGrams} />
      <ManualShipDialog open={dialog === 'manual'} onClose={() => setDialog(null)} orderId={o.id} onDone={refresh} />
      <PaymentDialog open={dialog === 'payment'} onClose={() => setDialog(null)} orderId={o.id} due={due} onDone={refresh} />
      <RefundDialog open={dialog === 'refund'} onClose={() => setDialog(null)} orderId={o.id} max={Number(o.paidAmount) - Number(o.refundedAmount)} onDone={refresh} />
      <AddressDialog open={dialog === 'address'} onClose={() => setDialog(null)} o={o} onDone={refresh} />
      <AssignDialog open={dialog === 'assign'} onClose={() => setDialog(null)} orderId={o.id} current={o.assignedToId} onDone={refresh} />
      <NoteDialog open={dialog === 'note'} onClose={() => setDialog(null)} orderId={o.id} onDone={refresh} />
      {activeShipment && <ShipStatusDialog open={dialog === 'shipStatus'} onClose={() => setDialog(null)} loading={shipStatus.isPending} onSubmit={(status, note) => shipStatus.mutate({ id: activeShipment.id, status, note })} />}
      <ReturnDialog open={dialog === 'return'} onClose={() => setDialog(null)} o={o} onDone={refresh} />
    </div>
  );
}

function Row({ label, value, bold, muted }: { label: string; value: string; bold?: boolean; muted?: boolean }) {
  return <div className={`flex justify-between ${bold ? 'font-semibold' : ''} ${muted ? 'text-muted-foreground' : ''}`}><span>{label}</span><span className="tabular">{value}</span></div>;
}

function CopyBtn({ v }: { v: string }) {
  return <button onClick={() => { navigator.clipboard.writeText(v); toast.success('Copied'); }} className="text-muted-foreground hover:text-foreground" aria-label="Copy"><Copy className="h-3 w-3" /></button>;
}

function useAct(url: string, body: unknown, ok: string, onDone: () => void) {
  return useMutation({ mutationFn: () => api(url, { body }), onSuccess: () => { toast.success(ok); onDone(); } });
}
function RetryButton({ id, onDone }: { id: string; onDone: () => void }) {
  const m = useAct(`/admin/shipments/${id}/retry`, {}, 'Booking retried', onDone);
  return <Button size="xs" variant="outline" loading={m.isPending} onClick={() => m.mutate()}>Retry booking</Button>;
}
function RefreshButton({ id, onDone }: { id: string; onDone: () => void }) {
  const m = useAct(`/admin/shipments/${id}/refresh`, {}, 'Tracking refreshed', onDone);
  return <Button size="xs" variant="ghost" loading={m.isPending} onClick={() => m.mutate()} aria-label="Refresh tracking"><RefreshCw /></Button>;
}
function ReverifyButton({ id, onDone }: { id: string; onDone: () => void }) {
  const m = useAct(`/admin/payments/attempts/${id}/reverify`, {}, 'Payment re-checked with gateway', onDone);
  return <Button size="xs" variant="outline" loading={m.isPending} onClick={() => m.mutate()}>Re-verify</Button>;
}
function CancelShipment({ id, onDone }: { id: string; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => api<{ providerCancelled: boolean }>(`/admin/shipments/${id}/cancel`, { body: { reason } }), onSuccess: (r) => { toast.success(r.providerCancelled ? 'Shipment cancelled with courier' : 'Shipment cancelled here — also cancel it in the courier panel'); setOpen(false); onDone(); } });
  return (
    <>
      <Button size="xs" variant="ghost" className="text-danger" onClick={() => setOpen(true)}>Cancel</Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title="Cancel shipment?" description="The order goes back to awaiting a courier booking." destructive confirmLabel="Cancel shipment" loading={m.isPending} onConfirm={() => reason.length >= 3 ? m.mutate() : toast.error('Enter a reason')}>
        <Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </ConfirmDialog>
    </>
  );
}

function StatusDialog({ open, onClose, current, options, onSubmit, loading, isOnlineUnpaid, canForce }: { open: boolean; onClose: () => void; current: string; options: string[]; onSubmit: (s: string, n?: string, f?: boolean) => void; loading: boolean; isOnlineUnpaid: boolean; canForce: boolean }) {
  const [s, setS] = useState(options[0] ?? '');
  const [note, setNote] = useState('');
  const [force, setForce] = useState(false);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title="Change status" description={`Currently ${titleCase(current)}. Warehouse steps (picking, packing) are driven by their own workflows.`}>
        <div className="space-y-4">
          <Field label="New status"><Select value={s} onChange={(e) => setS(e.target.value)}>{options.map((x) => <option key={x} value={x}>{titleCase(x)}</option>)}</Select></Field>
          <Field label="Note"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason / context (saved to history)" /></Field>
          {s === 'CONFIRMED' && isOnlineUnpaid && canForce && <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Confirm even though online payment isn’t verified</label>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={loading} disabled={!s} onClick={() => onSubmit(s, note || undefined, force || undefined)}>Update</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({ open, onClose, onSubmit, loading, prepaid }: { open: boolean; onClose: () => void; onSubmit: (n: string) => void; loading: boolean; prepaid: boolean }) {
  const [note, setNote] = useState('');
  return (
    <ConfirmDialog open={open} onOpenChange={(v) => !v && onClose()} title="Cancel this order?" description={`Reserved stock is released immediately.${prepaid ? ' A pending refund is created for the amount paid.' : ''}`} destructive confirmLabel="Cancel order" loading={loading} onConfirm={() => (note.trim().length >= 3 ? onSubmit(note) : toast.error('Enter a cancellation reason'))}>
      <Field label="Reason" required><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Customer unreachable after 3 calls" /></Field>
    </ConfirmDialog>
  );
}

function BookDialog({ open, onClose, orderId, onDone, weight }: { open: boolean; onClose: () => void; orderId: string; onDone: () => void; weight?: number }) {
  const providers = useProviders();
  const api_ = providers.data?.filter((p) => p.supportsApi && p.isActive) ?? [];
  const [code, setCode] = useState('');
  const [w, setW] = useState(weight ? String(weight) : '');
  const [note, setNote] = useState('');
  const [opts, setOpts] = useState<Record<string, string>>({});
  const m = useMutation({
    mutationFn: () => api<{ status: string; consignmentId: string | null; lastError: string | null }>(`/admin/shipments/orders/${orderId}/book`, { body: { providerCode: code, weightGrams: w ? Number(w) : undefined, note: note || undefined, options: Object.fromEntries(Object.entries(opts).filter(([, v]) => v)) } }),
    onSuccess: (s) => { if (s.status === 'BOOKING_FAILED') toast.error(`Booking failed: ${s.lastError}`); else toast.success(`Booked · CN ${s.consignmentId}`); onClose(); onDone(); },
  });
  const sel = api_.find((p) => p.code === code);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title="Book courier" description="Creates the parcel in the courier’s system. The order number is sent as the merchant invoice, so retries never create duplicates on couriers that de-duplicate by invoice.">
        <div className="space-y-4">
          <Field label="Courier">
            <Select value={code} onChange={(e) => setCode(e.target.value)}>
              <option value="">Select…</option>
              {api_.map((p) => <option key={p.code} value={p.code} disabled={!p.apiConfigured}>{p.name}{!p.apiConfigured ? ' — API not configured' : ''}</option>)}
            </Select>
          </Field>
          {api_.length > 0 && api_.every((p) => !p.apiConfigured) && <p className="rounded-md bg-warning-soft px-3 py-2 text-xs text-warning">No courier API credentials are configured. Add them in the server environment, or use “Record manual booking”.</p>}
          <Field label="Parcel weight (grams)"><Input type="number" value={w} onChange={(e) => setW(e.target.value)} placeholder="Auto from packing / variant weights" /></Field>
          {sel?.code === 'REDX' && (
            <div className="grid grid-cols-2 gap-3">
              <Field label="REDX area ID"><Input value={opts.deliveryAreaId ?? ''} onChange={(e) => setOpts({ ...opts, deliveryAreaId: e.target.value })} /></Field>
              <Field label="REDX area name"><Input value={opts.deliveryArea ?? ''} onChange={(e) => setOpts({ ...opts, deliveryArea: e.target.value })} /></Field>
            </div>
          )}
          {sel?.code === 'PATHAO' && (
            <div className="grid grid-cols-3 gap-3">
              <Field label="City ID"><Input value={opts.cityId ?? ''} onChange={(e) => setOpts({ ...opts, cityId: e.target.value })} /></Field>
              <Field label="Zone ID"><Input value={opts.zoneId ?? ''} onChange={(e) => setOpts({ ...opts, zoneId: e.target.value })} /></Field>
              <Field label="Area ID"><Input value={opts.areaId ?? ''} onChange={(e) => setOpts({ ...opts, areaId: e.target.value })} /></Field>
            </div>
          )}
          <Field label="Note to courier"><Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!code} onClick={() => m.mutate()}>Book parcel</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ManualShipDialog({ open, onClose, orderId, onDone }: { open: boolean; onClose: () => void; orderId: string; onDone: () => void }) {
  const providers = useProviders();
  const [f, setF] = useState({ providerCode: '', consignmentId: '', trackingCode: '', deliveryFee: '', codFee: '' });
  const m = useMutation({ mutationFn: () => api(`/admin/shipments/orders/${orderId}/manual`, { body: { ...f, deliveryFee: Number(f.deliveryFee || 0), codFee: Number(f.codFee || 0), trackingCode: f.trackingCode || undefined } }), onSuccess: () => { toast.success('Booking recorded'); onClose(); onDone(); } });
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title="Record manual booking" description="Booked in the courier’s merchant panel? Record the consignment here so tracking, COD and settlement stay accurate.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Courier" className="sm:col-span-2"><Select value={f.providerCode} onChange={(e) => setF({ ...f, providerCode: e.target.value })}><option value="">Select…</option>{providers.data?.filter((p) => p.isActive).map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</Select></Field>
          <Field label="Consignment ID" required><Input value={f.consignmentId} onChange={(e) => setF({ ...f, consignmentId: e.target.value })} /></Field>
          <Field label="Tracking code"><Input value={f.trackingCode} onChange={(e) => setF({ ...f, trackingCode: e.target.value })} placeholder="Same as consignment" /></Field>
          <Field label="Delivery fee (৳)"><Input type="number" value={f.deliveryFee} onChange={(e) => setF({ ...f, deliveryFee: e.target.value })} /></Field>
          <Field label="COD fee (৳)"><Input type="number" value={f.codFee} onChange={(e) => setF({ ...f, codFee: e.target.value })} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!f.providerCode || f.consignmentId.length < 2} onClick={() => m.mutate()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ShipStatusDialog({ open, onClose, onSubmit, loading }: { open: boolean; onClose: () => void; onSubmit: (s: string, n?: string) => void; loading: boolean }) {
  const [s, setS] = useState('PICKED_UP');
  const [note, setNote] = useState('');
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title="Update shipment status" description="For manual couriers, or to correct a missed update. The order status follows automatically (handover deducts stock; delivery marks COD collected).">
        <div className="space-y-4">
          <Field label="Status"><Select value={s} onChange={(e) => setS(e.target.value)}>{['PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'PARTIAL_DELIVERED', 'DELIVERY_FAILED', 'RETURNING', 'RETURNED'].map((x) => <option key={x} value={x}>{titleCase(x)}</option>)}</Select></Field>
          <Field label="Note / failure reason"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={loading} onClick={() => onSubmit(s, note || undefined)}>Update</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PaymentDialog({ open, onClose, orderId, due, onDone }: { open: boolean; onClose: () => void; orderId: string; due: number; onDone: () => void }) {
  const [f, setF] = useState({ method: 'BANK_TRANSFER', amount: String(due), reference: '', note: '' });
  const m = useMutation({ mutationFn: () => api(`/admin/payments/orders/${orderId}/manual`, { body: { ...f, amount: Number(f.amount) } }), onSuccess: () => { toast.success('Payment recorded'); onClose(); onDone(); } });
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title="Record payment" description="For payments received outside the gateways (bank transfer, bKash/Nagad personal, cash). The reference must be unique.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Method"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{['BANK_TRANSFER', 'BKASH', 'NAGAD', 'CARD', 'MANUAL'].map((x) => <option key={x} value={x}>{titleCase(x)}</option>)}</Select></Field>
          <Field label="Amount (৳)" hint={`Due: ${money(due)}`}><Input type="number" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
          <Field label="Transaction / reference ID" className="sm:col-span-2" required><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
          <Field label="Note" className="sm:col-span-2"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={f.reference.length < 3 || !Number(f.amount)} onClick={() => m.mutate()}>Record</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RefundDialog({ open, onClose, orderId, max, onDone }: { open: boolean; onClose: () => void; orderId: string; max: number; onDone: () => void }) {
  const [amount, setAmount] = useState(String(max));
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => api(`/admin/payments/orders/${orderId}/refunds`, { body: { amount: Number(amount), reason } }), onSuccess: () => { toast.success('Refund created — process it from Finance › Refunds'); onClose(); onDone(); } });
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title="Issue refund" description="Creates a pending refund. Money moves only when it is processed (via gateway API or with a manual transfer reference).">
        <div className="space-y-4">
          <Field label="Amount (৳)" hint={`Refundable: ${money(max)}`}><Input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={reason.length < 3 || !Number(amount) || Number(amount) > max} onClick={() => m.mutate()}>Create refund</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddressDialog({ open, onClose, o, onDone }: { open: boolean; onClose: () => void; o: O; onDone: () => void }) {
  const [f, setF] = useState({ name: o.shippingName, phone: o.shippingPhone, altPhone: o.shippingAltPhone ?? '', district: o.shippingDistrict, area: o.shippingArea, address: o.shippingAddress, instructions: o.deliveryInstructions ?? '' });
  const m = useMutation({ mutationFn: () => api(`/admin/orders/${o.id}/shipping`, { method: 'PATCH', body: f }), onSuccess: () => { toast.success('Address updated'); onClose(); onDone(); } });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent title="Edit delivery details">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input value={f.name} onChange={set('name')} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={set('phone')} /></Field>
          <Field label="Alt. phone"><Input value={f.altPhone} onChange={set('altPhone')} /></Field>
          <Field label="District"><Select value={f.district} onChange={set('district')}>{BD_DISTRICTS.map((d) => <option key={d}>{d}</option>)}</Select></Field>
          <Field label="Area / thana" className="sm:col-span-2"><Input value={f.area} onChange={set('area')} /></Field>
          <Field label="Address" className="sm:col-span-2"><Input value={f.address} onChange={set('address')} /></Field>
          <Field label="Delivery instructions" className="sm:col-span-2"><Input value={f.instructions} onChange={set('instructions')} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ open, onClose, orderId, current, onDone }: { open: boolean; onClose: () => void; orderId: string; current: string | null; onDone: () => void }) {
  const staff = useStaff();
  const [v, setV] = useState(current ?? '');
  const m = useMutation({ mutationFn: () => api('/admin/orders/assign', { body: { ids: [orderId], userId: v || null } }), onSuccess: () => { toast.success('Assignment saved'); onClose(); onDone(); } });
  return (
    <Dialog open={open} onOpenChange={(x) => !x && onClose()}>
      <DialogContent title="Assign order" size="sm">
        <Field label="Staff member"><Select value={v} onChange={(e) => setV(e.target.value)}><option value="">Unassigned</option>{staff.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NoteDialog({ open, onClose, orderId, onDone }: { open: boolean; onClose: () => void; orderId: string; onDone: () => void }) {
  const [body, setBody] = useState('');
  const [type, setType] = useState<'INTERNAL' | 'CUSTOMER'>('INTERNAL');
  const m = useMutation({ mutationFn: () => api(`/admin/orders/${orderId}/notes`, { body: { type, body } }), onSuccess: () => { toast.success('Note added'); setBody(''); onClose(); onDone(); } });
  return (
    <Dialog open={open} onOpenChange={(x) => !x && onClose()}>
      <DialogContent title="Add note">
        <div className="space-y-4">
          <Field label="Visibility"><Select value={type} onChange={(e) => setType(e.target.value as 'INTERNAL')}><option value="INTERNAL">Internal (staff only)</option><option value="CUSTOMER">Customer note (shown in their account)</option></Select></Field>
          <Field label="Note"><Textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!body.trim()} onClick={() => m.mutate()}>Add note</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReturnDialog({ open, onClose, o, onDone }: { open: boolean; onClose: () => void; o: O; onDone: () => void }) {
  const type = 'RETURN';
  const [reason, setReason] = useState('');
  const [qty, setQty] = useState<Record<string, number>>({});
  const m = useMutation({
    mutationFn: () => api<{ id: string }>(`/admin/returns/orders/${o.id}`, { body: { type, reason, items: Object.entries(qty).filter(([, q]) => q > 0).map(([orderItemId, quantity]) => ({ orderItemId, quantity })) } }),
    onSuccess: (r) => { toast.success('Return created'); onClose(); onDone(); window.location.href = `/admin/returns/${r.id}`; },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <Dialog open={open} onOpenChange={(x) => !x && onClose()}>
      <DialogContent title="Create return" description="For returns arranged by phone or chat. The return starts as Approved.">
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">Exchanges (choosing a new size/colour) are requested by the customer from their account, or create a return here and a new order for the replacement.</p>
          <div className="space-y-2">
            {o.items.map((it: O) => (
              <div key={it.id} className="flex items-center justify-between gap-3 text-[13px]">
                <span className="truncate">{it.productName} · {it.variantLabel}</span>
                <Input type="number" min={0} max={it.quantity - it.returnedQty} className="w-20" value={qty[it.id] ?? 0} onChange={(e) => setQty({ ...qty, [it.id]: Math.max(0, Math.min(it.quantity - it.returnedQty, Number(e.target.value))) })} />
              </div>
            ))}
          </div>
          <Field label="Reason" required><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={reason.length < 3 || !Object.values(qty).some((q) => q > 0)} onClick={() => m.mutate()}>Create</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
