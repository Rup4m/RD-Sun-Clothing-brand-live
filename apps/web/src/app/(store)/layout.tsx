import { Suspense } from 'react';
import { StoreFooter, StoreHeader } from '@/components/store/chrome';
import { WhatsAppButton } from '@/components/store/whatsapp';
import { PageTransition, ScrollReveal } from '@/components/motion';

export default function StoreLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <StoreHeader />
      <main className="flex-1">
        <PageTransition>
          <Suspense>{children}</Suspense>
        </PageTransition>
      </main>
      <StoreFooter />
      <WhatsAppButton />
      <ScrollReveal />
    </div>
  );
}
