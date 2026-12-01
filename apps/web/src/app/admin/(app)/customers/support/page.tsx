'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { DataTable, FilterSelect, Paged, useTableState, type Column } from '@/components/admin/data-table';
import { PageHeader, StatusBadge } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/overlay';
import { Field, KV, Textarea } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { ago, date, qs, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Support() {
  const qc = useQueryClient();
  const t = useTableState({ status: 'OPEN' });
  const q = useQuery({ queryKey: ['tickets', t.page, t.get('status')], queryFn: () => api<Paged<any>>(`/admin/customers/support${qs({ page: t.page, status: t.get('status') })}`), placeholderData: (p) => p });
  const [open, setOpen] = useState<any | null>(null);
  const [resolution, setResolution] = useState('');
  const save = useMutation({ mutationFn: (status: string) => api(`/admin/customers/support/${open.id}`, { method: 'PATCH', body: { status, resolution: resolution || undefined } }), onSuccess: () => { toast.success('Ticket updated'); setOpen(null); setResolution(''); qc.invalidateQueries({ queryKey: ['tickets'] }); } });
  const cols: Column<any>[] = [
    { id: 'subject', header: 'Subject', cell: (r) => <div><div className="font-medium">{r.subject}</div><div className="line-clamp-1 max-w-md text-xs text-muted-foreground">{r.body}</div></div> },
    { id: 'from', header: 'From', cell: (r) => (r.customer ? <Link href={`/admin/customers/${r.customer.id}`} onClick={(e) => e.stopPropagation()} className="link">{r.customer.name}</Link> : <span>{r.name ?? '—'} <span className="text-xs text-muted-foreground">{r.phone ?? r.email}</span></span>) },
    { id: 'channel', header: 'Channel', cell: (r) => titleCase(r.channel) },
    { id: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { id: 'when', header: 'Received', cell: (r) => <span className="text-muted-foreground">{ago(r.createdAt)}</span> },
  ];
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/customers', label: 'Customers' }} title="Support inbox" description="Contact-form messages and logged customer conversations." />
      <DataTable columns={cols} rows={q.data?.items} rowId={(r) => r.id} loading={q.isLoading} error={q.error} onRowClick={(r) => { setOpen(r); setResolution(r.resolution ?? ''); }}
        toolbar={<FilterSelect value={t.get('status')} onChange={(v) => t.set({ status: v })} placeholder="All tickets" options={[{ value: 'OPEN', label: 'Open' }, { value: 'RESOLVED', label: 'Resolved' }]} />}
        pagination={q.data ? { page: q.data.page, pageCount: q.data.pageCount, total: q.data.total, pageSize: q.data.pageSize, onPage: (p) => t.set({ page: p }, false) } : undefined}
        empty={{ title: 'Inbox zero', description: 'No tickets in this view.' }} />
      <Dialog open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        {open && (
          <DialogContent title={open.subject} size="lg">
            <KV items={[['From', open.customer?.name ?? open.name], ['Phone', open.phone], ['Email', open.email], ['Channel', titleCase(open.channel)], ['Received', date(open.createdAt, true)]]} />
            <p className="mt-4 whitespace-pre-wrap rounded-lg bg-muted p-3 text-[13px]">{open.body}</p>
            <Field label="Resolution / reply summary" className="mt-4"><Textarea rows={3} value={resolution} onChange={(e) => setResolution(e.target.value)} /></Field>
            <DialogFooter>
              {open.status === 'RESOLVED' ? <Button variant="outline" loading={save.isPending} onClick={() => save.mutate('OPEN')}>Re-open</Button> : <Button loading={save.isPending} onClick={() => save.mutate('RESOLVED')}>Mark resolved</Button>}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
