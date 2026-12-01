'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { ErrorState, PageHeader } from '@/components/admin/kit';
import { Skeleton } from '@/components/ui/primitives';
import { api } from '@/lib/api';

export default function Reports() {
  const q = useQuery({ queryKey: ['report-list'], queryFn: () => api<Array<{ key: string; title: string; group: string; description: string }>>('/admin/reports') });
  const groups = [...new Set(q.data?.map((r) => r.group) ?? [])];
  return (
    <div className="animate-fade-in">
      <PageHeader title="Reports" description="Every report supports date filtering and export to Excel, CSV and PDF." />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {q.isLoading && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 9 }).map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>}
      <div className="space-y-8">
        {groups.map((g) => (
          <div key={g}>
            <h2 className="eyebrow mb-3">{g}</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {q.data!.filter((r) => r.group === g).map((r) => (
                <Link key={r.key} href={`/admin/reports/${r.key}`} className="surface group flex items-start justify-between gap-3 p-4 transition-colors hover:border-foreground/20">
                  <div><div className="text-[13.5px] font-medium">{r.title}</div><div className="mt-1 text-xs text-muted-foreground">{r.description}</div></div>
                  <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
