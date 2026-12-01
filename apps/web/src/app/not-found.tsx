import Link from 'next/link';
import { LogoMark } from '@/components/brand/logo';

export default function NotFound() {
  return (
    <div className="grid min-h-[70dvh] place-items-center px-4 text-center">
      <div>
        <LogoMark className="mx-auto h-12 w-12 opacity-70" />
        <h1 className="mt-6 text-3xl font-light tracking-tight">This page has set.</h1>
        <p className="mt-2 text-sm text-muted-foreground">The page you’re looking for doesn’t exist or has moved.</p>
        <Link href="/" className="mt-6 inline-flex h-10 items-center rounded-full bg-foreground px-5 text-sm text-background">Back to RD-Sun</Link>
      </div>
    </div>
  );
}
