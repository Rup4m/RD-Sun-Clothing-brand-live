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

const Schema = z.object({
  name: z.string().trim().min(2, 'Enter your name'),
  phone: z.string().regex(/^(\+?88)?01[3-9]\d{8}$/, 'Enter a valid mobile number'),
  email: z.union([z.string().email('Invalid email'), z.literal('')]).optional(),
  password: z.string().min(8, 'At least 8 characters'),
});

export default function Register() {
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof Schema>>({ resolver: zodResolver(Schema) });
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      await api('/auth/register', { body: v });
      await qc.invalidateQueries();
      const next = sp.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/account');
    } catch (err) {
      setError(errorMessage(err));
    }
  });
  return (
    <div className="container max-w-md py-20 sm:py-28">
      <h1 className="display text-4xl sm:text-5xl">Create account</h1>
      <p className="mt-2 text-sm text-muted-foreground">Track orders, save addresses and request returns. Any past orders placed with this number are added to your account.</p>
      <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
        <Field label="Full name" error={e.name?.message}><Input autoComplete="name" {...form.register('name')} /></Field>
        <Field label="Mobile number" error={e.phone?.message}><Input type="tel" autoComplete="tel" placeholder="01XXXXXXXXX" {...form.register('phone')} /></Field>
        <Field label="Email (optional)" error={e.email?.message}><Input type="email" autoComplete="email" {...form.register('email')} /></Field>
        <Field label="Password" error={e.password?.message}><Input type="password" autoComplete="new-password" {...form.register('password')} /></Field>
        {error && <p className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</p>}
        <Button type="submit" size="lg" className="w-full rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]" loading={form.formState.isSubmitting}>Create account</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">Already have an account? <Link href="/login" className="link text-foreground">Sign in</Link></p>
    </div>
  );
}
