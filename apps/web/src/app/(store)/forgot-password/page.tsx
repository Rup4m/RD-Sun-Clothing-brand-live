'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';

export default function Forgot() {
  const router = useRouter();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [identifier, setIdentifier] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const request = useMutation({ mutationFn: () => api('/auth/password/forgot', { body: { identifier } }), onSuccess: () => setStep('reset'), onError: (e) => toast.error(errorMessage(e)) });
  const reset = useMutation({ mutationFn: () => api('/auth/password/reset', { body: { identifier, code, password } }), onSuccess: () => { toast.success('Password updated — please sign in'); router.push('/login'); }, onError: (e) => toast.error(errorMessage(e)) });
  return (
    <div className="container max-w-md py-20 sm:py-28">
      <h1 className="display text-4xl sm:text-5xl">Reset password</h1>
      {step === 'request' ? (
        <form onSubmit={(e) => { e.preventDefault(); request.mutate(); }} className="mt-8 space-y-4">
          <p className="text-sm text-muted-foreground">Enter your phone or email. If an account exists, we’ll send a 6-digit code.</p>
          <Field label="Phone or email"><Input value={identifier} onChange={(e) => setIdentifier(e.target.value)} required /></Field>
          <Button type="submit" size="lg" className="w-full rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]" loading={request.isPending}>Send code</Button>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); reset.mutate(); }} className="mt-8 space-y-4">
          <p className="text-sm text-muted-foreground">If <b>{identifier}</b> has an account, a code is on its way. It expires in 10 minutes.</p>
          <Field label="6-digit code"><Input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} required /></Field>
          <Field label="New password" hint="At least 8 characters"><Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} /></Field>
          <Button type="submit" size="lg" className="w-full rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]" loading={reset.isPending} disabled={code.length !== 6 || password.length < 8}>Set new password</Button>
          <button type="button" onClick={() => request.mutate()} className="w-full text-center text-sm text-muted-foreground hover:text-foreground">Resend code</button>
        </form>
      )}
      <p className="mt-6 text-center text-sm"><Link href="/login" className="link">Back to sign in</Link></p>
    </div>
  );
}
