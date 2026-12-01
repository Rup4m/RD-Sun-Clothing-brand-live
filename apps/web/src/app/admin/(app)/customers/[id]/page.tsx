'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Ban, Gift, MessageSquare, ShieldCheck } from 'lucide-react';
import { DetailSkeleton, ErrorState, Money, PageHeader, Section, StatCard, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Field, Input, KV, Select, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { ago, date, money, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function CustomerDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['customer', id], queryFn: () => api<any>(`/admin/customers/${id}`) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['customer', id] });
  const [note, setNote] = useState('');
  const [block, setBlock] = useState(false);
  const [loyalty, setLoyalty] = useState(false);
  const [ticket, setTicket] = useState(false);
  const addNote = useMutation({ mutationFn: () => api(`/admin/customers/${id}/notes`, { body: { body: note } }), onSuccess: () => { setNote(''); refresh(); } });
  const toggleBlock = useMutation({ mutationFn: (v: boolean) => api(`/admin/customers/${id}`, { method: 'PATCH', body: { isBlocked: v } }), onSuccess: () => { toast.success('Updated'); setBlock(false); refresh(); } });
  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const c = q.data;
  const w = can(me, 'customers.write');
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/customers', label: 'Customers' }} title={<span className="flex items-center gap-2">{c.name}{c.user?.phoneVerifiedAt && <ShieldCheck className="h-4 w-4 text-success" aria-label="Verified account" />}{c.isBlocked && <Badge tone="danger">Blocked</Badge>}</span>} description={`${c.phone}${c.email ? ` · ${c.email}` : ''} · customer since ${date(c.createdAt)}`}
        actions={<>{can(me, 'support.manage') && <Button size="sm" variant="outline" onClick={() => setTicket(true)}><MessageSquare /> Log contact</Button>}{w && <Button size="sm" variant="outline" onClick={() => setLoyalty(true)}><Gift /> Points</Button>}{w && <Button size="sm" variant={c.isBlocked ? 'outline' : 'destructive'} onClick={() => setBlock(true)}><Ban /> {c.isBlocked ? 'Unblock' : 'Block'}</Button>}</>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="Total spent" value={money(c.totalSpent)} hint="Delivered orders" />
        <StatCard label="Orders" value={c.orderCount} hint={`${c.deliveredCount} delivered`} />
        <StatCard label="Avg. order" value={money(c.averageOrderValue)} />
        <StatCard label="Cancelled / returned" value={`${c.cancelledCount} / ${c.returnedCount}`} tone={c.cancelledCount + c.returnedCount > 2 ? 'warning' : undefined} />
        <StatCard label="Loyalty points" value={c.loyaltyPoints} />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Tabs defaultValue="orders">
            <TabsList><TabsTrigger value="orders">Orders ({c.orders.length})</TabsTrigger><TabsTrigger value="returns">Returns ({c.returns.length})</TabsTrigger><TabsTrigger value="support">Support ({c.tickets.length})</TabsTrigger><TabsTrigger value="loyalty">Loyalty</TabsTrigger></TabsList>
            <TabsContent value="orders" className="surface p-0">
              <table className="w-full text-[13px]"><tbody>{c.orders.map((o: any) => <tr key={o.id} className="border-b last:border-0 hover:bg-subtle/60"><td className="px-5 py-2.5"><Link className="font-medium tabular link" href={`/admin/orders/${o.id}`}>{o.orderNumber}</Link></td><td className="text-muted-foreground">{date(o.createdAt)}</td><td><StatusBadge status={o.status} /></td><td className="text-xs text-muted-foreground">{o.paymentMethod}</td><td className="px-5 text-right"><Money value={o.grandTotal} /></td></tr>)}</tbody></table>
              {c.orders.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No orders.</p>}
            </TabsContent>
            <TabsContent value="returns" className="surface p-4 text-[13px]">{c.returns.length === 0 ? <p className="text-muted-foreground">No returns.</p> : <ul className="space-y-2">{c.returns.map((r: any) => <li key={r.id} className="flex justify-between"><Link href={`/admin/returns/${r.id}`} className="tabular link">{r.returnNo}</Link><span className="flex gap-2"><Badge tone="outline">{titleCase(r.type)}</Badge><StatusBadge status={r.status} /></span></li>)}</ul>}</TabsContent>
            <TabsContent value="support" className="space-y-2">{c.tickets.length === 0 ? <p className="surface p-4 text-[13px] text-muted-foreground">No support history.</p> : c.tickets.map((t: any) => <div key={t.id} className="surface p-3 text-[13px]"><div className="flex justify-between"><span className="font-medium">{t.subject}</span><StatusBadge status={t.status} /></div><div className="text-xs text-muted-foreground">{titleCase(t.channel)} · {ago(t.createdAt)}</div><p className="mt-1 whitespace-pre-wrap">{t.body}</p>{t.resolution && <p className="mt-1 text-xs text-success">Resolution: {t.resolution}</p>}</div>)}</TabsContent>
            <TabsContent value="loyalty" className="surface p-4 text-[13px]">{c.loyalty.length === 0 ? <p className="text-muted-foreground">No points activity.</p> : <ul className="space-y-1.5">{c.loyalty.map((l: any) => <li key={l.id} className="flex justify-between"><span>{l.reason.startsWith('manual:') ? l.reason.split(':')[1] : titleCase(l.reason.replace('.', '_'))}</span><span className={l.points > 0 ? 'text-success' : 'text-danger'}>{l.points > 0 ? '+' : ''}{l.points}</span></li>)}</ul>}</TabsContent>
          </Tabs>
        </div>
        <div className="space-y-5">
          <Section title="Contact">
            <KV items={[['Phone', <a key="p" href={`tel:${c.phone}`} className="tabular link">{c.phone}</a>], ['Alt. phone', c.altPhone], ['Email', c.email], ['Account', c.user ? `Registered${c.user.lastLoginAt ? ` · last login ${ago(c.user.lastLoginAt)}` : ''}` : 'Guest'], ['Segments', <div key="s" className="flex flex-wrap gap-1">{c.segments.map((s: string) => <Badge key={s}>{s}</Badge>)}</div>]]} />
            {c.addresses.length > 0 && <div className="mt-4 space-y-2 border-t pt-4">{c.addresses.map((a: any) => <div key={a.id} className="text-[13px]"><div className="font-medium">{a.label ?? a.name} {a.isDefault && <Badge>default</Badge>}</div><div className="text-muted-foreground">{a.address}, {a.area}, {a.district}</div></div>)}</div>}
          </Section>
          <Section title="Internal notes">
            {w && <div className="mb-3 flex gap-2"><Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Prefers evening delivery" /><Button size="sm" disabled={!note.trim()} loading={addNote.isPending} onClick={() => addNote.mutate()}>Add</Button></div>}
            <ul className="space-y-3">{c.customerNotes.map((n: any) => <li key={n.id} className="text-[13px]"><p className="whitespace-pre-wrap">{n.body}</p><div className="text-xs text-muted-foreground">{n.authorName ?? 'Staff'} · {ago(n.createdAt)}</div></li>)}</ul>
          </Section>
        </div>
      </div>
      <ConfirmDialog open={block} onOpenChange={setBlock} title={c.isBlocked ? 'Unblock customer?' : 'Block customer?'} description={c.isBlocked ? 'They will be able to place orders again.' : 'Blocked customers cannot place new orders (checkout is refused with a support message).'} destructive={!c.isBlocked} confirmLabel={c.isBlocked ? 'Unblock' : 'Block'} loading={toggleBlock.isPending} onConfirm={() => toggleBlock.mutate(!c.isBlocked)} />
      {loyalty && <LoyaltyDialog id={id} onClose={() => { setLoyalty(false); refresh(); }} />}
      {ticket && <TicketDialog customerId={id} orders={c.orders} onClose={() => { setTicket(false); refresh(); }} />}
    </div>
  );
}

function LoyaltyDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [points, setPoints] = useState('');
  const [reason, setReason] = useState('');
  const m = useMutation({ mutationFn: () => api(`/admin/customers/${id}/loyalty`, { body: { points: Number(points), reason } }), onSuccess: () => { toast.success('Points updated'); onClose(); } });
  return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent title="Adjust loyalty points" size="sm"><div className="space-y-4"><Field label="Points (negative to deduct)"><Input type="number" value={points} onChange={(e) => setPoints(e.target.value)} /></Field><Field label="Reason"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div><DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!Number(points) || reason.length < 3} onClick={() => m.mutate()}>Save</Button></DialogFooter></DialogContent></Dialog>;
}

function TicketDialog({ customerId, orders, onClose }: { customerId: string; orders: any[]; onClose: () => void }) {
  const [f, setF] = useState({ subject: '', body: '', channel: 'PHONE', orderId: '' });
  const m = useMutation({ mutationFn: () => api('/admin/customers/support', { body: { ...f, customerId, orderId: f.orderId || null } }), onSuccess: () => { toast.success('Contact logged'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Log customer contact">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Channel"><Select value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })}>{['PHONE', 'WHATSAPP', 'SOCIAL', 'EMAIL', 'CHAT', 'IN_PERSON'].map((c) => <option key={c} value={c}>{titleCase(c)}</option>)}</Select></Field>
          <Field label="Related order"><Select value={f.orderId} onChange={(e) => setF({ ...f, orderId: e.target.value })}><option value="">None</option>{orders.map((o) => <option key={o.id} value={o.id}>{o.orderNumber}</option>)}</Select></Field>
          <Field label="Subject" className="sm:col-span-2"><Input value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
          <Field label="Details" className="sm:col-span-2"><Textarea rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={f.subject.length < 3 || f.body.length < 3} onClick={() => m.mutate()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
