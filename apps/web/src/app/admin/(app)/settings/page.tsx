'use client';

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { DataTable, Paged, type Column } from '@/components/admin/data-table';
import { ErrorState, PageHeader, Section, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Checkbox, Field, Input, Select, Skeleton, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { BD_DISTRICTS, useProviders } from '@/lib/hooks';
import { ago, money, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Settings() {
  const { data: me } = useMe();
  const full = can(me, 'settings.manage');
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api<any>('/admin/settings'), enabled: full });
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="animate-fade-in">
      <PageHeader title="Settings" description="Store configuration. Secrets (payment & courier credentials, SMTP, SMS keys) live in server environment variables, never in the database." />
      <Tabs defaultValue={full ? 'brand' : 'couriers'}>
        <TabsList className="flex-wrap">
          {full && <><TabsTrigger value="brand">Brand</TabsTrigger><TabsTrigger value="store">Store</TabsTrigger><TabsTrigger value="payments">Payments</TabsTrigger><TabsTrigger value="shipping">Shipping zones</TabsTrigger></>}
          <TabsTrigger value="couriers">Couriers</TabsTrigger>
          {full && <><TabsTrigger value="notifications">Notifications</TabsTrigger><TabsTrigger value="labels">Labels</TabsTrigger><TabsTrigger value="messages">Message log</TabsTrigger></>}
        </TabsList>
        {full && !q.data ? <Skeleton className="mt-4 h-80 rounded-xl" /> : (
          <>
            {full && (
              <>
                <TabsContent value="brand"><SettingForm k="brand" value={q.data.settings.brand} fields={[['name', 'Brand name'], ['tagline', 'Tagline'], ['announcement', 'Announcement bar (storefront)'], ['supportPhone', 'Support phone'], ['supportEmail', 'Support email'], ['address', 'Address (invoices & labels)'], ['facebook', 'Facebook URL'], ['instagram', 'Instagram URL']]} /></TabsContent>
                <TabsContent value="store"><SettingForm k="store" value={q.data.settings.store} fields={[['guestCheckout', 'Allow guest checkout', 'bool'], ['autoConfirmPrepaid', 'Auto-confirm orders after verified online payment', 'bool'], ['minOrderAmount', 'Minimum order amount (৳)', 'number'], ['maxQtyPerItem', 'Max quantity per item per order', 'number'], ['reservationTtlMinutes', 'Online payment window (minutes) before stock is released', 'number'], ['returnWindowDays', 'Return window (days after delivery)', 'number'], ['loyaltyPointsPer100', 'Loyalty points per ৳100 delivered', 'number'], ['lowStockDefault', 'Default reorder level for new variants', 'number']]} /></TabsContent>
                <TabsContent value="payments">
                  <div className="grid gap-5 lg:grid-cols-2">
                    <SettingForm k="payments" value={q.data.settings.payments} fields={[['cod', 'Cash on delivery', 'bool'], ['bkash', 'bKash', 'bool'], ['nagad', 'Nagad', 'bool'], ['card', 'Cards (SSLCommerz)', 'bool'], ['codMaxAmount', 'COD limit per order (৳)', 'number']]} />
                    <Section title="Gateway credentials">
                      <ul className="space-y-2 text-[13px]">{Object.entries(q.data.integrations.payments).map(([k, v]) => <li key={k} className="flex justify-between"><span>{k === 'card' ? 'SSLCommerz' : titleCase(k)}</span><Badge tone={v ? 'success' : 'neutral'} dot>{v ? 'Configured' : 'Missing env vars'}</Badge></li>)}</ul>
                      <p className="mt-3 text-xs text-muted-foreground">A method is offered at checkout only when it is enabled here AND its credentials are configured on the server. See <code>.env.example</code>.</p>
                    </Section>
                  </div>
                </TabsContent>
                <TabsContent value="shipping"><Zones /></TabsContent>
                <TabsContent value="notifications">
                  <div className="grid gap-5 lg:grid-cols-2">
                    <SettingForm k="notifications" value={q.data.settings.notifications} fields={[['smsOnOrderPlaced', 'SMS when an order is placed', 'bool'], ['smsOnShipped', 'SMS when shipped (with tracking)', 'bool'], ['smsOnDelivered', 'SMS when delivered', 'bool'], ['emailOnOrderPlaced', 'Email order confirmation', 'bool']]} />
                    <Section title="Channels">
                      <ul className="space-y-2 text-[13px]">{Object.entries(q.data.integrations.messaging).map(([k, v]) => <li key={k} className="flex justify-between"><span>{titleCase(k)}</span><Badge tone={v ? 'success' : 'neutral'} dot>{v ? 'Configured' : 'Not configured'}</Badge></li>)}</ul>
                      <p className="mt-3 text-xs text-muted-foreground">Unconfigured channels are logged as “skipped” — never reported as sent. In-app notifications for staff always work.</p>
                    </Section>
                  </div>
                </TabsContent>
                <TabsContent value="labels"><SettingForm k="labels" value={q.data.settings.labels} fields={[['template', 'Default label template', 'select', ['thermal-50x30', 'thermal-38x25', 'a4-3x8']], ['showPrice', 'Print price on labels', 'bool']]} /></TabsContent>
                <TabsContent value="messages"><Messages /></TabsContent>
              </>
            )}
            <TabsContent value="couriers"><Couriers /></TabsContent>
          </>
        )}
      </Tabs>
    </div>
  );
}

