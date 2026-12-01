'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { PackageCheck } from 'lucide-react';
import { EmptyState, ErrorState, Money, PageHeader } from '@/components/admin/kit';
import { ScanInput } from '@/components/admin/scan-input';
import { Badge, Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { ago } from '@/lib/utils';
import { toast } from 'sonner';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Packing() {
  const router = useRouter();
  const q = useQuery({ queryKey: ['packing'], queryFn: () => api<any[]>('/admin/fulfilment/packing'), refetchInterval: 20_000 });
  return (
    <div className="mx-auto max-w-4xl animate-fade-in">
      <PageHeader title="Packing" description="Orders that have been picked and are waiting to be packed. Scan an order number from the packing slip to open it." />
      <ScanInput placeholder="Scan order number (e.g. RDS-2026-000123)" onScan={(code) => { const hit = q.data?.find((o) => o.orderNumber === code.toUpperCase()); if (hit) router.push(`/admin/warehouse/packing/${hit.id}`); else toast.error(`${code} is not waiting for packing`); }} />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {q.isLoading && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
        {q.data?.map((o) => (
          <Link key={o.id} href={`/admin/warehouse/packing/${o.id}`} className="surface block p-4 hover:border-foreground/20">
            <div className="flex items-center justify-between"><span className="text-[15px] font-semibold tabular">{o.orderNumber}</span><Badge tone={o.paymentMethod === 'COD' ? 'warning' : 'success'}>{o.paymentMethod === 'COD' ? 'COD' : 'Prepaid'}</Badge></div>
            <div className="mt-1 text-[13px] text-muted-foreground">{o.shippingName} · {o.shippingDistrict}</div>
            <div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{o.items.reduce((a: number, i: any) => a + i.quantity, 0)} units · <Money value={o.grandTotal} /></span><span>waiting {ago(o.updatedAt)}</span></div>
          </Link>
        ))}
      </div>
      {q.data?.length === 0 && <EmptyState icon={PackageCheck} title="Nothing to pack" description="Picked orders show up here automatically." />}
    </div>
  );
}
