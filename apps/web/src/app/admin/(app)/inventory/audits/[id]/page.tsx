'use client';

import { use, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ScanLine } from 'lucide-react';
import { DetailSkeleton, ErrorState, PageHeader, Section, StatCard, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/overlay';
import { Input } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { cn, date, money } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function AuditDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const qc = useQueryClient();
  const { data: me } = useMe();
  const q = useQuery({ queryKey: ['audit', id], queryFn: () => api<any>(`/admin/inventory/audits/${id}`) });
  const [code, setCode] = useState('');
  const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirm, setConfirm] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const count = useMutation({
    mutationFn: (b: { code?: string; variantId?: string; quantity: number; mode: 'add' | 'set' }) => api<any>(`/admin/inventory/audits/${id}/count`, { body: b }),
    onSuccess: (r) => { setLast({ ok: true, text: `${r.variant.product.name} · ${r.variant.color}/${r.variant.size} → counted ${r.countedQty}` }); qc.invalidateQueries({ queryKey: ['audit', id] }); },
    onError: (e) => setLast({ ok: false, text: errorMessage(e) }),
    onSettled: () => { setCode(''); input.current?.focus(); },
  });
  const apply = useMutation({ mutationFn: () => api<{ adjusted: number }>(`/admin/inventory/audits/${id}/apply`, { method: 'POST' }), onSuccess: (r) => { toast.success(`Applied — ${r.adjusted} adjustments written to the ledger`); setConfirm(false); qc.invalidateQueries({ queryKey: ['audit', id] }); } });
  const cancel = useMutation({ mutationFn: () => api(`/admin/inventory/audits/${id}/cancel`, { method: 'POST' }), onSuccess: () => qc.invalidateQueries({ queryKey: ['audit', id] }) });

  if (q.isLoading) return <DetailSkeleton />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data;
  const live = a.status === 'IN_PROGRESS' && can(me, 'inventory.audit');
  const fin = can(me, 'finance.read') || can(me, 'pricing.write');

  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/inventory/audits', label: 'Stock counts' }} title={<span className="flex items-center gap-2">{a.auditNo} <StatusBadge status={a.status} /></span>} description={`${a.warehouse.name} · started ${date(a.startedAt, true)}${a.note ? ` · ${a.note}` : ''}`}
        actions={live && <><Button variant="outline" size="sm" loading={cancel.isPending} onClick={() => cancel.mutate()}>Cancel count</Button><Button size="sm" onClick={() => setConfirm(true)} disabled={!a.items.length}>Review & apply</Button></>} />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Variants counted" value={a.totals.counted} />
        <StatCard label="With discrepancy" value={a.totals.discrepancies} tone={a.totals.discrepancies ? 'warning' : undefined} />
        {fin && <StatCard label="Variance value (cost)" value={money(a.totals.varianceValue)} tone={a.totals.varianceValue < 0 ? 'danger' : undefined} />}
      </div>
      {live && (
        <Section title="Scan" description="Each scan adds 1 unit. USB scanners type the code and press Enter. Variants never scanned are not adjusted.">
          <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) count.mutate({ code: code.trim(), quantity: 1, mode: 'add' }); }} className="flex gap-2">
            <div className="relative flex-1"><ScanLine className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" /><Input ref={input} autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="Scan barcode / SKU" className="h-12 pl-10 text-base" /></div>
            <Button type="submit" className="h-12" loading={count.isPending}>Count</Button>
          </form>
          {last && <p className={cn('mt-3 rounded-md px-3 py-2 text-[13px]', last.ok ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')} role="status">{last.text}</p>}
        </Section>
      )}
      <Section title="Counted items" className="mt-5" bodyClassName="p-0">
        <table className="w-full text-[13px]">
          <thead><tr className="border-b bg-subtle/60 text-left text-xs text-muted-foreground"><th className="px-5 py-2">Variant</th><th className="text-right">System (now)</th><th className="text-right">Counted</th><th className="text-right">Variance</th>{fin && <th className="pr-5 text-right">Value</th>}</tr></thead>
          <tbody>
            {a.items.length === 0 && <tr><td colSpan={5} className="py-10 text-center text-muted-foreground">Nothing counted yet.</td></tr>}
            {a.items.map((i: any) => (
              <tr key={i.id} className={cn('border-b last:border-0', i.variance !== 0 && 'bg-warning-soft/30')}>
                <td className="px-5 py-2"><div>{i.variant.product.name} · {i.variant.color}/{i.variant.size}</div><div className="font-mono text-xs text-muted-foreground">{i.variant.sku}</div></td>
                <td className="text-right tabular">{i.liveQty}</td>
                <td className="text-right">{live ? <Input type="number" min={0} defaultValue={i.countedQty} className="ml-auto h-8 w-20" onBlur={(e) => Number(e.target.value) !== i.countedQty && count.mutate({ variantId: i.variantId, quantity: Number(e.target.value), mode: 'set' })} /> : <span className="tabular">{i.countedQty}</span>}</td>
                <td className={cn('text-right font-medium tabular', i.variance > 0 && 'text-success', i.variance < 0 && 'text-danger')}>{i.variance > 0 ? '+' : ''}{i.variance}</td>
                {fin && <td className="pr-5 text-right tabular">{money(i.varianceValue)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Apply this stock count?" description={`${a.totals.discrepancies} variant(s) will be adjusted to the counted quantity via AUDIT_ADJUSTMENT ledger entries. This cannot be undone (only corrected by a new count or adjustment).`} confirmLabel="Apply count" loading={apply.isPending} onConfirm={() => apply.mutate()} />
    </div>
  );
}
