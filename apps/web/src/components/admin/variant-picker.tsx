'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { Input, Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { cn, money } from '@/lib/utils';

export interface VariantHit {
  id: string;
  sku: string;
  size: string;
  color: string;
  productName: string;
  productId: string;
  sellingPrice: string;
  costPrice: string;
  available: number;
  onHand: number;
  barcode: string | null;
  image: string | null;
}

/** Search variants by name / SKU / barcode (USB scanners work here too — they type + Enter). */
export function VariantPicker({ onPick, showCost, warehouseId, className, placeholder = 'Search product, SKU or scan barcode…' }: { onPick: (v: VariantHit) => void; showCost?: boolean; warehouseId?: string; className?: string; placeholder?: string }) {
  const [q, setQ] = useState('');
  const [deb, setDeb] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setDeb(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const res = useQuery({
    queryKey: ['variant-search', deb, warehouseId],
    queryFn: () => api<{ items: VariantHit[] }>(`/admin/inventory?q=${encodeURIComponent(deb)}&pageSize=12${warehouseId ? `&warehouseId=${warehouseId}` : ''}`),
    enabled: deb.length >= 2,
  });
  const pick = (v: VariantHit) => {
    onPick(v);
    setQ('');
    setDeb('');
  };
  return (
    <div className={cn('relative', className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={placeholder}
        className="pl-8"
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            const exact = res.data?.items.find((v) => v.barcode === q.trim() || v.sku === q.trim().toUpperCase());
            if (exact) pick(exact);
            else if (res.data?.items.length === 1) pick(res.data.items[0]);
          }
        }}
      />
      {deb.length >= 2 && (
        <div className="glass-strong absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-xl border shadow-float">
          {res.isLoading && <div className="space-y-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-9" />)}</div>}
          {res.data?.items.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">No variants match “{deb}”.</p>}
          {res.data?.items.map((v) => (
            <button key={v.id} type="button" onClick={() => pick(v)} className="flex w-full items-center gap-3 border-b px-3 py-2 text-left text-[13px] last:border-0 hover:bg-accent/60">
              <div className="h-9 w-8 shrink-0 overflow-hidden rounded bg-muted">{v.image && <img src={v.image} alt="" className="h-full w-full object-cover" />}</div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{v.productName}</div>
                <div className="text-xs text-muted-foreground">{v.color} / {v.size} · <span className="tabular">{v.sku}</span></div>
              </div>
              <div className="text-right text-xs">
                <div className="tabular">{money(showCost ? v.costPrice : v.sellingPrice)}</div>
                <div className={cn('tabular', v.available <= 0 ? 'text-danger' : 'text-muted-foreground')}>{v.available} avail.</div>
              </div>
              <Plus className="h-4 w-4 text-muted-foreground" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
