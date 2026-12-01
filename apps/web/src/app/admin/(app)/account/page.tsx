'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Monitor } from 'lucide-react';
import { PageHeader, Section } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Badge, Field, Input, KV } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { ago, titleCase } from '@/lib/utils';

export default function Account() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const sessions = useQuery({ queryKey: ['sessions'], queryFn: () => api<Array<{ id: string; userAgent: string | null; ip: string | null; createdAt: string }>>('/auth/sessions') });
  const [name, setName] = useState('');
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const saveName = useMutation({ mutationFn: () => api('/admin/profile', { method: 'PATCH', body: { name } }), onSuccess: () => { toast.success('Profile updated'); qc.invalidateQueries({ queryKey: ['me'] }); } });
  const change = useMutation({ mutationFn: () => api('/auth/password/change', { body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } }), onSuccess: () => { toast.success('Password changed'); setPw({ currentPassword: '', newPassword: '', confirm: '' }); } });
  const revoke = useMutation({ mutationFn: (id: string) => api(`/auth/sessions/${id}`, { method: 'DELETE' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['sessions'] }) });
  if (!me) return null;
  return (
    <div className="mx-auto max-w-3xl animate-fade-in space-y-5">
      <PageHeader title="My account" description="Your profile, password and active sessions." />
      <Section title="Profile">
        <KV items={[['Email', me.email], ['Employee #', me.staff?.employeeCode], ['Roles', <div key="r" className="flex flex-wrap gap-1">{me.roles.map((r) => <Badge key={r}>{titleCase(r)}</Badge>)}</div>], ['Permissions', me.permissions.includes('*') ? 'All' : `${me.permissions.length} granted`]]} />
        <div className="mt-4 flex gap-2"><Input defaultValue={me.name} onChange={(e) => setName(e.target.value)} className="max-w-xs" aria-label="Name" /><Button variant="outline" disabled={!name || name === me.name} loading={saveName.isPending} onClick={() => saveName.mutate()}>Save name</Button></div>
      </Section>
      <Section title="Change password">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Current"><Input type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} /></Field>
          <Field label="New"><Input type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} /></Field>
          <Field label="Confirm" error={pw.confirm && pw.confirm !== pw.newPassword ? 'Does not match' : undefined}><Input type="password" autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} /></Field>
        </div>
        <Button className="mt-4" disabled={pw.newPassword.length < 8 || pw.newPassword !== pw.confirm || !pw.currentPassword} loading={change.isPending} onClick={() => change.mutate()}>Update password</Button>
      </Section>
      <Section title="Active sessions" description="Signed-in devices. Revoke any you don’t recognise.">
        <ul className="divide-y">
          {sessions.data?.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2.5 text-[13px]">
              <Monitor className="h-4 w-4 text-muted-foreground" />
              <div className="min-w-0 flex-1"><div className="truncate">{s.userAgent ?? 'Unknown device'}</div><div className="text-xs text-muted-foreground">{s.ip} · signed in {ago(s.createdAt)}</div></div>
              <Button size="xs" variant="ghost" onClick={() => revoke.mutate(s.id)}>Revoke</Button>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
