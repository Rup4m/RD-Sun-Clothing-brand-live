'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { AccountShell } from '@/components/store/account-nav';
import { useStoreConfig } from '@/components/store/cart';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Field, Input, Select, Skeleton } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { money } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Account() {
  const qc = useQueryClient();
  const sp = useSearchParams();
  const me = useMe();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api<any>('/account/profile'), enabled: me.data?.type === 'CUSTOMER' });
  const addresses = useQuery({ queryKey: ['addresses'], queryFn: () => api<any[]>('/account/addresses'), enabled: !!me.data?.customerId });
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [addr, setAddr] = useState<any | null>(null);
  const verify = useMutation({ mutationFn: () => api('/auth/verify', { body: { channel: 'PHONE', code } }), onSuccess: () => { toast.success('Phone verified'); setCode(''); qc.invalidateQueries(); }, onError: (e) => toast.error(errorMessage(e)) });
  const resend = useMutation({ mutationFn: () => api('/auth/verify/resend', { body: { channel: 'PHONE' } }), onSuccess: () => toast.success('Code sent'), onError: (e) => toast.error(errorMessage(e)) });
  const save = useMutation({ mutationFn: () => api('/account/profile', { method: 'PATCH', body: { name: name || profile.data.name, email: profile.data.email } }), onSuccess: () => { toast.success('Saved'); qc.invalidateQueries({ queryKey: ['profile'] }); qc.invalidateQueries({ queryKey: ['me'] }); } });
  const delAddr = useMutation({ mutationFn: (id: string) => api(`/account/addresses/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['addresses'] }) });
  const p = profile.data;
  return (
    <AccountShell title="Your account">
      {!p ? <Skeleton className="h-60 rounded-xl" /> : (
        <div className="space-y-8">
          {!p.phoneVerifiedAt && (
            <div className="rounded-xl border border-warning/40 bg-warning-soft/50 p-5">
              <div className="flex items-center gap-2 text-sm font-medium"><ShieldAlert className="h-4 w-4 text-warning" /> Verify your phone {sp.get('verify') && '— we just sent you a code'}</div>
              <p className="mt-1 text-[13px] text-muted-foreground">Verification activates order history, addresses and returns for {p.phone}.</p>
              <form onSubmit={(e) => { e.preventDefault(); verify.mutate(); }} className="mt-3 flex max-w-sm gap-2"><Input inputMode="numeric" maxLength={6} placeholder="6-digit code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /><Button type="submit" loading={verify.isPending} disabled={code.length !== 6}>Verify</Button></form>
              <button onClick={() => resend.mutate()} className="mt-2 text-xs text-muted-foreground underline-offset-4 hover:underline">Resend code</button>
            </div>
          )}
          {p.customer && (
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Orders</div><div className="mt-1 text-xl">{p.customer.orderCount}</div></div>
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Spent</div><div className="mt-1 text-xl tabular">{money(p.customer.totalSpent)}</div></div>
              <div className="rounded-xl border p-4"><div className="text-xs text-muted-foreground">Points</div><div className="mt-1 text-xl">{p.customer.loyaltyPoints}</div></div>
            </div>
          )}
          <section className="rounded-xl border p-5">
            <h2 className="mb-4 text-sm font-medium">Details</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Name"><Input defaultValue={p.name} onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="Phone"><div className="flex h-9 items-center gap-2 text-sm">{p.phone}{p.phoneVerifiedAt && <Badge tone="success"><Check className="h-3 w-3" /> verified</Badge>}</div></Field>
              <Field label="Email"><div className="flex h-9 items-center text-sm text-muted-foreground">{p.email ?? '—'}</div></Field>
            </div>
            <Button className="mt-4" variant="outline" size="sm" loading={save.isPending} disabled={!name || name === p.name} onClick={() => save.mutate()}>Save</Button>
          </section>
          {me.data?.customerId && (
            <section className="rounded-xl border p-5">
              <div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-medium">Addresses</h2><Button size="sm" variant="outline" onClick={() => setAddr({ label: '', name: p.name, phone: p.phone, altPhone: '', district: 'Dhaka', area: '', address: '', instructions: '', isDefault: !addresses.data?.length })}><Plus /> Add</Button></div>
              <div className="grid gap-3 sm:grid-cols-2">
                {addresses.data?.map((a) => (
                  <div key={a.id} className="rounded-lg border p-4 text-[13px]">
                    <div className="flex items-center justify-between"><span className="font-medium">{a.label || a.name} {a.isDefault && <Badge>Default</Badge>}</span><span className="flex gap-1"><button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setAddr(a)}>Edit</button><button aria-label="Delete address" onClick={() => delAddr.mutate(a.id)}><Trash2 className="h-3.5 w-3.5 text-muted-foreground" /></button></span></div>
                    <div className="mt-1 text-muted-foreground">{a.name} · {a.phone}<br />{a.address}, {a.area}, {a.district}</div>
                  </div>
                ))}
                {addresses.data?.length === 0 && <p className="text-[13px] text-muted-foreground">No saved addresses.</p>}
              </div>
            </section>
          )}
        </div>
      )}
      {addr && <AddressDialog a={addr} onClose={() => { setAddr(null); qc.invalidateQueries({ queryKey: ['addresses'] }); }} />}
    </AccountShell>
  );
}

function AddressDialog({ a, onClose }: { a: any; onClose: () => void }) {
  const cfg = useStoreConfig();
  const [f, setF] = useState({ label: a.label ?? '', name: a.name, phone: a.phone, altPhone: a.altPhone ?? '', district: a.district, area: a.area, address: a.address, instructions: a.instructions ?? '', isDefault: a.isDefault });
  const m = useMutation({ mutationFn: () => (a.id ? api(`/account/addresses/${a.id}`, { method: 'PUT', body: f }) : api('/account/addresses', { body: f })), onSuccess: () => { toast.success('Address saved'); onClose(); }, onError: (e) => toast.error(errorMessage(e)) });
  const s = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={a.id ? 'Edit address' : 'New address'}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Label"><Input value={f.label} onChange={s('label')} placeholder="Home, Office…" /></Field>
          <Field label="Recipient"><Input value={f.name} onChange={s('name')} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={s('phone')} /></Field>
          <Field label="Alt. phone"><Input value={f.altPhone} onChange={s('altPhone')} /></Field>
          <Field label="District"><Select value={f.district} onChange={s('district')}>{cfg.data?.districts.map((d) => <option key={d}>{d}</option>)}</Select></Field>
          <Field label="Area / thana"><Input value={f.area} onChange={s('area')} /></Field>
          <Field label="Address" className="sm:col-span-2"><Input value={f.address} onChange={s('address')} /></Field>
          <Field label="Instructions" className="sm:col-span-2"><Input value={f.instructions} onChange={s('instructions')} /></Field>
          <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.target.checked })} /> Default address</label>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