function SettingForm({ k, value, fields }: { k: string; value: Record<string, any>; fields: Array<[string, string, ('bool' | 'number' | 'select')?, string[]?]> }) {
  const qc = useQueryClient();
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const m = useMutation({ mutationFn: () => api(`/admin/settings/${k}`, { method: 'PUT', body: v }), onSuccess: () => { toast.success('Settings saved'); qc.invalidateQueries({ queryKey: ['settings'] }); } });
  return (
    <Section title={titleCase(k)} action={<Button size="sm" loading={m.isPending} onClick={() => m.mutate()}>Save</Button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map(([key, label, type, opts]) =>
          type === 'bool' ? (
            <label key={key} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-[13px] sm:col-span-2"><span>{label}</span><Switch checked={!!v[key]} onCheckedChange={(c) => setV({ ...v, [key]: c })} /></label>
          ) : type === 'select' ? (
            <Field key={key} label={label}><Select value={v[key]} onChange={(e) => setV({ ...v, [key]: e.target.value })}>{opts!.map((o) => <option key={o}>{o}</option>)}</Select></Field>
          ) : (
            <Field key={key} label={label} className={type === 'number' ? '' : 'sm:col-span-2'}><Input type={type === 'number' ? 'number' : 'text'} value={v[key] ?? ''} onChange={(e) => setV({ ...v, [key]: type === 'number' ? Number(e.target.value) : e.target.value })} /></Field>
          ),
        )}
      </div>
    </Section>
  );
}

