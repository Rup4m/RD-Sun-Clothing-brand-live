'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, errorMessage } from '@/lib/api';

export interface CartItem {
  id: string; variantId: string; productId: string; slug: string; name: string; sku: string; size: string; color: string; image: string | null;
  quantity: number; listPrice: string; unitPrice: string; lineTotal: string; available: number; purchasable: boolean; issue: string | null;
}
export interface Cart {
  id: string | null; couponCode: string | null; couponError: string | null; items: CartItem[];
  subtotal: string | number; itemDiscount: string | number; couponDiscount: string | number; freeShipping: boolean; shippingCharge: string | number; shippingZone: string | null; grandTotal: string | number; count: number;
}

/** The header listens for this and slides the bag drawer open (presentation only). */
export const CART_OPEN_EVENT = 'rdsun:open-cart';
export const openCartDrawer = () => { if (typeof window !== 'undefined') window.dispatchEvent(new Event(CART_OPEN_EVENT)); };

export function useCart(district?: string) {
  return useQuery({ queryKey: ['cart', district ?? ''], queryFn: () => api<Cart>(`/store/cart${district ? `?district=${encodeURIComponent(district)}` : ''}`), staleTime: 5_000 });
}

export function useCartActions() {
  const qc = useQueryClient();
  const set = (c: Cart) => {
    qc.setQueryData(['cart', ''], c);
    qc.invalidateQueries({ queryKey: ['cart'] });
  };
  const add = useMutation({
    mutationFn: (b: { variantId: string; quantity: number }) => api<Cart>('/store/cart/items', { body: b }),
    onSuccess: (c) => { set(c); openCartDrawer(); toast.success('Added to bag', { action: { label: 'View bag', onClick: () => (window.location.href = '/cart') } }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const qty = useMutation({ mutationFn: (b: { id: string; quantity: number }) => api<Cart>(`/store/cart/items/${b.id}`, { method: 'PATCH', body: { quantity: b.quantity } }), onSuccess: set, onError: (e) => toast.error(errorMessage(e)) });
  const remove = useMutation({ mutationFn: (id: string) => api<Cart>(`/store/cart/items/${id}`, { method: 'DELETE' }), onSuccess: set });
  const coupon = useMutation({ mutationFn: (code: string | null) => api<Cart>('/store/cart/coupon', { method: 'PUT', body: { code } }), onSuccess: (c) => { set(c); if (c.couponCode) toast.success(`Coupon ${c.couponCode} applied`); }, onError: (e) => toast.error(errorMessage(e)) });
  return { add, qty, remove, coupon };
}

export interface StoreConfig {
  brand: { name: string; tagline: string; supportPhone: string; supportEmail: string; address: string; facebook: string; instagram: string; announcement: string };
  guestCheckout: boolean; returnWindowDays: number; maxQtyPerItem: number;
  paymentMethods: Array<{ code: string; label: string; enabled: boolean; maxAmount?: number }>;
  districts: string[];
}
export const useStoreConfig = () => useQuery({ queryKey: ['store-config'], queryFn: () => api<StoreConfig>('/store/config'), staleTime: 5 * 60_000 });
