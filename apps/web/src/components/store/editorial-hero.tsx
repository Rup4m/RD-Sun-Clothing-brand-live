import Link from 'next/link';
import { cn } from '@/lib/utils';

/** Free CC0 model photography in /public/editorial (credits: docs/IMAGE_CREDITS.md). */
const ROW = ['/editorial/row-1.jpg', '/editorial/row-2.jpg', '/editorial/row-3.jpg', '/editorial/row-4.jpg', '/editorial/row-5.jpg'];
const STRIP = Array.from({ length: 8 }, (_, i) => `/editorial/strip-${i + 1}.jpg`);

/**
 * Editorial hero: a photo-booth strip scrolling top → bottom on the left, an oversized RD—SUN wordmark,
 * a staggered five-photo row (tallest in the centre) and pill CTAs resting on a dark band.
 */
export function EditorialHero({ eyebrow, line, collectionHref }: { eyebrow: string; line: string; collectionHref: string }) {
  // Staggered row: size + vertical offset per position (outer → centre → outer)
  const cells = [
    { cls: 'aspect-square mt-[12%]', hideSm: true },
    { cls: 'aspect-[3/4] mt-[5%]' },
    { cls: 'aspect-[5/8] -mt-[9%] z-10' },
    { cls: 'aspect-[3/4] mt-[5%]' },
    { cls: 'aspect-square mt-[12%]', hideSm: true },
  ];
  return (
    <section className="relative flex overflow-hidden bg-[#ECECEA] text-[#111]">
      {/* ── Photo strip (left), scrolling downward ── */}
      <div className="group relative w-[92px] shrink-0 bg-[#111] px-2.5 sm:w-[150px] sm:px-4 lg:w-[210px] lg:px-6" aria-hidden>
        <div className="absolute inset-y-0 left-2.5 right-2.5 overflow-hidden sm:left-4 sm:right-4 lg:left-6 lg:right-6">
          {/* One continuous strip holding the photos twice — translating it by exactly half loops seamlessly */}
          <div className="animate-strip-down bg-[#F2F1EC] px-2 group-hover:[animation-play-state:paused] motion-reduce:animate-none sm:px-3">
            {[...STRIP, ...STRIP].map((src, i) => (
              <div key={i} className="mb-2 overflow-hidden border border-black/80 sm:mb-3">
                <img src={src} alt="" loading={i < 3 ? 'eager' : 'lazy'} className="aspect-[3/4] w-full object-cover" />
              </div>
            ))}
          </div>
        </div>
        {/* soft fade at the ends of the strip */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-[#111] to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-[#111] to-transparent" />
      </div>

      {/* ── Main editorial area ── */}
      <div className="relative flex min-w-0 flex-1 flex-col">
        {/* Wordmark band */}
        <div className="relative border-b border-[#111]/70 px-4 pb-6 pt-8 sm:px-8 sm:pb-8 sm:pt-10 lg:px-12">
          <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-[0.22em] text-[#111]/60 sm:text-[11px]">
            <span>{eyebrow}</span>
            <span className="hidden sm:inline">Dhaka · Bangladesh</span>
          </div>
          <h1 aria-label="RD-SUN" className="mt-3 font-display text-[19vw] uppercase leading-[0.8] tracking-[-0.01em] sm:text-[15vw] lg:text-[12.5vw] 2xl:text-[13.5rem]">
            {['R', 'D', '—', 'S', 'U', 'N'].map((ch, i) => (
              <span key={i} aria-hidden className="letter-mask">
                <span className={cn('letter-rise', ch === '—' && 'text-brand')} style={{ animationDelay: `${120 + i * 70}ms` }}>{ch}</span>
              </span>
            ))}
          </h1>
          <div className="mt-3 flex flex-wrap items-end justify-between gap-x-8 gap-y-3 sm:mt-1">
            <p className="fade-soft font-serif text-[9vw] italic leading-none sm:text-[5.5vw] lg:text-[4.2vw] 2xl:text-[4.5rem]" style={{ animationDelay: '650ms' }}>wear the light</p>
            <p className="fade-soft max-w-xs text-[13px] leading-relaxed text-[#111]/70" style={{ animationDelay: '850ms' }}>{line}</p>
          </div>
        </div>

        {/* Staggered photo row */}
        <div className="relative flex flex-1 items-start justify-between gap-2.5 px-4 pb-14 sm:gap-4 sm:px-8 sm:pb-16 lg:gap-6 lg:px-12">
          {ROW.map((src, i) => (
            <div key={src} className={cn('curtain group/ph relative w-full overflow-hidden border border-[#111]/80 bg-[#d9d9d6] sm:w-[18%]', cells[i].cls, cells[i].hideSm && 'hidden sm:block')} style={{ animationDelay: `${300 + Math.abs(2 - i) * 140}ms` }}>
              <img src={src} alt="" className="h-full w-full object-cover grayscale transition-[filter,transform] duration-700 group-hover/ph:scale-[1.03] group-hover/ph:grayscale-0" />
            </div>
          ))}
        </div>

        {/* Dark band with pill CTAs */}
        <div className="relative h-9 bg-[#111] sm:h-11">
          <div className="absolute inset-x-0 top-0 flex -translate-y-1/2 justify-between gap-2 px-4 sm:px-8 lg:px-12">
            {[
              ['/shop?gender=MEN', 'Shop men', 'Men'],
              [collectionHref, 'Shop the collection', 'Collection'],
              ['/shop?gender=WOMEN', 'Shop women', 'Women'],
            ].map(([href, label, short], i) => (
              <Link
                key={href}
                href={href}
                className={cn(
                  'flex h-10 items-center justify-center rounded-full border border-[#111]/80 bg-[#F2F1EC] px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#111] transition-colors hover:bg-[#111] hover:text-white sm:h-12 sm:w-[18%] sm:min-w-[150px] sm:text-[11px]',
                  i === 1 ? 'flex-[1.4] sm:flex-none' : 'flex-1 sm:flex-none',
                )}
              >
                <span className="sm:hidden">{short}</span>
                <span className="hidden sm:inline">{label}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