function Zones() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['zones'], queryFn: () => api<any[]>('/admin/shipping-zones') });
  const [edit, setEdit] = useState<any | null>(null);
  const save = useMutation({ mutationFn: (b: any) => { const { id, createdAt: _c, ...body } = b; return id ? api(`/admin/shipping-zones/${id}`, { method: 'PUT', body }) : api('/admin/shipping-zones', { body }); }, onSuccess: () => { toast.success('Zone saved'); setEdit(null); qc.invalidateQueries({ queryKey: ['zones'] }); } });
  const del = useMutation({ mutationFn: (id: string) => api(`/admin/shipping-zones/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['zones'] }) });
  const cols: Column<any>[] = [
    { id: 'name', header: 'Zone', cell: (r) => <div><div className="font-medium">{r.name} {r.isDefault && <Badge tone="brand">Fallback</Badge>}</div><div className="line-clamp-1 max-w-md text-xs text-muted-foreground">{r.isDefault ? 'All other districts' : r.districts.join(', ')}</div></div> },
    { id: 'charge', header: 'Charge', align: 'right', cell: (r) => money(r.charge) },
    { id: 'free', header: 'Free above', align: 'right', cell: (r) => (r.freeShippingThreshold ? money(r.freeShippingThreshold) : '—') },
    { id: 'days', header: 'ETA', cell: (r) => r.estimatedDays ?? '—' },
    { id: 'active', header: 'Status', cell: (r) => <StatusBadge status={r.isActive ? 'ACTIVE' : 'ARCHIVED'} /> },
  ];
  return (
    <>
      <div className="mb-3 flex justify-end"><Button size="sm" onClick={() => setEdit({ name: '', districts: [], charge: 100, freeShippingThreshold: '', estimatedDays: '', isDefault: false, isActive: true })}><Plus /> Add zone</Button></div>
      <DataTable columns={cols} rows={q.data} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => setEdit({ ...r, charge: Number(r.charge), freeShippingThreshold: r.freeShippingThreshold ? Number(r.freeShippingThreshold) : '' })} rowActions={(r) => [{ label: 'Delete', icon: <Trash2 />, destructive: true, onClick: () => del.mutate(r.id) }]} />
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={edit.id ? edit.name : 'New shipping zone'} size="lg">
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Name" className="sm:col-span-2"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Charge ৳"><Input type="number" value={edit.charge} onChange={(e) => setEdit({ ...edit, charge: e.target.value })} /></Field>
              <Field label="Free above ৳"><Input type="number" value={edit.freeShippingThreshold} onChange={(e) => setEdit({ ...edit, freeShippingThreshold: e.target.value })} /></Field>
              <Field label="Delivery estimate" className="sm:col-span-2"><Input value={edit.estimatedDays ?? ''} onChange={(e) => setEdit({ ...edit, estimatedDays: e.target.value })} placeholder="2–3 days" /></Field>
              <label className="flex items-center gap-2 text-[13px]"><Switch checked={edit.isDefault} onCheckedChange={(c) => setEdit({ ...edit, isDefault: c })} /> Fallback zone</label>
              <label className="flex items-center gap-2 text-[13px]"><Switch checked={edit.isActive} onCheckedChange={(c) => setEdit({ ...edit, isActive: c })} /> Active</label>
            </div>
            {!edit.isDefault && (
              <div className="mt-4"><div className="mb-2 text-[13px] font-medium">Districts</div>
                <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border p-3 sm:grid-cols-4">{BD_DISTRICTS.map((d) => <label key={d} className="flex items-center gap-2 text-[12.5px]"><Checkbox checked={edit.districts.includes(d)} onCheckedChange={(c) => setEdit({ ...edit, districts: c ? [...edit.districts, d] : edit.districts.filter((x: string) => x !== d) })} />{d}</label>)}</div>
              </div>
            )}
            <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} disabled={!edit.name} onClick={() => save.mutate({ ...edit, charge: Number(edit.charge), freeShippingThreshold: edit.freeShippingThreshold === '' ? null : Number(edit.freeShippingThreshold), estimatedDays: edit.estimatedDays || null })}>Save</Button></DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function Couriers() {
  const qc = useQueryClient();
  const q = useProviders();
  const [edit, setEdit] = useState<any | null>(null);
  const save = useMutation({ mutationFn: (b: any) => (b.id ? api(`/admin/shipments/providers/${b.id}`, { method: 'PUT', body: { name: b.name, isActive: b.isActive, trackingUrl: b.trackingUrl || null, config: b.config } }) : api('/admin/shipments/providers', { body: { code: b.code, name: b.name, trackingUrl: b.trackingUrl || null } })), onSuccess: () => { toast.success('Courier saved'); setEdit(null); qc.invalidateQueries({ queryKey: ['providers'] }); } });
  const hook = (code: string) => `${window.location.origin}/api/v1/webhooks/couriers/${code.toLowerCase()}${code === 'REDX' ? '?token=YOUR_REDX_WEBHOOK_TOKEN' : ''}`;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {q.data?.map((p) => (
        <div key={p.id} className="surface p-4">
          <div className="flex items-center justify-between"><span className="font-semibold">{p.name}</span><div className="flex gap-1.5">{p.supportsApi ? <Badge tone={p.apiConfigured ? 'success' : 'warning'} dot>{p.apiConfigured ? 'API ready' : 'API credentials missing'}</Badge> : <Badge>Manual only</Badge>}<StatusBadge status={p.isActive ? 'ACTIVE' : 'ARCHIVED'} /></div></div>
          {p.supportsApi && <div className="mt-3 text-xs text-muted-foreground"><div className="mb-1">Webhook URL (paste in the courier’s merchant panel):</div><div className="flex items-center gap-1.5"><code className="truncate rounded bg-muted px-2 py-1">{hook(p.code)}</code><button onClick={() => { navigator.clipboard.writeText(hook(p.code)); toast.success('Copied'); }} aria-label="Copy"><Copy className="h-3.5 w-3.5" /></button></div></div>}
          {!p.supportsCancel && p.supportsApi && <p className="mt-2 text-xs text-muted-foreground">No cancel API — cancellations must also be done in the merchant panel.</p>}
          <Button size="xs" variant="outline" className="mt-3" onClick={() => setEdit({ ...p, config: p.config ?? {} })}>Configure</Button>
        </div>
      ))}
      <button onClick={() => setEdit({ code: '', name: '', trackingUrl: '', isActive: true, config: {} })} className="surface grid place-items-center border-dashed p-6 text-[13px] text-muted-foreground hover:text-foreground"><span className="flex items-center gap-2"><Plus className="h-4 w-4" /> Add another courier (manual workflow)</span></button>
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent title={edit.id ? edit.name : 'New courier'}>
            <div className="grid gap-4">
              {!edit.id && <Field label="Code" hint="e.g. SUNDARBAN"><Input value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value.toUpperCase() })} /></Field>}
              <Field label="Display name"><Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field label="Public tracking URL" hint="Use {code} where the tracking code goes"><Input value={edit.trackingUrl ?? ''} onChange={(e) => setEdit({ ...edit, trackingUrl: e.target.value })} /></Field>
              {edit.code === 'PATHAO' && <Field label="Pathao store ID"><Input value={edit.config.storeId ?? ''} onChange={(e) => setEdit({ ...edit, config: { ...edit.config, storeId: e.target.value } })} /></Field>}
              {edit.code === 'REDX' && <div className="grid grid-cols-3 gap-3"><Field label="Default area ID"><Input value={edit.config.defaultAreaId ?? ''} onChange={(e) => setEdit({ ...edit, config: { ...edit.config, defaultAreaId: e.target.value } })} /></Field><Field label="Default area name"><Input value={edit.config.defaultAreaName ?? ''} onChange={(e) => setEdit({ ...edit, config: { ...edit.config, defaultAreaName: e.target.value } })} /></Field><Field label="Pickup store ID"><Input value={edit.config.pickupStoreId ?? ''} onChange={(e) => setEdit({ ...edit, config: { ...edit.config, pickupStoreId: e.target.value } })} /></Field></div>}
              {edit.id && <label className="flex items-center gap-2 text-[13px]"><Switch checked={edit.isActive} onCheckedChange={(c) => setEdit({ ...edit, isActive: c })} /> Active</label>}
            </div>
            <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button loading={save.isPending} onClick={() => save.mutate(edit)}>Save</Button></DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}

function Messages() {
  const [status, setStatus] = useState('');
  const q = useQuery({ queryKey: ['messages', status], queryFn: () => api<Paged<any>>(`/admin/messages?pageSize=100${status ? `&status=${status}` : ''}`) });
  const cols: Column<any>[] = [
    { id: 'when', header: 'When', cell: (r) => <span className="text-muted-foreground">{ago(r.createdAt)}</span> },
    { id: 'ch', header: 'Channel', cell: (r) => r.channel },
    { id: 'to', header: 'To', cell: (r) => <span className="font-mono text-xs">{r.to}</span> },
    { id: 'tpl', header: 'Template', cell: (r) => <span className="text-xs">{r.template}</span> },
    { id: 'body', header: 'Message', cell: (r) => <span className="line-clamp-1 max-w-sm text-xs text-muted-foreground">{r.template.startsWith('auth.') ? '••• (verification code hidden)' : r.body}</span> },
    { id: 'status', header: 'Status', cell: (r) => <div><StatusBadge status={r.status === 'SENT' ? 'SUCCEEDED' : r.status === 'SKIPPED' ? 'NOT_APPLICABLE' : r.status} />{r.error && <div className="text-[11px] text-muted-foreground">{r.error}</div>}</div> },
  ];
  return <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} dense toolbar={<Select value={status} onChange={(e) => setStatus(e.target.value)} className="w-40"><option value="">All</option>{['QUEUED', 'SENT', 'FAILED', 'SKIPPED'].map((s) => <option key={s}>{s}</option>)}</Select>} empty={{ title: 'No messages yet' }} />;
}

