'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { PageHeader, Section, StatusBadge } from '@/components/admin/kit';
import { ScanInput, beep } from '@/components/admin/scan-input';
import { Badge } from '@/components/ui/primitives';
import { api, errorMessage } from '@/lib/api';
import { money } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Scanner() {
  const [result, setResult] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ code: string; label: string }>>([]);
  const scan = useMutation({
    mutationFn: (code: string) => api<any>(`/admin/scan/${encodeURIComponent(code)}`),
    onSuccess: (r, code) => {
      beep(true);
      setError(null);
      setResult(r);
      setHistory((h) => [{ code, label: r.kind === 'variant' ? `${r.product.name} · ${r.color}/${r.size}` : r.kind === 'order' ? `Order ${r.orderNumber}` : `Bin ${r.label}` }, ...h].slice(0, 8));
    },
    onError: (e) => { beep(false); setResult(null); setError(errorMessage(e)); },
  });
  // Opened from a QR label (/q/<token>) → resolve immediately.
  const sp = useSearchParams();
  const ran = useRef(false);
  useEffect(() => {
    const code = sp.get('code');
    if (code && !ran.current) { ran.current = true; scan.mutate(code); }
  }, [sp]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mx-auto max-w-3xl animate-fade-in">
      <PageHeader title="Scanner" description="Scan a product barcode, SKU, QR label, order number or bin label." />
      <ScanInput onScan={(c) => scan.mutate(c)} busy={scan.isPending} />
      {error && <div className="mt-4 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">{error}</div>}
      {result?.kind === 'variant' && (
        <Section title="Product" className="mt-5">
          <div className="flex gap-5">
            <div className="h-36 w-28 shrink-0 overflow-hidden rounded-lg bg-muted">{result.product.images[0] && <img src={result.product.images[0].url} alt="" className="h-full w-full object-cover" />}</div>
            <div className="min-w-0 flex-1">
              <div className="text-xl font-semibold">{result.product.name}</div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-lg"><Badge tone="outline" className="text-sm">{result.color}</Badge><Badge tone="outline" className="text-sm">Size {result.size}</Badge><StatusBadge status={result.product.status} /></div>
              <div className="mt-2 font-mono text-sm text-muted-foreground">{result.sku} · {result.barcodes.map((b: any) => b.code).join(', ')}</div>
              <div className="mt-2 text-sm">Price <b>{money(result.price)}</b>{result.costPrice && <span className="text-muted-foreground"> · cost {money(result.costPrice)}</span>}</div>
            </div>
          </div>
          <div className="mt-5 grid grid-cols-4 gap-3 text-center">
            {[['Available', result.totals.available], ['On hand', result.totals.onHand], ['Reserved', result.totals.reserved], ['Damaged', result.totals.damaged]].map(([k, v]) => (
              <div key={k as string} className="rounded-xl border p-3"><div className="text-3xl font-semibold tabular">{v}</div><div className="text-xs text-muted-foreground">{k}</div></div>
            ))}
          </div>
          <div className="mt-4 space-y-1.5 text-sm">
            {result.inventory.map((i: any) => <div key={i.id} className="flex justify-between"><span>{i.warehouse.code} — {i.warehouse.name}</span><span className="tabular">{i.onHand - i.reserved} available / {i.onHand}</span></div>)}
            {result.locations.length > 0 && <div className="flex flex-wrap items-center gap-1.5 pt-2"><MapPin className="h-4 w-4 text-muted-foreground" />{result.locations.map((l: any) => <Badge key={l.id} tone={l.isPrimary ? 'brand' : 'outline'} className="font-mono">{l.bin.label}</Badge>)}</div>}
          </div>
          <Link href={`/admin/products/${result.product.id}`} className="mt-4 inline-block text-sm link">Open product →</Link>
        </Section>
      )}
      {result?.kind === 'order' && <Section title="Order" className="mt-5"><Link href={`/admin/orders/${result.id}`} className="flex items-center gap-3 text-lg font-semibold link">{result.orderNumber} <StatusBadge status={result.status} /></Link></Section>}
      {result?.kind === 'bin' && <Section title="Bin" className="mt-5"><Link href={`/admin/warehouses/${result.warehouseId}`} className="font-mono text-lg link">{result.label}</Link></Section>}
      {history.length > 0 && (
        <div className="mt-6">
          <div className="mb-2 text-xs font-medium text-muted-foreground">Recent scans</div>
          <ul className="space-y-1 text-[13px]">{history.map((h, i) => <li key={i} className="flex justify-between"><span className="truncate">{h.label}</span><button className="font-mono text-xs text-muted-foreground hover:text-foreground" onClick={() => scan.mutate(h.code)}>{h.code}</button></li>)}</ul>
        </div>
      )}
    </div>
  );
}
