'use client';

import * as React from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Columns3, MoreHorizontal, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select, Skeleton } from '@/components/ui/primitives';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/overlay';
import { cn, num } from '@/lib/utils';
import { EmptyState, ErrorState } from './kit';

/** Table state synced to the URL (shareable, back-button friendly). */
export function useTableState(defaults: Record<string, string> = {}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const get = React.useCallback((k: string) => sp.get(k) ?? defaults[k] ?? '', [sp, defaults]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = React.useCallback(
    (patch: Record<string, string | number | null | undefined>, resetPage = true) => {
      const next = new URLSearchParams(sp.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === '' || v === defaults[k]) next.delete(k);
        else next.set(k, String(v));
      }
      if (resetPage && !('page' in patch)) next.delete('page');
      router.replace(`${pathname}${next.toString() ? `?${next}` : ''}`, { scroll: false });
    },
    [sp, router, pathname, defaults], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const params = React.useMemo(() => {
    const o: Record<string, string> = { ...defaults };
    sp.forEach((v, k) => (o[k] = v));
    return o;
  }, [sp, defaults]); // eslint-disable-line react-hooks/exhaustive-deps
  return { get, set, params, page: Number(get('page') || 1), pageSize: Number(get('pageSize') || 25) };
}

export function SearchInput({ value, onChange, placeholder = 'Search…', className }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string }) {
  const [v, setV] = React.useState(value);
  React.useEffect(() => setV(value), [value]);
  React.useEffect(() => {
    const t = setTimeout(() => v !== value && onChange(v), 300);
    return () => clearTimeout(t);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className={cn('relative w-full sm:w-64', className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="pl-8 pr-7" aria-label="Search" />
      {v && (
        <button className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => setV('')} aria-label="Clear search">
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function FilterSelect({ value, onChange, options, placeholder, className }: { value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>; placeholder: string; className?: string }) {
  return (
    <Select value={value} onChange={(e) => onChange(e.target.value)} className={cn('w-auto min-w-[140px]', className)} aria-label={placeholder}>
      <option value="">{placeholder}</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </Select>
  );
}

export interface Column<T> {
  id: string;
  header: React.ReactNode;
  cell: (row: T) => React.ReactNode;
  sortKey?: string;
  className?: string;
  headerClassName?: string;
  align?: 'right' | 'center';
  hideable?: boolean;
  defaultHidden?: boolean;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowId: (r: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  toolbar?: React.ReactNode;
  selectable?: boolean;
  bulkActions?: (ids: string[], clear: () => void) => React.ReactNode;
  pagination?: { page: number; pageCount: number; total: number; pageSize: number; onPage: (p: number) => void; onPageSize?: (s: number) => void };
  sort?: { key: string; order: 'asc' | 'desc'; onSort: (key: string, order: 'asc' | 'desc') => void };
  onRowClick?: (r: T) => void;
  rowActions?: (r: T) => Array<{ label: string; onClick: () => void; destructive?: boolean; icon?: React.ReactNode; hidden?: boolean }>;
  empty?: { title?: string; description?: React.ReactNode; action?: React.ReactNode };
  storageKey?: string;
  dense?: boolean;
}

export function DataTable<T>({ columns, rows, rowId, loading, error, onRetry, toolbar, selectable, bulkActions, pagination, sort, onRowClick, rowActions, empty, storageKey, dense }: DataTableProps<T>) {
  const [selected, setSelected] = React.useState<Set<string>>(new Set());
  const [hidden, setHidden] = React.useState<Set<string>>(() => new Set(columns.filter((c) => c.defaultHidden).map((c) => c.id)));
  React.useEffect(() => {
    if (!storageKey) return;
    const s = localStorage.getItem(`cols:${storageKey}`);
    if (s) setHidden(new Set(JSON.parse(s) as string[]));
  }, [storageKey]);
  React.useEffect(() => setSelected(new Set()), [rows]);
  const toggleCol = (id: string) => {
    const n = new Set(hidden);
    n.has(id) ? n.delete(id) : n.add(id);
    setHidden(n);
    if (storageKey) localStorage.setItem(`cols:${storageKey}`, JSON.stringify([...n]));
  };
  const visible = columns.filter((c) => !hidden.has(c.id));
  const ids = rows?.map(rowId) ?? [];
  const allSel = ids.length > 0 && ids.every((i) => selected.has(i));
  const someSel = ids.some((i) => selected.has(i));
  const clear = () => setSelected(new Set());
  const hideable = columns.filter((c) => c.hideable !== false && typeof c.header === 'string');

  return (
    <div className="surface overflow-hidden">
      {(toolbar || hideable.length > 0) && (
        <div className="flex flex-col gap-2 border-b px-3 py-2.5 sm:flex-row sm:items-center">
          <div className="flex flex-1 flex-wrap items-center gap-2">{toolbar}</div>
          {hideable.length > 3 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="self-end text-muted-foreground sm:self-auto">
                  <Columns3 /> Columns
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Visible columns</DropdownMenuLabel>
                {hideable.map((c) => (
                  <DropdownMenuCheckboxItem key={c.id} checked={!hidden.has(c.id)} onCheckedChange={() => toggleCol(c.id)} onSelect={(e) => e.preventDefault()}>
                    {c.header}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}

      {selectable && selected.size > 0 && bulkActions && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-brand-soft/50 px-3 py-2 text-[13px] animate-fade-in">
          <span className="font-medium">{selected.size} selected</span>
          <span className="text-muted-foreground">·</span>
          {bulkActions([...selected], clear)}
          <Button variant="ghost" size="xs" onClick={clear} className="ml-auto">
            Clear
          </Button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b bg-subtle/60 text-left text-xs text-muted-foreground">
              {selectable && (
                <th className="w-10 px-3 py-2.5">
                  <Checkbox aria-label="Select all" checked={allSel ? true : someSel ? 'indeterminate' : false} onCheckedChange={() => setSelected(allSel ? new Set() : new Set(ids))} />
                </th>
              )}
              {visible.map((c) => {
                const active = sort && c.sortKey && sort.key === c.sortKey;
                return (
                  <th key={c.id} className={cn('whitespace-nowrap px-3 py-2.5 font-medium', c.align === 'right' && 'text-right', c.align === 'center' && 'text-center', c.headerClassName)}>
                    {c.sortKey && sort ? (
                      <button className={cn('inline-flex items-center gap-1 hover:text-foreground', active && 'text-foreground')} onClick={() => sort.onSort(c.sortKey!, active && sort.order === 'desc' ? 'asc' : 'desc')}>
                        {c.header}
                        {active && (sort.order === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />)}
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
              {rowActions && <th className="w-10" />}
            </tr>
          </thead>
          <tbody>
            {loading && !rows
              ? Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i} className="border-b last:border-0">
                    {selectable && (
                      <td className="px-3 py-3">
                        <Skeleton className="h-4 w-4" />
                      </td>
                    )}
                    {visible.map((c, j) => (
                      <td key={c.id} className="px-3 py-3">
                        <Skeleton className={cn('h-4', j === 0 ? 'w-28' : j % 3 === 0 ? 'w-14' : 'w-20', c.align === 'right' && 'ml-auto')} />
                      </td>
                    ))}
                    {rowActions && <td />}
                  </tr>
                ))
              : rows?.map((r) => {
                  const id = rowId(r);
                  const acts = rowActions?.(r).filter((a) => !a.hidden);
                  return (
                    <tr key={id} className={cn('border-b transition-colors last:border-0 hover:bg-subtle/60', onRowClick && 'cursor-pointer', selected.has(id) && 'bg-brand-soft/30')} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                      {selectable && (
                        <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            aria-label="Select row"
                            checked={selected.has(id)}
                            onCheckedChange={() => {
                              const n = new Set(selected);
                              n.has(id) ? n.delete(id) : n.add(id);
                              setSelected(n);
                            }}
                          />
                        </td>
                      )}
                      {visible.map((c) => (
                        <td key={c.id} className={cn(dense ? 'px-3 py-2' : 'px-3 py-2.5', 'align-middle', c.align === 'right' && 'text-right tabular', c.align === 'center' && 'text-center', c.className)}>
                          {c.cell(r)}
                        </td>
                      ))}
                      {rowActions && (
                        <td className="px-2" onClick={(e) => e.stopPropagation()}>
                          {acts && acts.length > 0 && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon-sm" aria-label="Row actions">
                                  <MoreHorizontal />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent>
                                {acts.map((a) => (
                                  <DropdownMenuItem key={a.label} destructive={a.destructive} onSelect={a.onClick}>
                                    {a.icon}
                                    {a.label}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
          </tbody>
        </table>
        {error && !loading ? <ErrorState error={error} onRetry={onRetry} /> : null}
        {!loading && !error && rows && rows.length === 0 && <EmptyState title={empty?.title ?? 'No results'} description={empty?.description ?? 'Try adjusting your search or filters.'} action={empty?.action} />}
      </div>

      {pagination && rows && rows.length > 0 && (
        <div className="flex flex-col items-center justify-between gap-2 border-t px-3 py-2.5 text-xs text-muted-foreground sm:flex-row">
          <span>
            {num((pagination.page - 1) * pagination.pageSize + 1)}–{num(Math.min(pagination.page * pagination.pageSize, pagination.total))} of {num(pagination.total)}
          </span>
          <div className="flex items-center gap-2">
            {pagination.onPageSize && (
              <Select value={String(pagination.pageSize)} onChange={(e) => pagination.onPageSize!(Number(e.target.value))} className="h-8 w-[84px] text-xs" aria-label="Rows per page">
                {[25, 50, 100].map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </Select>
            )}
            <Button variant="outline" size="icon-sm" disabled={pagination.page <= 1} onClick={() => pagination.onPage(pagination.page - 1)} aria-label="Previous page">
              <ChevronLeft />
            </Button>
            <span className="min-w-[64px] text-center tabular">
              {pagination.page} / {pagination.pageCount}
            </span>
            <Button variant="outline" size="icon-sm" disabled={pagination.page >= pagination.pageCount} onClick={() => pagination.onPage(pagination.page + 1)} aria-label="Next page">
              <ChevronRight />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}
