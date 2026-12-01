'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AccountShell } from '@/components/store/account-nav';
import { useStoreConfig } from '@/components/store/cart';
import { Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { date, money, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Returns() {
  const cfg = useStoreConfig();
  const q = useQuery({ queryKey: ['my-returns'], queryFn: () => api<any[]>('/account/returns'), retry: false });
  return (
    <AccountShell title="Returns & exchanges">
      <p className="mb-6 max-w-xl text-sm text-muted-foreground">You can request a return or exchange within {cfg.data?.returnWindowDays ?? 7} days of delivery from the <Link href="/account/orders" className="underline">order page</Link>. Items must be unworn with tags attached. Refunds are issued after we inspect the item.</p>
      {q.isPending && <Skeleton className="h-32 rounded-xl" />}
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">No return requests.</p>}
      <ul className="space-y-3">
        {q.data?.map((r) => (
          <li key={r.id} className="rounded-xl border p-4 text-[13px]">
            <div className="flex justify-between"><span className="font-medium tabular">{r.returnNo} · {titleCase(r.type)}</span><span>{titleCase(r.status)}</span></div>
            <div className="mt-1 text-muted-foreground">Order {r.order.orderNumber} · {date(r.createdAt)} · {r.reason}</div>
            <ul className="mt-2">{r.items.map((i: any) => <li key={i.id}>{i.orderItem.productName} · {i.orderItem.variantLabel} × {i.quantity}</li>)}</ul>
            {Number(r.refundAmount) > 0 && <div className="mt-2">Refund: {money(r.refundAmount)}</div>}
          </li>
        ))}
      </ul>
    </AccountShell>
  );
}
