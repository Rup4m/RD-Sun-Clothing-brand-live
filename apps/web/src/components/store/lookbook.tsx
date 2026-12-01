'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { cn } from '@/lib/utils';

const LOOKS = [
  ...Array.from({ length: 5 }, (_, i) => `/editorial/row-${i + 1}.jpg`),
  ...Array.from({ length: 8 }, (_, i) => `/editorial/strip-${i + 1}.jpg`),
];

/** Horizontal, swipeable lookbook of editorial photography with numbered frames. */
export function Lookbook() {
  const track = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(0);
  const step = (dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: 'smooth' });
  };
  return (
    <section className="mt-24 overflow-hidden bg-[#111] py-16 text-white sm:mt-32 sm:py-24">
      <div className="container flex items-end justify-between gap-6" data-reveal>
        <div>
          <div className="text-[11px] font-medium uppercase tracking-[0.2em] text-white/50">Lookbook</div>
          <h2 className="mt-3 font-display text-6xl uppercase leading-[0.85] sm:text-8xl">
            The edit <span className="font-serif text-[0.7em] normal-case italic text-brand">vol. 01</span>
          </h2>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          <span className="mr-3 text-[12px] tabular text-white/50">{String(pos + 1).padStart(2, '0')} / {String(LOOKS.length).padStart(2, '0')}</span>
          {([-1, 1] as const).map((d) => (
            <button key={d} onClick={() => step(d)} aria-label={d < 0 ? 'Previous looks' : 'Next looks'} className="grid h-12 w-12 place-items-center rounded-full border border-white/30 transition-colors hover:border-white hover:bg-white hover:text-[#111]">
              {d < 0 ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
            </button>
          ))}
        </div>
      </div>
      <div
        ref={track}
        onScroll={(e) => { const el = e.currentTarget; const card = el.firstElementChild as HTMLElement | null; if (card) setPos(Math.min(LOOKS.length - 1, Math.round(el.scrollLeft / (card.offsetWidth + 16)))); }}
        className="no-scrollbar mt-12 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 sm:px-6 lg:px-10"
      >
        {LOOKS.map((src, i) => (
          <figure key={src} className={cn('group relative shrink-0 snap-start overflow-hidden', i % 3 === 1 ? 'w-[72vw] sm:w-[34vw] lg:w-[26vw]' : 'w-[62vw] sm:w-[28vw] lg:w-[21vw]')}>
            <div className={cn('overflow-hidden bg-white/5', i % 3 === 1 ? 'aspect-[3/4]' : 'aspect-[4/5]')}>
              <img src={src} alt="" loading="lazy" className="h-full w-full object-cover grayscale-[35%] transition-[transform,filter] duration-700 group-hover:scale-[1.04] group-hover:grayscale-0" />
            </div>
            <figcaption className="mt-3 flex items-baseline justify-between text-[11px] uppercase tracking-[0.16em] text-white/60">
              <span><span className="font-display text-2xl tracking-normal text-white">{String(i + 1).padStart(2, '0')}</span> &nbsp;Look</span>
              <span className="opacity-0 transition-opacity group-hover:opacity-100">RD—SUN</span>
            </figcaption>
          </figure>
        ))}
        <Link href="/new-arrivals" className="group flex w-[62vw] shrink-0 snap-start flex-col justify-between border border-white/20 p-6 transition-colors hover:bg-white hover:text-[#111] sm:w-[28vw] lg:w-[21vw]">
          <span className="text-[11px] uppercase tracking-[0.2em] opacity-60">Shop the edit</span>
          <span className="font-display text-5xl uppercase leading-[0.9]">New<br />arrivals</span>
          <ArrowRight className="h-6 w-6 transition-transform group-hover:translate-x-2" />
        </Link>
      </div>
    </section>
  );
}

/** Giant outlined category names gliding past; hover fills a word. */
export function CategoryTicker({ categories }: { categories: Array<{ id: string; name: string; slug: string }> }) {
  if (!categories.length) return null;
  const items = [...categories, ...categories];
  return (
    <section className="mt-24 overflow-hidden border-y py-6 sm:mt-32 sm:py-8" aria-label="Shop categories">
      <div className="flex w-max animate-marquee items-center gap-10 whitespace-nowrap hover:[animation-play-state:paused] motion-reduce:animate-none sm:gap-14">
        {items.map((c, i) => (
          <Link key={`${c.id}-${i}`} href={`/categories/${c.slug}`} tabIndex={i >= categories.length ? -1 : undefined} className="group flex items-center gap-10 sm:gap-14">
            <span className="font-display text-6xl uppercase leading-none text-transparent transition-colors duration-300 [-webkit-text-stroke:1.5px_hsl(var(--foreground))] group-hover:text-foreground sm:text-8xl lg:text-9xl">{c.name}</span>
            <span aria-hidden className="h-3 w-3 rotate-45 bg-brand sm:h-4 sm:w-4" />
          </Link>
        ))}
      </div>
    </section>
  );
}
