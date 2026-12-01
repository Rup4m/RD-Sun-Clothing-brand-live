import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

const c = (v: string) => `hsl(var(--${v}) / <alpha-value>)`;

export default {
  darkMode: 'class',
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    container: { center: true, padding: { DEFAULT: '1rem', sm: '1.5rem', lg: '2.5rem' }, screens: { '2xl': '1600px' } },
    extend: {
      colors: {
        border: c('border'),
        input: c('input'),
        ring: c('ring'),
        background: c('background'),
        foreground: c('foreground'),
        subtle: c('subtle'),
        card: { DEFAULT: c('card'), foreground: c('card-foreground') },
        primary: { DEFAULT: c('primary'), foreground: c('primary-foreground') },
        muted: { DEFAULT: c('muted'), foreground: c('muted-foreground') },
        accent: { DEFAULT: c('accent'), foreground: c('accent-foreground') },
        brand: { DEFAULT: c('brand'), soft: c('brand-soft'), foreground: c('brand-foreground') },
        success: { DEFAULT: c('success'), soft: c('success-soft') },
        warning: { DEFAULT: c('warning'), soft: c('warning-soft') },
        danger: { DEFAULT: c('danger'), soft: c('danger-soft') },
        info: { DEFAULT: c('info'), soft: c('info-soft') },
        popover: { DEFAULT: c('popover'), foreground: c('popover-foreground') },
      },
      fontFamily: {
        sans: ['var(--font-inter)', 'Helvetica Neue', 'Helvetica', 'Arial', 'system-ui', 'sans-serif'],
        mono: ['var(--font-geist-mono)', 'ui-monospace', 'monospace'],
        display: ['var(--font-anton)', 'Impact', 'Haettenschweiler', 'sans-serif'],
        serif: ['var(--font-serif)', 'Georgia', 'serif'],
      },
      borderRadius: { lg: '0.375rem', md: '0.25rem', sm: '0.125rem', xl: '0.5rem', '2xl': '0.625rem' },
      boxShadow: {
        soft: '0 1px 2px 0 rgb(0 0 0 / 0.04), 0 1px 3px 0 rgb(0 0 0 / 0.03)',
        float: '0 8px 30px -12px rgb(0 0 0 / 0.18)',
      },
      keyframes: {
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'fade-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'none' } },
        'fade-up': { from: { opacity: '0', transform: 'translateY(16px)' }, to: { opacity: '1', transform: 'none' } },
        'slow-zoom': { from: { transform: 'scale(1.06)' }, to: { transform: 'scale(1)' } },
        marquee: { from: { transform: 'translateX(0)' }, to: { transform: 'translateX(-50%)' } },
        'strip-down': { from: { transform: 'translateY(-50%)' }, to: { transform: 'translateY(0)' } },
      },
      animation: { shimmer: 'shimmer 1.6s infinite', 'fade-in': 'fade-in .25s ease-out both', 'fade-up': 'fade-up .7s cubic-bezier(.2,.7,.2,1) both', 'slow-zoom': 'slow-zoom 2.4s cubic-bezier(.2,.7,.2,1) both', marquee: 'marquee 40s linear infinite', 'strip-down': 'strip-down 38s linear infinite' },
    },
  },
  plugins: [animate],
} satisfies Config;
