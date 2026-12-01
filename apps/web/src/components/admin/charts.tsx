'use client';

import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { compact, money, num } from '@/lib/utils';

const AXIS = { fontSize: 11, fill: 'hsl(var(--muted-foreground))' };

function Tip({ active, payload, label, format }: { active?: boolean; payload?: Array<{ value: number; name: string }>; label?: string; format: (v: number) => string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="glass-strong rounded-lg border px-3 py-2 text-xs shadow-float">
      <div className="mb-0.5 text-muted-foreground">{label}</div>
      <div className="font-semibold tabular text-foreground">{format(payload[0].value)}</div>
    </div>
  );
}

/** Single-series trend (one hue, no legend needed — the card title names the series). */
export function TrendChart({ data, x, y, isMoney, height = 240, kind = 'area' }: { data: Array<Record<string, unknown>>; x: string; y: string; isMoney?: boolean; height?: number; kind?: 'area' | 'bar' }) {
  const fmt = (v: number) => (isMoney ? money(v) : num(v));
  const tick = (v: string) => (v.length === 10 ? new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : v.length === 7 ? new Date(v + '-01').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) : v);
  return (
    <div style={{ height }} role="img" aria-label={`${y} by ${x}`}>
      <ResponsiveContainer>
        {kind === 'area' ? (
          <AreaChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
            <defs>
              <linearGradient id="rdArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--brand))" stopOpacity={0.22} />
                <stop offset="100%" stopColor="hsl(var(--brand))" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="2 4" />
            <XAxis dataKey={x} tickFormatter={tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis tickFormatter={(v) => compact(v)} tick={AXIS} tickLine={false} axisLine={false} width={44} />
            <Tooltip content={<Tip format={fmt} />} cursor={{ stroke: 'hsl(var(--muted-foreground))', strokeDasharray: '3 3' }} labelFormatter={tick} />
            <Area type="monotone" dataKey={y} stroke="hsl(var(--brand))" strokeWidth={2} fill="url(#rdArea)" activeDot={{ r: 4, strokeWidth: 2, stroke: 'hsl(var(--card))' }} />
          </AreaChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 8, left: -8, bottom: 0 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="2 4" />
            <XAxis dataKey={x} tickFormatter={tick} tick={AXIS} tickLine={false} axisLine={false} minTickGap={16} />
            <YAxis tickFormatter={(v) => compact(v)} tick={AXIS} tickLine={false} axisLine={false} width={44} />
            <Tooltip content={<Tip format={fmt} />} cursor={{ fill: 'hsl(var(--accent))' }} />
            <Bar dataKey={y} fill="hsl(var(--brand))" radius={[4, 4, 0, 0]} maxBarSize={28} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

/** Ranked horizontal bars as plain HTML — readable, accessible, label + value always visible. */
export function BarList({ rows, format = (v) => num(v) }: { rows: Array<{ label: string; value: number; sub?: string }>; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">No data for this period.</p>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r) => (
        <li key={r.label} className="group" title={`${r.label}: ${format(r.value)}`}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-[13px]">
            <span className="truncate">{r.label}</span>
            <span className="shrink-0 tabular text-muted-foreground">
              {format(r.value)}
              {r.sub && <span className="ml-1.5 text-xs">{r.sub}</span>}
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-brand/80 transition-all group-hover:bg-brand" style={{ width: `${(r.value / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
