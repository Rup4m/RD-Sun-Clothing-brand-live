'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Skeleton, Textarea } from '@/components/ui/primitives';
import { useCart, useStoreConfig } from '@/components/store/cart';
import { api, errorMessage, ApiError } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { cn, money, uid } from '@/lib/utils';

const phone = z.string().trim().regex(/^(\+?88)?01[3-9]\d{8}$/, 'Enter a valid mobile number (01XXXXXXXXX)');
const Schema = z.object({
  name: z.string().trim().min(2, 'Enter your full name').max(80),
  phone,
  altPhone: z.union([phone, z.literal('')]).optional(),
  email: z.union([z.string().email('Invalid email'), z.literal('')]).optional(),
  district: z.string().min(2, 'Choose your district'),
  area: z.string().trim().min(2, 'Enter your area / thana').max(80),
  address: z.string().trim().min(8, 'House, road, and landmark please').max(400),
  instructions: z.string().max(300).optional(),
  note: z.string().max(500).optional(),
  paymentMethod: z.enum(['COD', 'BKASH', 'NAGAD', 'CARD']),
  saveAddress: z.boolean().optional(),
});
type F = z.infer<typeof Schema>;

interface Address { id: string; name: string; phone: string; altPhone: string | null; district: string; area: string; address: string; instructions: string | null; isDefault: boolean; label: string | null }

