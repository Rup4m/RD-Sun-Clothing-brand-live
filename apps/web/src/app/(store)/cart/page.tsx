'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Minus, Plus, ShoppingBag, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input, Skeleton } from '@/components/ui/primitives';
import { ImageFallback } from '@/components/store/product-card';
import { useCart, useCartActions } from '@/components/store/cart';
import { cn, money } from '@/lib/utils';

export default function CartPage() {
  const cart = useCart();
  const { qty, remove, coupon } = useCartActions();
  const [code, setCode] = useState('');
  const c = cart.data;
  const blocked = c?.items.some((i) => !i.purchasable);
  if (cart.isPending) {
    return <div className="container grid gap-10 py-10 lg:grid-cols-[1fr_360px]"><div className="space-y-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div><Skeleton className="h-72 rounded-xl" /></div>;
  }
  if (!c || c.items.length === 0) {
    return (
      <div className="container py-24 text-center">
        <ShoppingBag className="mx-auto h-8 w-8 text-muted-foreground" />
        <h1 className="mt-4 display text-3xl">Your bag is empty</h1>
        <p className="mt-2 text-sm text-muted-foreground">Find something you love.</p>
        <Button asChild className="mt-6 rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]"><Link href="/new-arrivals">Shop new arrivals</Link></Button>
      </div>
    );
  }
  return (
    <div className="container py-10">
      <h1 className="mb-8 display text-4xl sm:text-5xl">Bag <span className="text-muted-foreground">({c.count})</span></h1>
      <div className="grid gap-10 lg:grid-cols-[1fr_360px]">
        <ul className="divide-y border-y">
          {c.items.map((i) => (
            <li key={i.id} className={cn('flex gap-4 py-5', !i.purchasable && 'opacity-80')}>
              <Link href={`/products/${i.slug}`} className="photo-grade h-32 w-24 shrink-0 overflow-hidden bg-muted">{i.image ? <img src={i.image} alt="" className="h-full w-full object-cover" /> : <ImageFallback name="" />}</Link>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex justify-between gap-4">
                  <div>
                    <Link href={`/products/${i.slug}`} className="text-[15px] hover:underline">{i.name}</Link>
                    <div className="mt-0.5 text-[13px] text-muted-foreground">{i.color} · {i.size}</div>
                  </div>
                  <div className="text-right text-[15px] tabular">{money(i.lineTotal)}{Number(i.listPrice) > Number(i.unitPrice) && <div className="text-xs text-muted-foreground line-through">{money(Number(i.listPrice) * i.quantity)}</div>}</div>
                </div>
                {i.issue && <div className="mt-2 text-xs text-danger">{i.issue}</div>}
                <div className="mt-auto flex items-center justify-between pt-3">
                  <div className="flex h-9 items-center border">
                    <button className="px-3 disabled:opacity-40" disabled={qty.isPending} onClick={() => qty.mutate({ id: i.id, quantity: i.quantity - 1 })} aria-label="Decrease"><Minus className="h-3.5 w-3.5" /></button>
                    <span className="w-6 text-center text-sm tabular">{i.quantity}</span>
                    <button className="px-3 disabled:opacity-40" disabled={qty.isPending || i.quantity >= i.available} onClick={() => qty.mutate({ id: i.id, quantity: i.quantity + 1 })} aria-label="Increase"><Plus className="h-3.5 w-3.5" /></button>
                  </div>
                  <button onClick={() => remove.mutate(i.id)} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /> Remove</button>
                </div>
              </div>
            </li>
          ))}
        </ul>
        <aside className="h-fit rounded-xl border p-6 lg:sticky lg:top-24">
          <h2 className="text-sm font-medium">Order summary</h2>
          <div className="mt-4 space-y-2 text-[13px]">
            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span className="tabular">{money(c.subtotal)}</span></div>
            {Number(c.itemDiscount) > 0 && <div className="flex justify-between"><span className="text-muted-foreground">Discounts</span><span className="tabular text-brand">−{money(c.itemDiscount)}</span></div>}
            {c.couponCode && <div className="flex justify-between"><span className="text-muted-foreground">Coupon {c.couponCode} <button onClick={() => coupon.mutate(null)} className="ml-1 underline">remove</button></span><span className="tabular text-brand">{c.freeShipping ? 'Free delivery' : `−${money(c.couponDiscount)}`}</span></div>}
            {c.couponError && <p className="text-xs text-danger">{c.couponError}</p>}
            <div className="flex justify-between"><span className="text-muted-foreground">Delivery</span><span className="text-muted-foreground">Calculated at checkout</span></div>
          </div>
          {!c.couponCode && (
            <form onSubmit={(e) => { e.preventDefault(); if (code.trim()) coupon.mutate(code.trim()); }} className="mt-4 flex gap-2">
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Coupon code" className="uppercase" aria-label="Coupon code" />
              <Button type="submit" variant="outline" loading={coupon.isPending}>Apply</Button>
            </form>
          )}
          <div className="mt-5 flex justify-between border-t pt-4 text-[15px] font-medium"><span>Estimated total</span><span className="tabular">{money(Number(c.subtotal) - Number(c.itemDiscount) - Number(c.couponDiscount))}</span></div>
          <Button asChild={!blocked} disabled={blocked} size="lg" className="mt-5 w-full rounded-none text-[12px] font-semibold uppercase tracking-[0.14em]">{blocked ? <span>Fix items above to continue</span> : <Link href="/checkout">Checkout</Link>}</Button>
          <p className="mt-3 text-center text-xs text-muted-foreground">Cash on delivery · bKash · Nagad · Cards</p>
        </aside>
      </div>
    </div>
  );
}
