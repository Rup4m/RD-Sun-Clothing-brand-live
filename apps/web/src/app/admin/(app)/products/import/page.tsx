'use client';

import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { PageHeader, Section } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/primitives';
import { api, download } from '@/lib/api';

interface Result { dryRun: boolean; products: number; created: number; updated: number; stockRows: number; errors: Array<{ row: number; message: string }> }

export default function ImportProducts() {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const run = useMutation({
    mutationFn: (dryRun: boolean) => {
      const fd = new FormData();
      fd.append('file', file!);
      return api<Result>(`/admin/products/import?dryRun=${dryRun}`, { body: fd });
    },
    onSuccess: (r) => {
      setResult(r);
      if (!r.dryRun) toast.success(`Imported: ${r.created} created, ${r.updated} updated`);
    },
  });
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/products', label: 'Products' }} title="Bulk import" description="Create or update products from CSV or Excel. One row per variant; rows with the same product name form one product." />
      <div className="grid gap-5 lg:grid-cols-3">
        <Section title="Upload" className="lg:col-span-2">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center transition-colors hover:bg-accent/40">
            <FileSpreadsheet className="mb-3 h-8 w-8 text-muted-foreground" />
            <span className="text-sm font-medium">{file ? file.name : 'Choose a .csv or .xlsx file'}</span>
            <span className="mt-1 text-xs text-muted-foreground">Max 5,000 rows · 10 MB</span>
            <input type="file" accept=".csv,.xlsx" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
          </label>
          <div className="mt-4 flex gap-2">
            <Button variant="outline" disabled={!file} loading={run.isPending && run.variables === true} onClick={() => run.mutate(true)}>Validate (dry run)</Button>
            <Button disabled={!file || !result?.dryRun || result.errors.length > 0} loading={run.isPending && run.variables === false} onClick={() => run.mutate(false)}><Upload /> Import</Button>
          </div>
          {result && (
            <div className="mt-6 space-y-3">
              <div className="flex flex-wrap gap-2 text-[13px]">
                <Badge tone={result.dryRun ? 'info' : 'success'}>{result.dryRun ? 'Dry run' : 'Imported'}</Badge>
                <span>{result.products} products · {result.created} new · {result.updated} updated{!result.dryRun && ` · ${result.stockRows} stock rows`}</span>
              </div>
              {result.errors.length > 0 ? (
                <div className="rounded-lg border border-danger/30 bg-danger-soft/50 p-3 text-[13px]">
                  <div className="mb-2 font-medium text-danger">{result.errors.length} problem(s) — fix the file and validate again</div>
                  <ul className="max-h-64 space-y-1 overflow-y-auto">{result.errors.map((e, i) => <li key={i}>Row {e.row}: {e.message}</li>)}</ul>
                </div>
              ) : result.dryRun ? <p className="text-[13px] text-success">No problems found. You can import now.</p> : null}
            </div>
          )}
        </Section>
        <Section title="Template & rules">
          <Button variant="outline" size="sm" onClick={() => download('/admin/products/import/template')}><Download /> Download CSV template</Button>
          <ul className="mt-4 list-disc space-y-1.5 pl-4 text-[13px] text-muted-foreground">
            <li>Required: product_name, category, base_price, size, color.</li>
            <li>Existing SKUs are updated (price, reorder level); new size/colour rows are added.</li>
            <li>Missing SKUs and barcodes are generated automatically (internal EAN-13).</li>
            <li>initial_stock is recorded as a STOCK_IN movement in the ledger (needs inventory permission).</li>
            <li>Unknown categories are created.</li>
          </ul>
        </Section>
      </div>
    </div>
  );
}