export default function Checkout() {
  const router = useRouter();
  const cfg = useStoreConfig();
  const me = useMe();
  const isCustomer = me.data?.type === 'CUSTOMER';
  const addresses = useQuery({ queryKey: ['addresses'], queryFn: () => api<Address[]>('/account/addresses'), enabled: isCustomer && !!me.data?.customerId });
  const [key] = useState(uid());
  const [error, setError] = useState<string | null>(null);
  const form = useForm<F>({ resolver: zodResolver(Schema), defaultValues: { district: 'Dhaka', paymentMethod: 'COD', saveAddress: true } });
  const district = form.watch('district');
  const method = form.watch('paymentMethod');
  const cart = useCart(district);
  const c = cart.data;

  useEffect(() => {
    if (me.data && isCustomer) {
      const d = addresses.data?.find((a) => a.isDefault) ?? addresses.data?.[0];
      form.reset({ ...form.getValues(), name: d?.name ?? me.data.name, phone: d?.phone ?? me.data.phone ?? '', email: me.data.email ?? '', ...(d ? { district: d.district, area: d.area, address: d.address, instructions: d.instructions ?? '', altPhone: d.altPhone ?? '' } : {}) });
    }
  }, [me.data, addresses.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await api<{ orderNumber: string; trackingToken: string; payment: { redirectUrl: string } | null; paymentError: string | null }>('/store/checkout', {
        body: { ...v, altPhone: v.altPhone || undefined, email: v.email || undefined, items: c!.items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })), couponCode: c!.couponCode, idempotencyKey: key },
      });
      if (r.payment?.redirectUrl) {
        window.location.href = r.payment.redirectUrl; // gateway page; result is verified server-side on return
        return;
      }
      router.replace(`/checkout/success?order=${r.orderNumber}&token=${r.trackingToken}${r.paymentError ? '&pay=failed' : ''}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'LOGIN_REQUIRED') router.push('/login?next=/checkout');
      setError(errorMessage(e));
      cart.refetch();
    }
  });

  if (cart.isPending || cfg.isPending) return <div className="container grid gap-10 py-10 lg:grid-cols-[1fr_400px]"><Skeleton className="h-[600px] rounded-xl" /><Skeleton className="h-96 rounded-xl" /></div>;
  if (!c || c.items.length === 0) return <div className="container py-24 text-center"><h1 className="display text-3xl">Your bag is empty</h1><Button asChild className="mt-6 rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]"><Link href="/shop">Continue shopping</Link></Button></div>;
  if (cfg.data && !cfg.data.guestCheckout && !isCustomer && me.isFetched) return <div className="container py-24 text-center"><h1 className="display text-3xl">Please sign in to check out</h1><Button asChild className="mt-6 rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]"><Link href="/login?next=/checkout">Sign in</Link></Button></div>;

  const err = form.formState.errors;
  const methods = cfg.data?.paymentMethods ?? [];
  const total = Number(c.grandTotal);
  const codBlocked = methods.find((m) => m.code === 'COD')?.maxAmount && total > (methods.find((m) => m.code === 'COD')!.maxAmount ?? Infinity);

  return (
    <div className="container py-10">
      <h1 className="mb-8 display text-4xl sm:text-5xl">Checkout</h1>
      <form onSubmit={submit} noValidate className="grid gap-10 lg:grid-cols-[1fr_400px]">
        <div className="space-y-10">
          {!isCustomer && <p className="rounded-xl bg-muted px-4 py-3 text-[13px]">Checking out as a guest. <Link href="/login?next=/checkout" className="underline">Sign in</Link> to use saved addresses and track orders in your account.</p>}
          <section>
            <h2 className="mb-4 text-sm font-medium">Contact</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" error={err.name?.message} className="sm:col-span-2"><Input autoComplete="name" {...form.register('name')} /></Field>
              <Field label="Mobile number" error={err.phone?.message}><Input type="tel" inputMode="tel" autoComplete="tel" placeholder="01XXXXXXXXX" {...form.register('phone')} /></Field>
              <Field label="Alternative number" error={err.altPhone?.message} hint="Optional — helps the courier reach you"><Input type="tel" inputMode="tel" {...form.register('altPhone')} /></Field>
              <Field label="Email" error={err.email?.message} hint="Optional — for your receipt" className="sm:col-span-2"><Input type="email" autoComplete="email" {...form.register('email')} /></Field>
            </div>
          </section>
          <section>
            <h2 className="mb-4 text-sm font-medium">Delivery address</h2>
            {addresses.data && addresses.data.length > 1 && (
              <div className="mb-4 flex flex-wrap gap-2">{addresses.data.map((a) => <button type="button" key={a.id} onClick={() => form.reset({ ...form.getValues(), name: a.name, phone: a.phone, altPhone: a.altPhone ?? '', district: a.district, area: a.area, address: a.address, instructions: a.instructions ?? '' })} className="rounded-full border px-3 py-1.5 text-xs hover:bg-accent">{a.label ?? a.area}</button>)}</div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="District" error={err.district?.message}><Select autoComplete="address-level1" {...form.register('district')}>{cfg.data?.districts.map((d) => <option key={d}>{d}</option>)}</Select></Field>
              <Field label="Area / thana" error={err.area?.message}><Input autoComplete="address-level2" placeholder="e.g. Dhanmondi" {...form.register('area')} /></Field>
              <Field label="Full address" error={err.address?.message} className="sm:col-span-2"><Input autoComplete="street-address" placeholder="House, road, block, landmark" {...form.register('address')} /></Field>
              <Field label="Delivery instructions" className="sm:col-span-2"><Input placeholder="e.g. Call before coming, gate code…" {...form.register('instructions')} /></Field>
              {isCustomer && <label className="flex items-center gap-2 text-[13px] sm:col-span-2"><input type="checkbox" {...form.register('saveAddress')} /> Save this address to my account</label>}
            </div>
          </section>
          <section>
            <h2 className="mb-4 text-sm font-medium">Payment</h2>
            <div className="space-y-2">
              {methods.map((m) => {
                const disabled = m.code === 'COD' && !!codBlocked;
                return (
                  <label key={m.code} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border p-4 text-[14px] transition-colors', method === m.code && 'border-foreground', disabled && 'cursor-not-allowed opacity-50')}>
                    <input type="radio" value={m.code} disabled={disabled} {...form.register('paymentMethod')} />
                    <span className="flex-1">{m.label}{disabled && <span className="block text-xs text-muted-foreground">Available for orders up to {money(m.maxAmount)}</span>}</span>
                    {m.code !== 'COD' && <Lock className="h-3.5 w-3.5 text-muted-foreground" />}
                  </label>
                );
              })}
            </div>
            {method !== 'COD' && <p className="mt-3 text-xs text-muted-foreground">You’ll be redirected to the secure {method === 'CARD' ? 'card' : method === 'BKASH' ? 'bKash' : 'Nagad'} payment page. Your items are reserved while you pay; the order is confirmed only after the payment is verified.</p>}
          </section>
          <Field label="Order note (optional)"><Textarea rows={2} {...form.register('note')} /></Field>
        </div>

        <aside className="h-fit rounded-xl border p-6 lg:sticky lg:top-24">
          <h2 className="text-sm font-medium">Your order</h2>
          <ul className="mt-4 space-y-3">
            {c.items.map((i) => (
              <li key={i.id} className="flex gap-3 text-[13px]">
                <div className="relative h-16 w-12 shrink-0 overflow-hidden rounded bg-muted">{i.image && <img src={i.image} alt="" className="h-full w-full object-cover" />}<span className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-foreground text-[10px] text-background">{i.quantity}</span></div>
                <div className="flex-1"><div>{i.name}</div><div className="text-muted-foreground">{i.color} · {i.size}</div>{i.issue && <div className="text-xs text-danger">{i.issue}</div>}</div>
                <span className="tabular">{money(i.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-5 space-y-2 border-t pt-4 text-[13px]">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular">{money(Number(c.subtotal) - Number(c.itemDiscount))}</span></div>
            {Number(c.couponDiscount) > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Coupon {c.couponCode}</span><span className="tabular text-brand">−{money(c.couponDiscount)}</span></div>}
            <div className="flex justify-between"><span className="text-muted-foreground">Delivery{c.shippingZone ? ` · ${c.shippingZone}` : ''}</span><span className="tabular">{Number(c.shippingCharge) === 0 ? 'Free' : money(c.shippingCharge)}</span></div>
            <div className="flex justify-between border-t pt-3 text-[16px] font-medium"><span>Total</span><span className="tabular">{money(c.grandTotal)}</span></div>
          </div>
          {error && <p className="mt-4 rounded-lg bg-danger-soft px-3 py-2 text-[13px] text-danger" role="alert">{error}</p>}
          <Button type="submit" size="lg" className="mt-5 w-full rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]" loading={form.formState.isSubmitting} disabled={c.items.some((i) => !i.purchasable)}>{method === 'COD' ? 'Place order' : `Pay ${money(c.grandTotal)}`}</Button>
          <p className="mt-3 text-center text-[11px] text-muted-foreground">By placing your order you agree to our <Link href="/terms" className="underline">terms</Link> and <Link href="/privacy" className="underline">privacy policy</Link>.</p>
        </aside>
      </form>
    </div>
  );
}
