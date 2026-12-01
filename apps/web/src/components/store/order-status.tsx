'use client';

import { Check } from 'lucide-react';
import { cn, date } from '@/lib/utils';

const STEPS = [
  { key: 'PENDING', label: 'Placed' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'PACKING', label: 'Packed' },
  { key: 'SHIPPED', label: 'Shipped' },
  { key: 'OUT_FOR_DELIVERY', label: 'Out for delivery' },
  { key: 'DELIVERED', label: 'Delivered' },
];
const RANK: Record<string, number> = { PENDING: 0, ON_HOLD: 0, CONFIRMED: 1, PROCESSING: 1, PICKING: 1, PACKING: 2, READY_FOR_PICKUP: 2, SHIPPED: 3, IN_TRANSIT: 3, DELIVERY_FAILED: 3, OUT_FOR_DELIVERY: 4, DELIVERED: 5, PARTIALLY_RETURNED: 5, RETURNED: 5, REFUNDED: 5 };

export const CUSTOMER_LABEL: Record<string, string> = {
  PENDING: 'Order placed', CONFIRMED: 'Confirmed', PROCESSING: 'Being prepared', PICKING: 'Being prepared', PACKING: 'Being packed', READY_FOR_PICKUP: 'Packed — awaiting courier',
  SHIPPED: 'Shipped', IN_TRANSIT: 'In transit', OUT_FOR_DELIVERY: 'Out for delivery', DELIVERED: 'Delivered', ON_HOLD: 'On hold', CANCELLED: 'Cancelled',
  DELIVERY_FAILED: 'Delivery attempt failed', RETURNED: 'Returned', PARTIALLY_RETURNED: 'Partially returned', REFUNDED: 'Refunded',
};

export function OrderProgress({ status, timeline }: { status: string; timeline: Array<{ status: string; at: string }> }) {
  if (status === 'CANCELLED') return <p className="rounded-xl bg-muted px-4 py-3 text-sm">This order was cancelled.</p>;
  const r = RANK[status] ?? 0;
  const when = (k: string) => timeline.find((t) => RANK[t.status] === RANK[k] && t.status !== 'PENDING' || t.status === k)?.at;
  return (
    <ol className="grid grid-cols-6 gap-1">
      {STEPS.map((s, i) => {
        const done = i <= r;
        return (
          <li key={s.key} className="flex flex-col items-center text-center">
            <div className="flex w-full items-center">
              <div className={cn('h-px flex-1', i === 0 ? 'opacity-0' : done ? 'bg-brand' : 'bg-border')} />
              <span className={cn('grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[10px]', done ? 'border-brand bg-brand text-brand-foreground' : 'bg-background text-muted-foreground')}>{done ? <Check className="h-3 w-3" /> : i + 1}</span>
              <div className={cn('h-px flex-1', i === STEPS.length - 1 ? 'opacity-0' : i < r ? 'bg-brand' : 'bg-border')} />
            </div>
            <span className={cn('mt-2 text-[11px] leading-tight', done ? 'text-foreground' : 'text-muted-foreground')}>{s.label}</span>
            {done && when(s.key) && <span className="text-[10px] text-muted-foreground">{date(when(s.key)!)}</span>}
          </li>
        );
      })}
    </ol>
  );
}
