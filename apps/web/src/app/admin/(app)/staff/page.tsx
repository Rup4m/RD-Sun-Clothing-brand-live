'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { KeyRound, Plus, ShieldCheck, UserX } from 'lucide-react';
import { DataTable, Paged, SearchInput, useTableState, type Column } from '@/components/admin/data-table';
import { PageHeader, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Checkbox, Field, Input, Select } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { useWarehouses } from '@/lib/hooks';
import { ago, qs } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Staff() {
  const qc = useQueryClient();
  const t = useTableState();
  const q = useQuery({ queryKey: ['staff', t.page, t.get('q')], queryFn: () => api<Paged<any>>(`/admin/staff${qs({ page: t.page, q: t.get('q') })}`), placeholderData: (p) => p });
  const [edit, setEdit] = useState<any | null>(null);
  const [pw, setPw] = useState<any | null>(null);
  const status = useMutation({ mutationFn: (b: { id: string; status: string }) => api(`/admin/staff/${b.id}/status`, { body: { status: b.status } }), onSuccess: () => { toast.success('Updated'); qc.invalidateQueries({ queryKey: ['staff'] }); } });
  const cols: Column<any>[] = [
    { id: 'name', header: 'Name', cell: (r) => <div><div className="font-medium">{r.name}</div><div className="text-xs text-muted-foreground">{r.email}</div></div> },
    { id: 'code', header: 'Employee #', cell: (r) => <span className="font-mono text-xs">{r.staff?.employeeCode ?? '—'}</span> },
    { id: 'roles', header: 'Roles', cell: (r) => <div className="flex flex-wrap gap-1">{r.roles.map((x: any) => <Badge key={x.id} tone={x.key === 'super_admin' ? 'brand' : 'neutral'}>{x.name}</Badge>)}</div> },
    { id: 'wh', header: 'Warehouse', cell: (r) => r.staff?.warehouse?.code ?? '—' },
    { id: 'last', header: 'Last login', cell: (r) => <span className="text-muted-foreground">{r.lastLoginAt ? ago(r.lastLoginAt) : 'Never'}</span> },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Staff" description="Staff accounts and their roles. Every staff action is recorded in the audit log." actions={<><Button variant="outline" size="sm" asChild><Link href="/admin/staff/roles"><ShieldCheck /> Roles & permissions</Link></Button><Button size="sm" onClick={() => setEdit({ name: '', email: '', phone: '', designation: '', warehouseId: '', roleIds: [] })}><Plus /> Add staff</Button></>} />
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => setEdit({ ...r, phone: r.phone ?? '', designation: r.staff?.designation ?? '', warehouseId: r.staff?.warehouseId ?? '', roleIds: r.roles.map((x: any) => x.id) })}
        toolbar={<SearchInput value={t.get('q')} onChange={(v) => t.set({ q: v })} />}
        rowActions={(r) => [{ label: 'Reset password', icon: <KeyRound />, onClick: () => setPw(r) }, { label: r.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend', icon: <UserX />, destructive: r.status !== 'SUSPENDED', onClick: () => status.mutate({ id: r.id, status: r.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED' }) }]}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined} />
      {edit && <StaffDialog s={edit} onClose={() => { setEdit(null); qc.invalidateQueries({ queryKey: ['staff'] }); }} />}
      {pw && <PasswordDialog s={pw} onClose={() => setPw(null)} />}
    </div>
  );
}

function StaffDialog({ s, onClose }: { s: any; onClose: () => void }) {
  const roles = useQuery({ queryKey: ['roles'], queryFn: () => api<{ roles: any[] }>('/admin/roles') });
  const whs = useWarehouses();
  const [f, setF] = useState({ ...s, password: '' });
  const [created, setCreated] = useState<string | null>(null);
  const m = useMutation({
    mutationFn: () => (s.id ? api(`/admin/staff/${s.id}`, { method: 'PUT', body: { name: f.name, email: f.email, phone: f.phone || null, designation: f.designation || null, warehouseId: f.warehouseId || null, roleIds: f.roleIds } }) : api<{ temporaryPassword?: string }>('/admin/staff', { body: { name: f.name, email: f.email, phone: f.phone || null, designation: f.designation || null, warehouseId: f.warehouseId || null, roleIds: f.roleIds, password: f.password || undefined } })),
    onSuccess: (r: any) => { if (r?.temporaryPassword) setCreated(r.temporaryPassword); else { toast.success('Saved'); onClose(); } },
  });
  if (created) {
    return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent title="Staff account created" size="sm"><p className="text-[13px]">Share this temporary password securely. It is shown only once and was also emailed if SMTP is configured.</p><code className="mt-3 block rounded-md bg-muted px-3 py-2 font-mono text-sm">{created}</code><DialogFooter><Button onClick={onClose}>Done</Button></DialogFooter></DialogContent></Dialog>;
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={s.id ? `Edit ${s.name}` : 'Add staff member'} size="lg">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Work email" required><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Phone"><Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
          <Field label="Designation"><Input value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} /></Field>
          <Field label="Home warehouse"><Select value={f.warehouseId} onChange={(e) => setF({ ...f, warehouseId: e.target.value })}><option value="">—</option>{whs.data?.map((w) => <option key={w.id} value={w.id}>{w.code}</option>)}</Select></Field>
          {!s.id && <Field label="Initial password" hint="Leave blank to generate one (min 10 chars)"><Input type="text" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>}
        </div>
        <div className="mt-5">
          <div className="mb-2 text-[13px] font-medium">Roles</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {roles.data?.roles.map((r) => (
              <label key={r.id} className="flex items-start gap-2 rounded-lg border p-2.5 text-[13px] hover:bg-accent/40">
                <Checkbox className="mt-0.5" checked={f.roleIds.includes(r.id)} onCheckedChange={(c) => setF({ ...f, roleIds: c ? [...f.roleIds, r.id] : f.roleIds.filter((x: string) => x !== r.id) })} />
                <span><span className="font-medium">{r.name}</span><span className="block text-xs text-muted-foreground">{r.description}</span></span>
              </label>
            ))}
          </div>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!f.name || !f.email || !f.roleIds.length} onClick={() => m.mutate()}>Save</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PasswordDialog({ s, onClose }: { s: any; onClose: () => void }) {
  const [pw, setPw] = useState('');
  const m = useMutation({ mutationFn: () => api(`/admin/staff/${s.id}/reset-password`, { body: { password: pw } }), onSuccess: () => { toast.success('Password reset — all their sessions were signed out'); onClose(); } });
  return <Dialog open onOpenChange={(o) => !o && onClose()}><DialogContent title={`Reset password for ${s.name}`} size="sm"><Field label="New password" hint="At least 10 characters"><Input type="text" value={pw} onChange={(e) => setPw(e.target.value)} /></Field><DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={pw.length < 10} onClick={() => m.mutate()}>Reset</Button></DialogFooter></DialogContent></Dialog>;
}
