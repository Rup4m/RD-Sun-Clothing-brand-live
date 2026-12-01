'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AccountShell } from '@/components/store/account-nav';
import { CUSTOMER_LABEL } from '@/components/store/order-status';
import { Skeleton } from '@/components/ui/primitives';
import { api, ApiError } from '@/lib/api';
import { date, money } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Orders() {
  const q = useQuery({ queryKey: ['my-orders'], queryFn: () => api<{ items: any[] }>('/account/orders'), retry: false });
  return (
    <AccountShell title="Orders">
      {q.isPending && <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>}
      {q.error && <p className="rounded-xl bg-muted p-4 text-sm">{q.error instanceof ApiError && q.error.code === 'PHONE_UNVERIFIED' ? <>Verify your phone number on your <Link href="/account" className="underline">profile</Link> to see your orders.</> : 'Could not load orders.'}</p>}
      {q.data?.items.length === 0 && <p className="text-sm text-muted-foreground">No orders yet. <Link href="/shop" className="underline">Start shopping</Link>.</p>}
      <ul className="space-y-3">
        {q.data?.items.map((o) => (
          <li key={o.id}>
            <Link href={`/account/orders/${o.orderNumber}`} className="flex items-center gap-4 rounded-xl border p-4 transition-colors hover:bg-accent/40">
              <div className="flex -space-x-3">{o.items.slice(0, 3).map((i: any, k: number) => <div key={k} className="h-16 w-12 overflow-hidden rounded-md border-2 border-background bg-muted">{i.imageUrl && <img src={i.imageUrl} alt="" className="h-full w-full object-cover" />}</div>)}</div>
              <div className="min-w-0 flex-1"><div className="text-sm font-medium tabular">{o.orderNumber}</div><div className="text-xs text-muted-foreground">{date(o.createdAt)} · {o.items.map((i: any) => i.productName).join(', ')}</div></div>
              <div className="text-right"><div className="text-sm tabular">{money(o.grandTotal)}</div><div className="text-xs text-muted-foreground">{CUSTOMER_LABEL[o.status] ?? o.status}</div></div>
            </Link>
          </li>
        ))}
      </ul>
    </AccountShell>
  );
}
