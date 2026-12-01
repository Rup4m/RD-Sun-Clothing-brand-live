import { LogoMark } from '@/components/brand/logo';

export const metadata = { title: 'About' };

export default function About() {
  return (
    <div className="container max-w-3xl py-16">
      <LogoMark className="h-10 w-10" />
      <h1 className="mt-6 text-4xl font-light tracking-tight">Wear the light.</h1>
      <div className="mt-8 space-y-5 text-[15px] leading-relaxed text-muted-foreground">
        <p>RD-Sun began with a simple idea: everyday clothes should feel considered. Good fabric, honest construction and cuts that work in the Bangladeshi climate — without the noise.</p>
        <p>Our mark is the sun meeting the horizon, the quiet hour when the light is warmest. That is how we want our clothes to feel: calm, warm and made to last beyond a season.</p>
        <p>Every piece is designed, cut and finished in Bangladesh. We keep our collections small so we can get the details right, and we stand behind them with simple returns and exchanges.</p>
      </div>
    </div>
  );
}
