'use client';

import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronRight, Grid3x3, Plus, Trash2 } from 'lucide-react';
import { DetailSkeleton, EmptyState, ErrorState, PageHeader, Section } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Badge, Field, Input } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { cn } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function WarehouseDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const { data: me } = useMe();
  const manage = can(me, 'warehouses.manage');
  const q = useQuery({ queryKey: ['warehouse', id], queryFn: () => api<any>(`/admin/warehouses/${id}`) });
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [grid, setGrid] = useState(false);
  const [add, setAdd] = useState<{ level: 'zone' | 'rack' | 'shelf' | 'bin'; parentId: string; label: string } | null>(null);
  const [bin, setBin] = useState<string | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ['warehouse', id] });
  const del = useMutation({ mutationFn: (x: { level: string; id: string }) => api(`/admin/warehouses/locations/${x.level}/${x.id}`, { method: 'DELETE' }), onSuccess: () => { toast.success('Removed'); refresh(); } });
  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const w = q.data;
  const toggle = (k: string) => setOpen({ ...open, [k]: !open[k] });
  const node = (k: string, label: React.ReactNode, children: React.ReactNode, actions: React.ReactNode, depth: number) => (
    <div key={k}>
      <div className="group flex items-center gap-2 rounded-md py-1.5 pr-2 hover:bg-accent/50" style={{ paddingLeft: depth * 18 + 6 }}>
        <button onClick={() => toggle(k)} className="text-muted-foreground" aria-label="Expand"><ChevronRight className={cn('h-4 w-4 transition-transform', open[k] && 'rotate-90')} /></button>
        <span className="text-[13px]">{label}</span>
        <span className="ml-auto flex gap-1 opacity-0 group-hover:opacity-100">{actions}</span>
      </div>
      {open[k] && children}
    </div>
  );
  const addBtn = (level: 'zone' | 'rack' | 'shelf' | 'bin', parentId: string, label: string) => manage && <Button size="xs" variant="ghost" onClick={() => setAdd({ level, parentId, label })}><Plus /> {level}</Button>;
  const delBtn = (level: string, lid: string) => manage && <Button size="icon-sm" variant="ghost" onClick={() => del.mutate({ level, id: lid })} aria-label="Delete"><Trash2 /></Button>;
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/warehouses', label: 'Warehouses' }} title={`${w.code} — ${w.name}`} description={w.address} actions={manage && <><Button size="sm" variant="outline" onClick={() => setAdd({ level: 'zone', parentId: w.id, label: w.code })}><Plus /> Zone</Button><Button size="sm" onClick={() => setGrid(true)}><Grid3x3 /> Generate bin grid</Button></>} />
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Locations" className="lg:col-span-2" description="Click a bin to see what is stored there.">
          {w.zones.length === 0 ? <EmptyState title="No locations yet" description="Generate a grid of racks, shelves and bins in one step." action={manage && <Button size="sm" onClick={() => setGrid(true)}>Generate bin grid</Button>} /> : (
            <div>
              {w.zones.map((z: any) => node(z.id, <><b>Zone {z.code}</b> <span className="text-muted-foreground">{z.name}</span></>, z.racks.map((r: any) =>
                node(r.id, `Rack ${r.code}`, r.shelves.map((s: any) =>
                  node(s.id, `Shelf ${s.code}`, (
                    <div className="flex flex-wrap gap-1.5 py-1.5" style={{ paddingLeft: 3 * 18 + 30 }}>
                      {s.bins.map((b: any) => <button key={b.id} onClick={() => setBin(b.label)} className={cn('rounded-md border px-2 py-1 font-mono text-[11px] hover:bg-accent', b._count.locations > 0 && 'border-brand/50 bg-brand-soft/40')}>{b.code}{b._count.locations > 0 && <span className="ml-1 text-muted-foreground">·{b._count.locations}</span>}</button>)}
                      {addBtn('bin', s.id, `${s.code}`)}
                    </div>
                  ), <>{addBtn('bin', s.id, s.code)}{delBtn('shelf', s.id)}</>, 2)), <>{addBtn('shelf', r.id, r.code)}{delBtn('rack', r.id)}</>, 1)), <>{addBtn('rack', z.id, z.code)}{delBtn('zone', z.id)}</>, 0))}
            </div>
          )}
        </Section>
        <BinPanel label={bin} />
      </div>
      {grid && <GridDialog id={id} onClose={() => { setGrid(false); refresh(); }} />}
      {add && <AddDialog wid={id} spec={add} onClose={() => { setAdd(null); refresh(); }} />}
    </div>
  );
}

function BinPanel({ label }: { label: string | null }) {
  const q = useQuery({ queryKey: ['bin', label], queryFn: () => api<any>(`/admin/warehouses/bins/${encodeURIComponent(label!)}`), enabled: !!label });
  return (
    <Section title={label ? <span className="font-mono">{label}</span> : 'Bin contents'}>
      {!label ? <p className="text-sm text-muted-foreground">Select a bin.</p> : q.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : q.data?.locations.length === 0 ? <p className="text-sm text-muted-foreground">Empty. Assign variants here when recording stock in or receiving a purchase order.</p> : (
        <ul className="space-y-2 text-[13px]">
          {q.data?.locations.map((l: any) => <li key={l.id} className="flex justify-between gap-2"><div><div className="font-medium">{l.name}</div><div className="text-xs text-muted-foreground">{l.color}/{l.size} · <span className="font-mono">{l.sku}</span> {l.isPrimary && <Badge tone="brand">primary</Badge>}</div></div><span className="tabular">{l.available} avail.</span></li>)}
        </ul>
      )}
    </Section>
  );
}

function GridDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [f, setF] = useState({ zoneCode: 'A', racks: 4, shelves: 4, bins: 5 });
  const m = useMutation({ mutationFn: () => api<{ created: number }>(`/admin/warehouses/${id}/grid`, { body: f }), onSuccess: (r) => { toast.success(`${r.created} bins created`); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Generate bin grid" description={`Creates ${f.racks * f.shelves * f.bins} bins labelled like WH-${f.zoneCode}-R01-S01-B01. Existing bins are kept.`}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Field label="Zone"><Input value={f.zoneCode} onChange={(e) => setF({ ...f, zoneCode: e.target.value.toUpperCase() })} /></Field>
          <Field label="Racks"><Input type="number" min={1} max={50} value={f.racks} onChange={(e) => setF({ ...f, racks: Number(e.target.value) })} /></Field>
          <Field label="Shelves / rack"><Input type="number" min={1} max={20} value={f.shelves} onChange={(e) => setF({ ...f, shelves: Number(e.target.value) })} /></Field>
          <Field label="Bins / shelf"><Input type="number" min={1} max={30} value={f.bins} onChange={(e) => setF({ ...f, bins: Number(e.target.value) })} /></Field>
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} onClick={() => m.mutate()}>Generate</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AddDialog({ wid, spec, onClose }: { wid: string; spec: { level: string; parentId: string; label: string }; onClose: () => void }) {
  const [code, setCode] = useState('');
  const m = useMutation({ mutationFn: () => api(`/admin/warehouses/${wid}/locations`, { body: { level: spec.level, parentId: spec.parentId, code } }), onSuccess: () => { toast.success('Added'); onClose(); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Add ${spec.level} to ${spec.label}`} size="sm">
        <Field label="Code" hint="Letters/numbers, max 8"><Input autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} /></Field>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!code} onClick={() => m.mutate()}>Add</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
