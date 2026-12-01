'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Download } from 'lucide-react';
import { TrendChart } from '@/components/admin/charts';
import { DateRange, defaultRange } from '@/components/admin/date-range';
import { useTableState } from '@/components/admin/data-table';
import { FinanceTabs } from '@/components/admin/finance-tabs';
import { CardsSkeleton, ErrorState, PageHeader, Section, StatCard } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { api, download } from '@/lib/api';
import { cn, money, num, qs, titleCase } from '@/lib/utils';

/* eslint-disable @typescript-eslint/no-explicit-any */
export default function Finance() {
  const d = defaultRange(30);
  const t = useTableState({ from: d.from, to: d.to });
  const q = useQuery({ queryKey: ['finance', t.params], queryFn: () => api<any>(`/admin/finance/summary${qs({ from: t.get('from'), to: t.get('to') })}`), placeholderData: (p) => p });
  const pl = q.data?.pl;
  const o = q.data?.outstanding;
  const line = (label: string, v: number | undefined, opts: { neg?: boolean; total?: boolean; sub?: string } = {}) => (
    <div className={cn('flex items-baseline justify-between py-2 text-[13px]', opts.total && 'border-t font-semibold')}>
      <span className={cn(!opts.total && 'text-muted-foreground')}>{label}{opts.sub && <span className="ml-2 text-xs text-muted-foreground/70">{opts.sub}</span>}</span>
      <span className={cn('tabular', opts.neg && v ? 'text-muted-foreground' : '')}>{v === undefined ? <Skeleton className="h-4 w-20" /> : opts.neg && v ? `−${money(v)}` : money(v)}</span>
    </div>
  );
  return (
    <div className="animate-fade-in">
      <PageHeader title="Finance" description="Revenue is recognised on delivery. Refunds, discounts, courier & gateway fees, stock losses and expenses are all deducted — no shortcuts from order totals."
        actions={<><DateRange from={t.get('from')} to={t.get('to')} onChange={(r) => t.set(r)} /><Button variant="outline" size="sm" onClick={() => download(`/admin/reports/profit-loss${qs({ from: t.get('from'), to: t.get('to'), format: 'pdf' })}`).catch((e) => toast.error(e.message))}><Download /> P&L PDF</Button></>} />
      <FinanceTabs />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {!pl ? <CardsSkeleton /> : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="Net revenue" value={money(pl.netRevenue)} hint={`${num(pl.deliveredOrders)} delivered orders`} />
          <StatCard label="Gross profit" value={money(pl.grossProfit)} hint={`${(pl.grossMargin * 100).toFixed(1)}% margin`} tone="success" />
          <StatCard label="Estimated net profit" value={money(pl.netProfit)} hint={`${(pl.netMargin * 100).toFixed(1)}% net margin`} tone={pl.netProfit < 0 ? 'danger' : 'success'} />
          <StatCard label="Operating expenses" value={money(pl.operatingExpenses)} hint={<Link href="/admin/finance/expenses" className="link">View expenses</Link>} />
        </div>
      )}
      <div className="mt-5 grid gap-5 lg:grid-cols-5">
        <Section title="Profit & loss statement" className="lg:col-span-3">
          <div className="divide-y divide-border/60">
            {line('Gross sales', pl?.grossSales, { sub: pl && `${num(pl.unitsSold)} units` })}
            {line('Item discounts', pl?.itemDiscounts, { neg: true })}
            {line('Coupon discounts', pl?.couponDiscounts, { neg: true })}
            {line('Net merchandise sales', pl?.netMerchandiseSales, { total: true })}
            {line('Delivery charges billed', pl?.shippingIncome)}
            {line('Refunds processed', pl?.refunds, { neg: true, sub: pl && `${pl.refundCount} refunds` })}
            {line('Net revenue', pl?.netRevenue, { total: true })}
            {line('Cost of goods sold', pl?.cogs, { neg: true })}
            {line('Restocked returns (at cost)', pl?.restockedReturns)}
            {line('Gross profit', pl?.grossProfit, { total: true })}
            {line('Courier fees', pl?.courierFees, { neg: true, sub: pl && `${pl.shipmentsBooked} parcels` })}
            {line('Payment gateway fees', pl?.gatewayFees, { neg: true })}
            {line('Inventory losses (damage / shrinkage)', pl?.inventoryLosses, { neg: true })}
            {pl && Object.entries(pl.expenses).map(([k, v]) => <div key={k}>{line(`Expense · ${titleCase(k)}`, v as number, { neg: true })}</div>)}
            {line('Estimated net profit', pl?.netProfit, { total: true })}
          </div>
        </Section>
        <div className="space-y-5 lg:col-span-2">
          <Section title="Outstanding" description="Money not yet in your account">
            {!o ? <Skeleton className="h-40" /> : (
              <div className="space-y-3 text-[13px]">
                <Out label="COD in transit with couriers" v={o.codInTransit.amount} sub={`${o.codInTransit.count} parcels`} href="/admin/shipments?codStatus=PENDING" />
                <Out label="COD collected, awaiting settlement" v={o.codAwaitingSettlement.amount} sub={`${o.codAwaitingSettlement.count} parcels · fees ${money(o.codAwaitingSettlement.fees)}`} href="/admin/finance/cod" />
                <Out label="Online payments pending" v={o.onlinePaymentsPending.amount} sub={`${o.onlinePaymentsPending.count} orders`} href="/admin/finance/payments" />
                <Out label="Refunds to pay out" v={o.refundsPending.amount} sub={`${o.refundsPending.count} pending`} href="/admin/finance/refunds" negative />
                <Out label="Owed to suppliers" v={o.supplierPayable} href="/admin/purchasing" negative />
              </div>
            )}
          </Section>
          <Section title="Cash flow (period)" description="Not part of P&L">
            {pl ? (
              <div className="space-y-2 text-[13px]">
                <div className="flex justify-between"><span className="text-muted-foreground">Inventory received (at cost)</span><span className="tabular">{money(pl.cashflow.inventoryPurchasedAtCost)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Supplier payments</span><span className="tabular">{money(pl.cashflow.supplierPayments)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">COD settlements received</span><span className="tabular">{money(pl.cashflow.codSettlementsReceived)}</span></div>
              </div>
            ) : <Skeleton className="h-20" />}
          </Section>
        </div>
      </div>
      <Section title="Gross profit by day" className="mt-5" description="Delivered revenue minus cost of goods">
        {q.data ? <TrendChart data={q.data.series.map((s: any) => ({ date: new Date(s.bucket).toISOString().slice(0, 10), grossProfit: s.grossProfit }))} x="date" y="grossProfit" isMoney kind="bar" /> : <Skeleton className="h-60" />}
      </Section>
    </div>
  );
}

function Out({ label, v, sub, href, negative }: { label: string; v: number; sub?: string; href: string; negative?: boolean }) {
  return (
    <Link href={href} className="flex items-start justify-between gap-3 rounded-lg p-2 -mx-2 hover:bg-accent/50">
      <div><div>{label}</div>{sub && <div className="text-xs text-muted-foreground">{sub}</div>}</div>
      <span className={cn('font-medium tabular', negative && v > 0 && 'text-danger')}>{money(v)}</span>
    </Link>
  );
}
