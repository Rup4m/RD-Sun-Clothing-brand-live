'use client';

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="grid min-h-[60dvh] place-items-center px-4 text-center">
      <div>
        <h1 className="text-2xl font-light">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted-foreground">Please try again. If it keeps happening, contact support.</p>
        <button onClick={reset} className="mt-6 inline-flex h-10 items-center rounded-full border px-5 text-sm">Try again</button>
      </div>
    </div>
  );
}
