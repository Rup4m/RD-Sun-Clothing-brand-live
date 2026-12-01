'use client';

import * as React from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, ChevronRight, Inbox, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Skeleton, Tone } from '@/components/ui/primitives';
import { cn, money, titleCase } from '@/lib/utils';
import { errorMessage } from '@/lib/api';

export function PageHeader({ title, description, actions, back, eyebrow }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; back?: { href: string; label: string }; eyebrow?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronRight className="h-3 w-3 rotate-180" /> {back.label}
          </Link>
        )}
        {eyebrow && <div className="eyebrow mb-1">{eyebrow}</div>}
        <h1 className="truncate text-xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, icon: Icon, trend, href, loading, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; trend?: number; href?: string; loading?: boolean; tone?: 'warning' | 'danger' | 'success' }) {
  const body = (
    <div className={cn('surface group h-full p-4 transition-colors', href && 'hover:border-foreground/15')}>
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] text-muted-foreground">{label}</span>
        {Icon && <Icon className={cn('h-4 w-4 text-muted-foreground/70', tone === 'warning' && 'text-warning', tone === 'danger' && 'text-danger', tone === 'success' && 'text-success')} />}
      </div>
      {loading ? <Skeleton className="mt-3 h-7 w-24" /> : <div className="mt-2 text-[22px] font-semibold tracking-tight tabular">{value}</div>}
      {(hint || trend !== undefined) && !loading && (
        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          {trend !== undefined && (
            <span className={cn('inline-flex items-center', trend >= 0 ? 'text-success' : 'text-danger')}>
              {trend >= 0 ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
              {Math.abs(trend).toFixed(1)}%
            </span>
          )}
          {hint}
        </div>
      )}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

export function EmptyState({ title = 'Nothing here yet', description, action, icon: Icon = Inbox, className }: { title?: string; description?: React.ReactNode; action?: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <div className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-muted">
        <Icon className="h-5 w-5 text-muted-foreground" />
      </div>
      <p className="text-sm font-medium">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-12 text-center', className)}>
      <div className="mb-3 grid h-11 w-11 place-items-center rounded-full bg-danger-soft">
        <AlertTriangle className="h-5 w-5 text-danger" />
      </div>
      <p className="text-sm font-medium">Couldn’t load this</p>
      <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{errorMessage(error)}</p>
      {onRetry && (
        <Button variant="outline" size="sm" className="mt-4" onClick={onRetry}>
          <RotateCw /> Retry
        </Button>
      )}
    </div>
  );
}

/** Layout-matching skeletons */
export function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-3 w-24" />
        <Skeleton className="h-7 w-64" />
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Skeleton className="h-56 rounded-xl" />
          <Skeleton className="h-40 rounded-xl" />
        </div>
        <div className="space-y-5">
          <Skeleton className="h-44 rounded-xl" />
          <Skeleton className="h-32 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export function CardsSkeleton({ n = 4 }: { n?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: n }).map((_, i) => (
        <div key={i} className="surface p-4">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="mt-3 h-7 w-24" />
          <Skeleton className="mt-2 h-3 w-16" />
        </div>
      ))}
    </div>
  );
}

// ─── Status badges (one mapping for the whole app) ───
const STATUS_TONE: Record<string, Tone> = {
  PENDING: 'warning', CONFIRMED: 'info', PROCESSING: 'info', PICKING: 'info', PACKING: 'info', READY_FOR_PICKUP: 'brand',
  SHIPPED: 'brand', IN_TRANSIT: 'brand', OUT_FOR_DELIVERY: 'brand', DELIVERED: 'success', ON_HOLD: 'neutral',
  CANCELLED: 'neutral', DELIVERY_FAILED: 'danger', RETURNED: 'danger', PARTIALLY_RETURNED: 'warning', REFUNDED: 'neutral',
  UNPAID: 'neutral', PAID: 'success', PARTIALLY_PAID: 'warning', FAILED: 'danger', PARTIALLY_REFUNDED: 'warning',
  INITIATED: 'neutral', SUCCEEDED: 'success', EXPIRED: 'neutral',
  DRAFT: 'neutral', BOOKING: 'info', BOOKED: 'info', BOOKING_FAILED: 'danger', PICKED_UP: 'brand', PARTIAL_DELIVERED: 'warning', RETURNING: 'warning',
  NOT_APPLICABLE: 'neutral', COLLECTED: 'warning', SETTLED: 'success',
  ACTIVE: 'success', ARCHIVED: 'neutral', SUSPENDED: 'danger', INVITED: 'info',
  REQUESTED: 'warning', APPROVED: 'info', REJECTED: 'neutral', PICKUP_SCHEDULED: 'info', RECEIVED: 'brand', INSPECTED: 'brand', COMPLETED: 'success',
  SELLABLE: 'success', DAMAGED: 'danger',
  OPEN: 'warning', IN_PROGRESS: 'info', RESOLVED: 'success', APPLIED: 'success',
  ORDERED: 'info', PARTIALLY_RECEIVED: 'warning', CLOSED: 'neutral',
  PROCESSED: 'success', DISCREPANCY: 'danger',
  in: 'success', low: 'warning', out: 'danger',
};
const LABEL: Record<string, string> = { READY_FOR_PICKUP: 'Ready for pickup', COD: 'COD', in: 'In stock', low: 'Low stock', out: 'Out of stock', NOT_APPLICABLE: 'N/A' };

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge tone={STATUS_TONE[status] ?? 'neutral'} dot className={className}>
      {LABEL[status] ?? titleCase(status)}
    </Badge>
  );
}

export function Money({ value, className, decimals, muted }: { value: number | string | null | undefined; className?: string; decimals?: boolean; muted?: boolean }) {
  return <span className={cn('tabular', muted && 'text-muted-foreground', className)}>{money(value, { decimals })}</span>;
}

export function Section({ title, description, action, children, className, bodyClassName }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <section className={cn('surface', className)}>
      <div className="flex items-start justify-between gap-3 border-b px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Timeline({ items }: { items: Array<{ id: string; title: React.ReactNode; meta?: React.ReactNode; body?: React.ReactNode; tone?: 'brand' | 'muted' | 'danger' }> }) {
  return (
    <ol className="relative space-y-4 border-l border-border pl-5">
      {items.map((it) => (
        <li key={it.id} className="relative">
          <span className={cn('absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-card', it.tone === 'danger' ? 'bg-danger' : it.tone === 'muted' ? 'bg-muted-foreground/40' : 'bg-brand')} />
          <div className="text-[13px] font-medium">{it.title}</div>
          {it.meta && <div className="text-xs text-muted-foreground">{it.meta}</div>}
          {it.body && <div className="mt-1 text-[13px] text-muted-foreground">{it.body}</div>}
        </li>
      ))}
    </ol>
  );
}
