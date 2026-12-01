'use client';

import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ThemeProvider } from 'next-themes';
import { Toaster, toast } from 'sonner';
import { useState } from 'react';
import { ApiError, errorMessage } from '@/lib/api';
import { TooltipProvider } from '@/components/ui/tooltip';
import { RouteProgress } from '@/components/motion';

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            refetchOnWindowFocus: false,
            retry: (count, e) => !(e instanceof ApiError && e.status < 500) && count < 2,
          },
        },
        mutationCache: new MutationCache({
          onError: (e, _v, _c, m) => {
            if (!m.options.onError) toast.error(errorMessage(e));
          },
        }),
      }),
  );
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={client}>
        <RouteProgress />
        <TooltipProvider delayDuration={250}>{children}</TooltipProvider>
        <Toaster position="top-center" closeButton toastOptions={{ classNames: { toast: '!bg-foreground !text-background !border-0 !shadow-float !rounded-none !text-[13px]' } }} />
      </QueryClientProvider>
    </ThemeProvider>
  );
}
