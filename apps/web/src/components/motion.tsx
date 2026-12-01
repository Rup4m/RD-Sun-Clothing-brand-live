'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';

/**
 * Thin progress bar at the top of the window while the next page loads.
 * Starts on any internal link click, completes when the URL actually changes.
 */
function RouteProgressInner() {
  const pathname = usePathname();
  const search = useSearchParams();
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest('a');
      if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      setState('loading');
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  useEffect(() => {
    setState((s) => (s === 'loading' ? 'done' : s));
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState('idle'), 450);
  }, [pathname, search]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2px]">
      <div
        className="h-full origin-left bg-brand transition-[transform,opacity] ease-out"
        style={{
          transform: state === 'loading' ? 'scaleX(0.8)' : state === 'done' ? 'scaleX(1)' : 'scaleX(0)',
          opacity: state === 'idle' ? 0 : 1,
          transitionDuration: state === 'loading' ? '8s' : state === 'done' ? '300ms' : '200ms',
        }}
      />
    </div>
  );
}

export function RouteProgress() {
  return <Suspense><RouteProgressInner /></Suspense>;
}

/**
 * Scroll reveal: elements with [data-reveal] fade/slide in when they enter the viewport.
 * Content is only hidden once this script runs (html.reveal-ready), so nothing disappears without JS.
 * Elements added later (client-loaded product grids) are picked up via MutationObserver.
 */
export function ScrollReveal() {
  const pathname = usePathname();
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const root = document.documentElement;
    root.classList.add('reveal-ready');
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('is-revealed');
            io.unobserve(e.target);
          }
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    const watch = (el: Element) => { if (!el.classList.contains('is-revealed')) io.observe(el); };
    document.querySelectorAll('[data-reveal]').forEach(watch);
    const mo = new MutationObserver((muts) => {
      for (const m of muts) m.addedNodes.forEach((n) => {
        if (!(n instanceof Element)) return;
        if (n.matches('[data-reveal]')) watch(n);
        n.querySelectorAll?.('[data-reveal]').forEach(watch);
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { io.disconnect(); mo.disconnect(); };
  }, [pathname]);
  return null;
}

/**
 * Page enter transition: replays a short fade/slide whenever the route changes.
 * Restarts the CSS animation in place (no re-mount), so the router tree is untouched.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove('page-in');
    void el.offsetWidth; // force reflow so the animation restarts
    el.classList.add('page-in');
  }, [pathname]);
  return <div ref={ref} className="page-in">{children}</div>;
}
