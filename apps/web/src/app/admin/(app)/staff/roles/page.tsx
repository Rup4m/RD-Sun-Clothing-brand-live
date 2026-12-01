'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Lock, Plus, Trash2 } from 'lucide-react';
import { ErrorState, PageHeader, Section } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Checkbox, Field, Input, Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { cn } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Roles() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const editable = can(me, 'roles.manage');
  const q = useQuery({ queryKey: ['roles'], queryFn: () => api<{ roles: any[]; catalogue: Array<{ key: string; module: string; description: string }> }>('/admin/roles') });
  const [sel, setSel] = useState<string | null>(null);
  const [perms, setPerms] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [del, setDel] = useState(false);
  const role = q.data?.roles.find((r) => r.id === sel) ?? q.data?.roles[0];
  useEffect(() => { if (role) setPerms(new Set(role.permissions)); }, [role?.id, q.dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const modules = useMemo(() => [...new Set(q.data?.catalogue.map((c) => c.module) ?? [])], [q.data]);
  const dirty = role && (perms.size !== role.permissions.length || role.permissions.some((p: string) => !perms.has(p)));
  const refresh = () => qc.invalidateQueries({ queryKey: ['roles'] });
  const save = useMutation({ mutationFn: () => api(`/admin/roles/${role.id}`, { method: 'PUT', body: { name: role.name, description: role.description, permissions: [...perms] } }), onSuccess: () => { toast.success('Permissions saved — takes effect within 30 seconds'); refresh(); } });
  const create = useMutation({ mutationFn: () => api<{ id: string }>('/admin/roles', { body: { name: newName, permissions: [] } }), onSuccess: (r) => { setCreating(false); setNewName(''); refresh(); setSel(r.id); } });
  const remove = useMutation({ mutationFn: () => api(`/admin/roles/${role.id}`, { method: 'DELETE' }), onSuccess: () => { setDel(false); setSel(null); refresh(); } });
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const locked = role?.key === 'super_admin' || !editable;
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/staff', label: 'Staff' }} title="Roles & permissions" description="Each role is a set of permissions. Staff can hold several roles; their access is the union." actions={editable && <Button size="sm" onClick={() => setCreating(true)}><Plus /> New role</Button>} />
      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <div className="surface h-fit p-2">
          {!q.data && Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="m-1 h-10" />)}
          {q.data?.roles.map((r) => (
            <button key={r.id} onClick={() => setSel(r.id)} className={cn('flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-[13px]', role?.id === r.id ? 'bg-accent font-medium' : 'hover:bg-accent/50')}>
              <span>{r.name}</span><span className="text-xs text-muted-foreground">{r._count.users}</span>
            </button>
          ))}
        </div>
        {role && (
          <Section title={<span className="flex items-center gap-2">{role.name}{role.isSystem && <Badge>built-in</Badge>}{locked && <Lock className="h-3.5 w-3.5 text-muted-foreground" />}</span>} description={role.key === 'super_admin' ? 'Super Admin always has every permission.' : role.description}
            action={!locked && <div className="flex gap-2">{!role.isSystem && <Button size="sm" variant="ghost" onClick={() => setDel(true)}><Trash2 /></Button>}<Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate()}>Save</Button></div>}>
            <div className="grid gap-6 md:grid-cols-2">
              {modules.map((m) => {
                const items = q.data!.catalogue.filter((c) => c.module === m);
                const all = items.every((i) => perms.has(i.key) || role.key === 'super_admin');
                return (
                  <div key={m}>
                    <label className="mb-2 flex items-center gap-2 text-[13px] font-semibold"><Checkbox disabled={locked} checked={all} onCheckedChange={(c) => { const n = new Set(perms); items.forEach((i) => (c ? n.add(i.key) : n.delete(i.key))); setPerms(n); }} />{m}</label>
                    <div className="space-y-1.5 pl-6">
                      {items.map((i) => (
                        <label key={i.key} className="flex items-start gap-2 text-[13px]">
                          <Checkbox className="mt-0.5" disabled={locked} checked={role.key === 'super_admin' || perms.has(i.key)} onCheckedChange={(c) => { const n = new Set(perms); c ? n.add(i.key) : n.delete(i.key); setPerms(n); }} />
                          <span><span>{i.description}</span><span className="block font-mono text-[10.5px] text-muted-foreground">{i.key}</span></span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </Section>
        )}
      </div>
      <Dialog open={creating} onOpenChange={setCreating}><DialogContent title="New role" size="sm"><Field label="Name"><Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Social media sales" /></Field><DialogFooter><Button variant="outline" onClick={() => setCreating(false)}>Cancel</Button><Button loading={create.isPending} disabled={newName.length < 2} onClick={() => create.mutate()}>Create</Button></DialogFooter></DialogContent></Dialog>
      <ConfirmDialog open={del} onOpenChange={setDel} title={`Delete ${role?.name}?`} description="Only roles with no staff assigned can be deleted." destructive confirmLabel="Delete" loading={remove.isPending} onConfirm={() => remove.mutate()} />
    </div>
  );
}
