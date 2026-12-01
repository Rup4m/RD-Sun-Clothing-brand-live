'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Landing page after a gateway redirect. The API has already verified the payment server-to-server. */
export default function PaymentResult() {
  const sp = useSearchParams();
  const qc = useQueryClient();
  const status = sp.get('status');
  const order = sp.get('order');
  const token = sp.get('token');
  useEffect(() => { qc.invalidateQueries({ queryKey: ['cart'] }); }, [qc]);
  const ok = status === 'paid';
  const late = status === 'late';
  return (
    <div className="container max-w-xl py-20 text-center animate-fade-in">
      {ok ? <CheckCircle2 className="mx-auto h-12 w-12 text-success" strokeWidth={1.5} /> : late ? <Clock className="mx-auto h-12 w-12 text-warning" strokeWidth={1.5} /> : <XCircle className="mx-auto h-12 w-12 text-danger" strokeWidth={1.5} />}
      <h1 className="mt-6 display text-4xl sm:text-5xl">{ok ? 'Payment received' : late ? 'Payment received after timeout' : 'Payment not completed'}</h1>
      <p className="mt-3 text-muted-foreground">
        {ok && <>Order <b className="tabular text-foreground">{order}</b> is paid and confirmed. Thank you!</>}
        {late && 'Your payment arrived after the reservation window closed, so the order was cancelled. A full refund has been queued — our team will contact you.'}
        {!ok && !late && (order ? 'The payment was cancelled or could not be verified. You have not been charged. You can try again while your items are still reserved.' : 'Something went wrong with the payment. If money was deducted, it will be verified and refunded — please contact us.')}
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        {token && <Button asChild className="rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]"><Link href={`/track?token=${token}`}>{ok ? 'Track order' : 'Try payment again'}</Link></Button>}
        <Button asChild variant="outline" className="rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]"><Link href="/contact">Contact support</Link></Button>
      </div>
    </div>
  );
}
