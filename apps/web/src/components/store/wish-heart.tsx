'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Heart } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { cn } from '@/lib/utils';

/** Wishlist toggle — same endpoints and behaviour as the product page button. Guests are sent to sign in. */
export function WishHeart({ productId, className, variant = 'overlay' }: { productId: string; className?: string; variant?: 'overlay' | 'outline' }) {
  const me = useMe();
  const qc = useQueryClient();
  const enabled = me.data?.type === 'CUSTOMER' && !!me.data.customerId;
  const list = useQuery({ queryKey: ['wishlist'], queryFn: () => api<Array<{ productId: string }>>('/account/wishlist'), enabled });
  const on = !!list.data?.some((w) => w.productId === productId);
  const m = useMutation({
    mutationFn: () => (on ? api(`/account/wishlist/${productId}`, { method: 'DELETE' }) : api('/account/wishlist', { body: { productId } })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['wishlist'] }); toast.success(on ? 'Removed from wishlist' : 'Saved to wishlist'); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (me.data?.type === 'CUSTOMER') m.mutate();
        else window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
      }}
      disabled={m.isPending}
      className={cn(
        'grid place-items-center transition-[opacity,transform] active:scale-90',
        variant === 'overlay' ? 'h-8 w-8 rounded-full bg-white/80 text-[#111] backdrop-blur-sm hover:bg-white' : 'h-12 w-12 shrink-0 border hover:border-foreground',
        className,
      )}
      aria-label={on ? 'Remove from wishlist' : 'Save to wishlist'}
      aria-pressed={on}
    >
      <Heart className={cn('h-[18px] w-[18px]', on && 'fill-current')} strokeWidth={1.6} />
    </button>
  );
}
