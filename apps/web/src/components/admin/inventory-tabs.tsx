'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';

const TABS = [
  { href: '/admin/inventory', label: 'Stock' },
  { href: '/admin/inventory/movements', label: 'Ledger' },
  { href: '/admin/inventory/transfers', label: 'Transfers' },
  { href: '/admin/inventory/audits', label: 'Stock counts' },
  { href: '/admin/inventory/labels', label: 'Labels' },
];

export function InventoryTabs() {
  const p = usePathname();
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b no-scrollbar">
      {TABS.map((t) => {
        const on = t.href === '/admin/inventory' ? p === t.href : p.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} className={cn('-mb-px shrink-0 border-b-2 px-3 pb-2.5 pt-1 text-[13px] transition-colors', on ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            {t.label}
          </Link>
        );
      })}
    </div>
  );
}
