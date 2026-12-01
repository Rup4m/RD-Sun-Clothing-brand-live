'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/** Shop WhatsApp number — local format for display, international (no +) for wa.me links. */
export const WHATSAPP = { display: '01307-521491', intl: '8801307521491' } as const;

export function whatsappLink(message?: string) {
  return `https://wa.me/${WHATSAPP.intl}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}

export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-5 w-5', className)} fill="currentColor" aria-hidden>
      <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.79-1.47-1.76-1.65-2.05-.17-.3-.02-.46.13-.6.13-.14.3-.35.44-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.3 1.27.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35M12.05 21.5h-.01a9.4 9.4 0 0 1-4.8-1.32l-.34-.2-3.57.94.95-3.48-.22-.36a9.38 9.38 0 0 1-1.44-5.01c0-5.2 4.23-9.42 9.43-9.42 2.52 0 4.88.98 6.66 2.76a9.36 9.36 0 0 1 2.76 6.67c0 5.2-4.23 9.42-9.42 9.42m8.02-17.44A11.27 11.27 0 0 0 12.05.75C5.8.75.72 5.83.72 12.08c0 2 .52 3.95 1.52 5.66L.62 23.25l5.65-1.48a11.3 11.3 0 0 0 5.77 1.47h.01c6.25 0 11.33-5.08 11.33-11.33 0-3.03-1.18-5.87-3.31-8.01" />
    </svg>
  );
}

/** Floating "Chat on WhatsApp" button. On product pages the message includes the product link. */
export function WhatsAppButton() {
  const pathname = usePathname();
  const [href, setHref] = useState(whatsappLink('Hi RD-Sun! I have a question.'));
  useEffect(() => {
    const onProduct = pathname.startsWith('/products/');
    setHref(whatsappLink(onProduct ? `Hi RD-Sun! I have a question about this product: ${window.location.href}` : 'Hi RD-Sun! I have a question.'));
  }, [pathname]);
  if (pathname.startsWith('/checkout')) return null; // keep checkout distraction-free
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp"
      className="group fixed bottom-5 right-5 z-40 flex h-14 items-center rounded-full bg-[#25D366] pl-4 pr-4 text-white shadow-[0_10px_30px_-8px_rgb(0_0_0/0.35)] transition-[transform,padding] hover:scale-[1.03] sm:bottom-7 sm:right-7"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      <WhatsAppIcon className="h-6 w-6" />
      <span className="hidden max-w-0 overflow-hidden whitespace-nowrap text-[12px] font-semibold uppercase tracking-[0.1em] transition-[max-width,margin] duration-300 group-hover:ml-2 group-hover:max-w-[160px] sm:inline">Chat with us</span>
    </a>
  );
}

/** Inline "ask on WhatsApp" link; the current page URL is appended after mount (avoids hydration mismatch). */
export function WhatsAppAsk({ message, className, children }: { message: string; className?: string; children: React.ReactNode }) {
  const [href, setHref] = useState(whatsappLink(message));
  useEffect(() => setHref(whatsappLink(`${message}: ${window.location.href}`)), [message]);
  return <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a>;
}
