'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function Success() {
  const sp = useSearchParams();
  const qc = useQueryClient();
  const order = sp.get('order');
  const token = sp.get('token');
  const payFailed = sp.get('pay') === 'failed';
  useEffect(() => { qc.invalidateQueries({ queryKey: ['cart'] }); }, [qc]);
  return (
    <div className="container max-w-xl py-20 text-center animate-fade-in">
      <CheckCircle2 className="mx-auto h-12 w-12 text-success" strokeWidth={1.5} />
      <h1 className="mt-6 display text-4xl sm:text-5xl">Thank you!</h1>
      <p className="mt-3 text-muted-foreground">Your order <span className="font-medium text-foreground tabular">{order}</span> has been placed.</p>
      {payFailed ? (
        <p className="mt-4 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">We couldn’t start the online payment. Your items are reserved for a short time — complete payment from the tracking page, or contact us.</p>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">We’ll confirm it shortly by SMS. You can follow every step on the tracking page.</p>
      )}
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Button asChild className="rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]"><Link href={`/track?token=${token}`}>Track order</Link></Button>
        <Button asChild variant="outline" className="rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]"><Link href="/shop">Continue shopping</Link></Button>
      </div>
      <p className="mt-6 text-xs text-muted-foreground">Save this link — it’s your private tracking page.</p>
    </div>
  );
}
