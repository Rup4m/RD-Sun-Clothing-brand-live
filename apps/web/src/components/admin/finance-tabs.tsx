'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { canAny, useMe } from '@/lib/auth';
import { cn } from '@/lib/utils';

const TABS = [
  { href: '/admin/finance', label: 'Profit & loss', perms: ['finance.read'] },
  { href: '/admin/finance/expenses', label: 'Expenses', perms: ['finance.read', 'expenses.manage'] },
  { href: '/admin/finance/payments', label: 'Payments', perms: ['payments.read'] },
  { href: '/admin/finance/cod', label: 'COD settlement', perms: ['cod.manage'] },
  { href: '/admin/finance/refunds', label: 'Refunds', perms: ['payments.read', 'refunds.manage'] },
];

export function FinanceTabs() {
  const p = usePathname();
  const { data: me } = useMe();
  return (
    <div className="mb-5 flex gap-1 overflow-x-auto border-b no-scrollbar">
      {TABS.filter((t) => canAny(me, ...t.perms)).map((t) => {
        const on = t.href === '/admin/finance' ? p === t.href : p.startsWith(t.href);
        return <Link key={t.href} href={t.href} className={cn('-mb-px shrink-0 border-b-2 px-3 pb-2.5 pt-1 text-[13px]', on ? 'border-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground')}>{t.label}</Link>;
      })}
    </div>
  );
}
