const v = (name) => `rgb(var(--${name}) / <alpha-value>)`

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        canvas: v('canvas'), surface: v('surface'), sunken: v('sunken'), raised: v('raised'),
        ink: v('ink'), muted: v('muted'), faint: v('faint'), line: v('line'),
        brand: { DEFAULT: v('brand'), soft: v('brand-soft'), ink: v('brand-ink'), on: v('brand-on') },
        sun: { DEFAULT: v('sun'), soft: v('sun-soft'), ink: v('sun-ink') },
        danger: { DEFAULT: v('danger'), soft: v('danger-soft'), ink: v('danger-ink') },
        info: { DEFAULT: v('info'), soft: v('info-soft'), ink: v('info-ink') },
        violet: { DEFAULT: v('violet'), soft: v('violet-soft'), ink: v('violet-ink') },
        side: { DEFAULT: v('side'), hover: v('side-hover'), ink: v('side-ink'), muted: v('side-muted'), line: v('side-line') },
      },
      fontFamily: {
        sans: ['"Hanken Grotesk Variable"', 'system-ui', 'sans-serif'],
        display: ['"Bricolage Grotesque Variable"', '"Hanken Grotesk Variable"', 'system-ui', 'sans-serif'],
      },
      fontSize: { '2xs': ['0.6875rem', '1rem'], xs: ['0.75rem', '1.05rem'], sm: ['0.84375rem', '1.25rem'], base: ['0.9375rem', '1.45rem'] },
      boxShadow: {
        card: '0 1px 2px rgb(var(--shadow) / .05)',
        pop: '0 2px 6px rgb(var(--shadow) / .08), 0 16px 40px -8px rgb(var(--shadow) / .22)',
        lift: '0 8px 24px -4px rgb(var(--shadow) / .28)',
      },
      keyframes: {
        rise: { from: { opacity: 0, transform: 'translateY(6px)' }, to: { opacity: 1, transform: 'none' } },
        fade: { from: { opacity: 0 }, to: { opacity: 1 } },
        slide: { from: { transform: 'translateX(24px)', opacity: 0 }, to: { transform: 'none', opacity: 1 } },
        sheet: { from: { transform: 'translateY(100%)' }, to: { transform: 'none' } },
        tick: { from: { strokeDashoffset: 18 }, to: { strokeDashoffset: 0 } },
      },
      animation: {
        rise: 'rise .18s ease-out', fade: 'fade .15s ease-out', slide: 'slide .18s ease-out',
        sheet: 'sheet .24s cubic-bezier(.2,.8,.2,1)', tick: 'tick .22s ease-out forwards',
      },
    },
  },
  plugins: [],
}
