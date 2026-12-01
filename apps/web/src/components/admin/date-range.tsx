'use client';

import { CalendarDays } from 'lucide-react';
import { Input } from '@/components/ui/primitives';
import { cn, toISODate } from '@/lib/utils';

const PRESETS = [
  { label: 'Today', days: 1 },
  { label: '7D', days: 7 },
  { label: '30D', days: 30 },
  { label: '90D', days: 90 },
  { label: '12M', days: 365 },
];

export function DateRange({ from, to, onChange, className }: { from: string; to: string; onChange: (r: { from: string; to: string }) => void; className?: string }) {
  const today = toISODate(new Date());
  const activeDays = from && to === today ? Math.round((Date.parse(today) - Date.parse(from)) / 86400000) + 1 : null;
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <div className="flex rounded-md border bg-card p-0.5 shadow-soft">
        {PRESETS.map((p) => (
          <button
            key={p.label}
            className={cn('h-7 rounded px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground', activeDays === p.days && 'bg-accent text-foreground')}
            onClick={() => onChange({ from: toISODate(new Date(Date.now() - (p.days - 1) * 86400000)), to: today })}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1.5">
        <CalendarDays className="h-4 w-4 text-muted-foreground" />
        <Input type="date" value={from} max={to || today} onChange={(e) => onChange({ from: e.target.value, to })} className="h-8 w-[136px] text-xs" aria-label="From date" />
        <span className="text-xs text-muted-foreground">–</span>
        <Input type="date" value={to} min={from} max={today} onChange={(e) => onChange({ from, to: e.target.value })} className="h-8 w-[136px] text-xs" aria-label="To date" />
      </div>
    </div>
  );
}

export function defaultRange(days = 30) {
  return { from: toISODate(new Date(Date.now() - (days - 1) * 86400000)), to: toISODate(new Date()) };
}
