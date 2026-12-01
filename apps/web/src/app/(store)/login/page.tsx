'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';

const Schema = z.object({ identifier: z.string().min(3, 'Enter your phone or email'), password: z.string().min(1, 'Enter your password') });

export default function Login() {
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof Schema>>({ resolver: zodResolver(Schema) });
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      // One sign-in page for everyone: staff go to the admin panel, customers to their account.
      const { user } = await api<{ user: { type: 'STAFF' | 'CUSTOMER' } }>('/auth/login', { body: { ...v, scope: 'any' } });
      await qc.invalidateQueries();
      const next = sp.get('next');
      const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : null;
      if (user?.type === 'STAFF') router.replace(safeNext?.startsWith('/admin') ? safeNext : '/admin');
      else router.replace(safeNext && !safeNext.startsWith('/admin') ? safeNext : '/account');
    } catch (e) {
      setError(errorMessage(e));
    }
  });
  return (
    <div className="container max-w-md py-20 sm:py-28">
      <h1 className="display text-4xl sm:text-5xl">Sign in</h1>
      <p className="mt-2 text-sm text-muted-foreground">Customers and staff — one sign-in. Staff go straight to the admin panel.</p>
      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        <Field label="Phone or email" error={form.formState.errors.identifier?.message}><Input autoComplete="username" autoFocus {...form.register('identifier')} /></Field>
        <Field label="Password" error={form.formState.errors.password?.message}><Input type="password" autoComplete="current-password" {...form.register('password')} /></Field>
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</p>}
        <Button type="submit" size="lg" className="w-full rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]" loading={form.formState.isSubmitting}>Sign in</Button>
      </form>
      <div className="mt-6 flex justify-between text-sm"><Link href="/forgot-password" className="text-muted-foreground hover:text-foreground">Forgot password?</Link><Link href={`/register${sp.get('next') ? `?next=${encodeURIComponent(sp.get('next')!)}` : ''}`} className="link">Create account</Link></div>
    </div>
  );
}
