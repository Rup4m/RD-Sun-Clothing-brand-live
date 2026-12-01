'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList } from 'lucide-react';
import { EmptyState, ErrorState, PageHeader, StatusBadge } from '@/components/admin/kit';
import { Skeleton, Tabs, TabsList, TabsTrigger } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { ago } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Picking() {
  const [tab, setTab] = useState('open');
  const q = useQuery({ queryKey: ['picklists', tab], queryFn: () => api<any[]>(`/admin/fulfilment/pick-lists?${tab === 'mine' ? 'mine=true' : tab === 'done' ? 'status=COMPLETED' : ''}`), refetchInterval: 20_000 });
  return (
    <div className="mx-auto max-w-4xl animate-fade-in">
      <PageHeader title="Picking" description="Pick lists sorted by bin location. Open one, scan each item, confirm." actions={<Tabs value={tab} onValueChange={setTab}><TabsList><TabsTrigger value="open">Open</TabsTrigger><TabsTrigger value="mine">Mine</TabsTrigger><TabsTrigger value="done">Completed</TabsTrigger></TabsList></Tabs>} />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {q.isLoading && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
        {q.data?.map((p) => {
          const total = p.items.reduce((a: number, i: any) => a + i.quantity, 0);
          const picked = p.items.reduce((a: number, i: any) => a + i.pickedQty, 0);
          return (
            <Link key={p.id} href={`/admin/warehouse/picking/${p.id}`} className="surface block p-4 transition-colors hover:border-foreground/20">
              <div className="flex items-center justify-between"><span className="text-[15px] font-semibold tabular">{p.order.orderNumber}</span><StatusBadge status={p.status} /></div>
              <div className="mt-1 text-[13px] text-muted-foreground">{p.order.shippingName} · {p.warehouse.code} · {p.pickNo}</div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-brand" style={{ width: `${(picked / Math.max(1, total)) * 100}%` }} /></div>
              <div className="mt-1.5 flex justify-between text-xs text-muted-foreground"><span>{picked} / {total} units</span><span>{ago(p.createdAt)}</span></div>
            </Link>
          );
        })}
      </div>
      {q.data?.length === 0 && <EmptyState icon={ClipboardList} title="No pick lists" description="Confirmed orders sent to picking will appear here." />}
    </div>
  );
}
