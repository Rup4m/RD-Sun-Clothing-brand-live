import { cn } from '@/lib/utils';

/**
 * RD-Sun mark: a sun meeting the horizon. The upper half is solid light; the lower half dissolves
 * into four tapering bands — the reflection on water at golden hour. Works at 16px and on a shop sign.
 */
export function LogoMark({ className, title = 'RD-Sun' }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn('h-7 w-7', className)} role="img" aria-label={title}>
      <defs>
        <clipPath id="rdsun-disc">
          <circle cx="24" cy="24" r="20" />
        </clipPath>
      </defs>
      <g clipPath="url(#rdsun-disc)" className="fill-brand">
        <path d="M2 23 A22 22 0 0 1 46 23 Z" />
        <rect x="0" y="26" width="48" height="3.4" />
        <rect x="0" y="31.4" width="48" height="2.7" />
        <rect x="0" y="36.2" width="48" height="2" />
        <rect x="0" y="40.4" width="48" height="1.4" />
      </g>
    </svg>
  );
}

export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 text-foreground', className)}>
      <LogoMark />
      {!compact && (
        <span className="text-[15px] font-semibold leading-none tracking-[0.28em]">
          RD<span className="mx-[0.12em] text-brand">—</span>SUN
        </span>
      )}
    </span>
  );
}
