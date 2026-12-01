'use client';

import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { TrendChart } from '@/components/admin/charts';
import { DataTable, FilterSelect, useTableState, type Column } from '@/components/admin/data-table';
import { DateRange, defaultRange } from '@/components/admin/date-range';
import { PageHeader, Section } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/overlay';
import { Input } from '@/components/ui/primitives';
import { api, download } from '@/lib/api';
import { can, useMe } from '@/lib/auth';
import { useCategories, useStaff } from '@/lib/hooks';
import { money, num, qs, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Report { key: string; title: string; columns: Array<{ key: string; header: string; numeric: boolean }>; rows: any[]; summary?: Record<string, number | string>; chart?: { type: 'bar' | 'line'; x: string; y: string[] } }
const MONEYISH = /sales|cost|margin|value|amount|fees|refund|spend|total|revenue|paid|profit|price|stockvalue|avgperparcel/i;

export default function ReportView({ params }: { params: Promise<{ key: string }> }) {
  const { key } = use(params);
  const { data: me } = useMe();
  const d = defaultRange(30);
  const t = useTableState({ from: d.from, to: d.to });
  const cats = useCategories();
  const staff = useStaff();
  const query = { from: t.get('from'), to: t.get('to'), categoryId: t.get('categoryId'), staffId: t.get('staffId'), days: t.get('days') };
  const q = useQuery({ queryKey: ['report', key, query], queryFn: () => api<Report>(`/admin/reports/${key}${qs(query)}`), placeholderData: (p) => p });
  const r = q.data;
  const columns: Column<any>[] = (r?.columns ?? []).map((c) => ({
    id: c.key,
    header: c.header,
    align: c.numeric ? 'right' : undefined,
    cell: (row) => {
      const v = row[c.key];
      if (c.numeric && MONEYISH.test(c.key)) return money(v);
      if (c.numeric) return typeof v === 'number' || !isNaN(Number(v)) ? num(v) : v;
      return v ?? '—';
    },
  }));
  const exp = (format: string) => download(`/admin/reports/${key}${qs({ ...query, format })}`).catch((e) => toast.error(e.message));
  const noDates = ['low-stock', 'inventory-valuation', 'dead-stock'].includes(key);
  return (
    <div className="animate-fade-in">
      <PageHeader back={{ href: '/admin/reports', label: 'Reports' }} title={r?.title ?? titleCase(key.replace(/-/g, '_'))}
        actions={<>
          {!noDates && <DateRange from={t.get('from')} to={t.get('to')} onChange={(x) => t.set(x)} />}
          {key === 'dead-stock' && <Input type="number" className="h-8 w-28" placeholder="Days (90)" value={t.get('days')} onChange={(e) => t.set({ days: e.target.value })} />}
          {can(me, 'reports.export') && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button size="sm" variant="outline"><Download /> Export</Button></DropdownMenuTrigger>
              <DropdownMenuContent><DropdownMenuItem onSelect={() => exp('xlsx')}>Excel</DropdownMenuItem><DropdownMenuItem onSelect={() => exp('csv')}>CSV</DropdownMenuItem><DropdownMenuItem onSelect={() => exp('pdf')}>PDF</DropdownMenuItem></DropdownMenuContent>
            </DropdownMenu>
          )}
        </>} />
      {r?.summary && (
        <div className="mb-5 flex flex-wrap gap-3">
          {Object.entries(r.summary).map(([k, v]) => <div key={k} className="surface px-4 py-3"><div className="text-xs text-muted-foreground">{titleCase(k.replace(/([A-Z])/g, '_$1'))}</div><div className="text-lg font-semibold tabular">{typeof v === 'number' && MONEYISH.test(k) ? money(v) : typeof v === 'number' ? (k.toLowerCase().includes('rate') || k.toLowerCase().includes('pct') ? `${v}%` : num(v)) : v}</div></div>)}
        </div>
      )}
      {r?.chart && r.rows.length > 0 && (
        <Section title={r.columns.find((c) => c.key === r.chart!.y[0])?.header ?? ''} className="mb-5">
          <TrendChart data={r.rows.slice(0, 40).map((x) => ({ ...x, [r.chart!.y[0]]: Number(x[r.chart!.y[0]]) }))} x={r.chart.x} y={r.chart.y[0]} isMoney={MONEYISH.test(r.chart.y[0])} kind={r.chart.type === 'line' ? 'area' : 'bar'} />
        </Section>
      )}
      <DataTable storageKey={`report-${key}`} columns={columns} rows={r?.rows.map((x, i) => ({ ...x, __i: i }))} rowId={(row) => String(row.__i)} loading={q.isLoading} error={q.error} onRetry={() => q.refetch()} dense
        toolbar={<>
          {['sales-by-date', 'sales-by-category', 'sales-by-product', 'sales-by-size', 'sales-by-color', 'best-sellers', 'low-stock', 'slow-moving', 'dead-stock', 'inventory-valuation'].includes(key) && <FilterSelect value={t.get('categoryId')} onChange={(v) => t.set({ categoryId: v })} placeholder="All categories" options={(cats.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />}
          {key === 'staff-activity' && <FilterSelect value={t.get('staffId')} onChange={(v) => t.set({ staffId: v })} placeholder="All staff" options={(staff.data ?? []).map((s) => ({ value: s.id, label: s.name }))} />}
          <span className="text-xs text-muted-foreground">{r ? `${num(r.rows.length)} rows` : ''}</span>
        </>}
        empty={{ title: 'No data for this period' }} />
    </div>
  );
}
