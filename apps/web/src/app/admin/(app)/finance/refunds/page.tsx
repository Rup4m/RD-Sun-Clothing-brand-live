'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { DataTable, FilterSelect, Paged, useTableState, type Column } from '@/components/admin/data-table';
import { FinanceTabs } from '@/components/admin/finance-tabs';
import { Money, PageHeader, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Field, Input, KV } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { date, money, qs, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Refunds() {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const t = useTableState({ status: 'PENDING' });
  const query = { page: t.page, status: t.get('status') };
  const q = useQuery({ queryKey: ['refunds', query], queryFn: () => api<Paged<any>>(`/admin/payments/refunds${qs(query)}`), placeholderData: (p) => p });
  const [proc, setProc] = useState<any | null>(null);
  const [ref, setRef] = useState('');
  const done = () => { qc.invalidateQueries({ queryKey: ['refunds'] }); setProc(null); setRef(''); };
  const process = useMutation({ mutationFn: (mode: 'gateway' | 'manual') => api(`/admin/payments/refunds/${proc.id}/process`, { body: { mode, reference: ref || undefined } }), onSuccess: () => { toast.success('Refund processed'); done(); } });
  const cancel = useMutation({ mutationFn: (id: string) => api(`/admin/payments/refunds/${id}/cancel`, { method: 'POST' }), onSuccess: () => { toast.success('Refund cancelled'); done(); } });
  const cols: Column<any>[] = [
    { id: 'no', header: 'Refund', cell: (r) => <span className="font-medium tabular">{r.refundNo}</span> },
    { id: 'order', header: 'Order', cell: (r) => <Link href={`/admin/orders/${r.order.id}`} onClick={(e) => e.stopPropagation()} className="tabular link">{r.order.orderNumber}</Link> },
    { id: 'cust', header: 'Customer', cell: (r) => <div><div>{r.order.shippingName}</div><div className="text-xs text-muted-foreground tabular">{r.order.shippingPhone}</div></div> },
    { id: 'method', header: 'Method', cell: (r) => titleCase(r.method) },
    { id: 'reason', header: 'Reason', cell: (r) => <span className="line-clamp-1 max-w-[240px] text-muted-foreground">{r.reason}</span> },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'date', header: 'Created', cell: (r) => <span className="text-muted-foreground">{date(r.createdAt)}</span> },
    { id: 'amount', header: 'Amount', align: 'right', cell: (r) => <Money value={r.amount} className="font-medium" /> },
  ];
  const gatewayCapable = proc?.payment?.gatewayTrxId && ['BKASH', 'CARD'].includes(proc?.payment?.method);
  return (
    <div className="animate-fade-in">
      <PageHeader title="Finance" description="Refunds are created by cancellations of paid orders and completed returns. Money moves only when you process them." />
      <FinanceTabs />
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={can(me, 'refunds.manage') ? (r) => ['PENDING', 'FAILED'].includes(r.status) && setProc(r) : undefined}
        toolbar={<FilterSelect value={t.get('status')} onChange={(v) => t.set({ status: v })} placeholder="All" options={['PENDING', 'PROCESSED', 'FAILED', 'CANCELLED'].map((s) => ({ value: s, label: titleCase(s) }))} />}
        rowActions={can(me, 'refunds.manage') ? (r) => [{ label: 'Process', onClick: () => setProc(r), hidden: !['PENDING', 'FAILED'].includes(r.status) }, { label: 'Cancel', destructive: true, onClick: () => cancel.mutate(r.id), hidden: !['PENDING', 'FAILED'].includes(r.status) }] : undefined}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined}
        empty={{ title: 'No refunds' }} />
      <Dialog open={!!proc} onOpenChange={(o) => !o && setProc(null)}>
        {proc && (
          <DialogContent title={`Process ${proc.refundNo}`} description={`${money(proc.amount)} to ${proc.order.shippingName}`}>
            <KV items={[['Order', proc.order.orderNumber], ['Original payment', proc.payment ? `${proc.payment.method}${proc.payment.gatewayTrxId ? ` · TRX ${proc.payment.gatewayTrxId}` : ''}` : '—'], ['Reason', proc.reason]]} />
            <div className="mt-4 space-y-3">
              {gatewayCapable && <Button className="w-full" loading={process.isPending && process.variables === 'gateway'} onClick={() => process.mutate('gateway')}>Refund via {proc.payment.method === 'BKASH' ? 'bKash' : 'SSLCommerz'} API</Button>}
              <div className="rounded-lg border p-3">
                <div className="mb-2 text-[13px] font-medium">Refunded outside the system</div>
                <Field label="Transfer reference (bKash/Nagad TRX, bank ref, cash receipt)"><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
                <Button variant="outline" className="mt-3 w-full" disabled={ref.length < 3} loading={process.isPending && process.variables === 'manual'} onClick={() => process.mutate('manual')}>Mark refunded</Button>
              </div>
            </div>
            <DialogFooter><Button variant="ghost" onClick={() => setProc(null)}>Close</Button></DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
