'use client';

import { AUTHOR } from '@/lib/author';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQueryClient } from '@tanstack/react-query';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';

const Schema = z.object({ identifier: z.string().min(3, 'Enter your email'), password: z.string().min(1, 'Enter your password') });

function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const qc = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<z.infer<typeof Schema>>({ resolver: zodResolver(Schema) });
  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      await api('/auth/login', { body: { ...v, scope: 'staff' } });
      await qc.invalidateQueries({ queryKey: ['me'] });
      const next = sp.get('next');
      router.replace(next && next.startsWith('/admin') ? next : '/admin');
    } catch (e) {
      setError(errorMessage(e));
    }
  });
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Email" error={form.formState.errors.identifier?.message}>
        <Input type="email" autoComplete="username" autoFocus {...form.register('identifier')} />
      </Field>
      <Field label="Password" error={form.formState.errors.password?.message}>
        <Input type="password" autoComplete="current-password" {...form.register('password')} />
      </Field>
      {error && <p className="rounded-md bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</p>}
      <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>
        Sign in
      </Button>
    </form>
  );
}

export default function AdminLogin() {
  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden px-4">
      <div aria-hidden className="pointer-events-none absolute -top-40 left-1/2 h-[520px] w-[520px] -translate-x-1/2 rounded-full bg-brand/15 blur-3xl" />
      <div className="glass relative w-full max-w-sm rounded-2xl border p-8 shadow-float">
        <Logo className="mb-8" />
        <h1 className="text-lg font-semibold tracking-tight">Staff sign in</h1>
        <p className="mb-6 mt-1 text-sm text-muted-foreground">Operations, inventory and finance in one place.</p>
        <Suspense>
          <LoginForm />
        </Suspense>
        <p className="mt-6 text-center text-xs text-muted-foreground">Forgot your password? Ask an administrator to reset it.</p>
      </div>
      <p className="absolute inset-x-0 bottom-6 text-center text-[11px] text-muted-foreground">
        © {new Date().getFullYear()} RD-Sun · Designed &amp; developed by <a href={AUTHOR.url} target="_blank" rel="noopener noreferrer" className="text-foreground underline-offset-4 hover:underline">{AUTHOR.name}</a>
      </p>
    </div>
  );
}
