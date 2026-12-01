'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { DataTable, Paged, type Column } from '@/components/admin/data-table';
import { FinanceTabs } from '@/components/admin/finance-tabs';
import { EmptyState, Money, PageHeader, Section, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Checkbox, Field, Input, Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { date, money } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Cod() {
  const qc = useQueryClient();
  const summary = useQuery({ queryKey: ['cod-summary'], queryFn: () => api<any[]>('/admin/shipments/cod/summary') });
  const settlements = useQuery({ queryKey: ['settlements'], queryFn: () => api<Paged<any>>('/admin/shipments/cod/settlements?pageSize=50') });
  const [provider, setProvider] = useState<{ id: string; name: string } | null>(null);
  const cols: Column<any>[] = [
    { id: 'no', header: 'Settlement', cell: (r) => <span className="font-medium tabular">{r.settlementNo}</span> },
    { id: 'courier', header: 'Courier', cell: (r) => r.provider.name },
    { id: 'parcels', header: 'Parcels', align: 'right', cell: (r) => r._count.shipments },
    { id: 'cod', header: 'COD', align: 'right', cell: (r) => <Money value={r.totalCod} /> },
    { id: 'fees', header: 'Fees', align: 'right', cell: (r) => <Money value={r.totalFees} muted /> },
    { id: 'expected', header: 'Expected', align: 'right', cell: (r) => <Money value={r.expectedAmount} /> },
    { id: 'received', header: 'Received', align: 'right', cell: (r) => <Money value={r.receivedAmount} className="font-medium" /> },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'ref', header: 'Reference', cell: (r) => <span className="font-mono text-xs">{r.reference}</span> },
    { id: 'date', header: 'Date', cell: (r) => <span className="text-muted-foreground">{date(r.createdAt)}</span> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Finance" description="Cash-on-delivery money held by couriers. Delivered parcels move to “collected”; record the courier’s payout to settle them." />
      <FinanceTabs />
      <div className="mb-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {summary.isLoading && [0, 1].map((i) => <Skeleton key={i} className="h-36 rounded-xl" />)}
        {summary.data?.length === 0 && <div className="surface md:col-span-2"><EmptyState title="No outstanding COD" description="All delivered COD has been settled." /></div>}
        {summary.data?.map((s) => (
          <div key={s.providerId} className="surface p-4">
            <div className="font-semibold">{s.provider}</div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-[13px]">
              <div><div className="text-xs text-muted-foreground">In transit</div><div className="text-lg font-semibold tabular">{money(s.inTransitCod)}</div><div className="text-xs text-muted-foreground">{s.inTransitCount} parcels</div></div>
              <div><div className="text-xs text-muted-foreground">Collected, unsettled</div><div className="text-lg font-semibold tabular">{money(s.awaitingSettlementCod)}</div><div className="text-xs text-muted-foreground">{s.awaitingSettlementCount} parcels · fees {money(s.awaitingSettlementFees)}</div></div>
            </div>
            <Button size="sm" className="mt-4 w-full" variant="outline" disabled={!s.awaitingSettlementCount} onClick={() => setProvider({ id: s.providerId, name: s.provider })}>Record settlement</Button>
          </div>
        ))}
      </div>
      <Section title="Settlement history" bodyClassName="p-0"><DataTable columns={cols} rows={settlements.data?.items} rowId={(r) => r.id} loading={settlements.isLoading} error={settlements.error} empty={{ title: 'No settlements yet' }} /></Section>
      {provider && <SettleDialog provider={provider} onClose={() => { setProvider(null); qc.invalidateQueries({ queryKey: ['cod-summary'] }); qc.invalidateQueries({ queryKey: ['settlements'] }); }} />}
    </div>
  );
}

function SettleDialog({ provider, onClose }: { provider: { id: string; name: string }; onClose: () => void }) {
  const q = useQuery({ queryKey: ['cod-collected', provider.id], queryFn: () => api<any[]>(`/admin/shipments/cod/collected/${provider.id}`) });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [fees, setFees] = useState<Record<string, { deliveryFee: number; codFee: number }>>({});
  const [received, setReceived] = useState('');
  const [reference, setReference] = useState('');
  const rows = q.data ?? [];
  const feeOf = (s: any) => fees[s.id] ?? { deliveryFee: Number(s.deliveryFee), codFee: Number(s.codFee) };
  const totals = useMemo(() => {
    const chosen = rows.filter((s) => sel.has(s.id));
    const cod = chosen.reduce((a, s) => a + Number(s.codCollectedAmount), 0);
    const f = chosen.reduce((a, s) => a + feeOf(s).deliveryFee + feeOf(s).codFee, 0);
    return { cod, fees: f, expected: cod - f, n: chosen.length };
  }, [rows, sel, fees]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useMutation({
    mutationFn: () => api<{ status: string; settlementNo: string }>('/admin/shipments/cod/settlements', { body: { providerId: provider.id, shipmentIds: [...sel], receivedAmount: Number(received), reference: reference || undefined, fees: Object.entries(fees).filter(([id]) => sel.has(id)).map(([shipmentId, f]) => ({ shipmentId, ...f })) } }),
    onSuccess: (r) => { if (r.status === 'DISCREPANCY') toast.warning(`${r.settlementNo} recorded with a discrepancy — flagged for review`); else toast.success(`${r.settlementNo} settled`); onClose(); },
  });
  const diff = Number(received || 0) - totals.expected;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Settle ${provider.name} COD`} size="xl" description="Tick the parcels included in the courier’s payout statement, correct fees if needed, and enter the amount actually received.">
        <div className="max-h-[45vh] overflow-y-auto rounded-lg border">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-card"><tr className="border-b text-left text-xs text-muted-foreground"><th className="w-10 px-3 py-2"><Checkbox checked={rows.length > 0 && sel.size === rows.length} onCheckedChange={(c) => setSel(c ? new Set(rows.map((r) => r.id)) : new Set())} aria-label="Select all" /></th><th>Order</th><th>CN</th><th>Delivered</th><th className="text-right">COD</th><th className="text-right">Delivery fee</th><th className="pr-3 text-right">COD fee</th></tr></thead>
            <tbody>{rows.map((s) => (
              <tr key={s.id} className="border-b last:border-0">
                <td className="px-3 py-1.5"><Checkbox checked={sel.has(s.id)} onCheckedChange={() => { const n = new Set(sel); n.has(s.id) ? n.delete(s.id) : n.add(s.id); setSel(n); }} aria-label="Select" /></td>
                <td className="tabular">{s.order.orderNumber}</td><td className="font-mono text-xs">{s.consignmentId}</td><td className="text-muted-foreground">{date(s.deliveredAt)}</td>
                <td className="text-right tabular">{money(s.codCollectedAmount)}</td>
                <td className="text-right"><Input type="number" className="ml-auto h-7 w-20" value={feeOf(s).deliveryFee} onChange={(e) => setFees({ ...fees, [s.id]: { ...feeOf(s), deliveryFee: Number(e.target.value) } })} /></td>
                <td className="pr-3 text-right"><Input type="number" className="ml-auto h-7 w-20" value={feeOf(s).codFee} onChange={(e) => setFees({ ...fees, [s.id]: { ...feeOf(s), codFee: Number(e.target.value) } })} /></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-4">
          <div className="text-[13px]"><div className="text-muted-foreground">{totals.n} parcels · COD</div><div className="font-semibold tabular">{money(totals.cod)}</div></div>
          <div className="text-[13px]"><div className="text-muted-foreground">Fees</div><div className="font-semibold tabular">−{money(totals.fees)}</div></div>
          <div className="text-[13px]"><div className="text-muted-foreground">Expected payout</div><div className="font-semibold tabular">{money(totals.expected)}</div></div>
          <div />
          <Field label="Amount received (৳)"><Input type="number" value={received} onChange={(e) => setReceived(e.target.value)} /></Field>
          <Field label="Bank / payout reference"><Input value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          {received !== '' && <div className="text-[13px] sm:col-span-2 sm:self-end">{Math.abs(diff) < 0.01 ? <span className="text-success">Matches expected payout.</span> : <span className="text-danger">Difference {money(diff, { sign: true })} — will be flagged as a discrepancy.</span>}</div>}
        </div>
        <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button loading={m.isPending} disabled={!totals.n || received === ''} onClick={() => m.mutate()}>Record settlement</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
