import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/ui/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        swimlane: {
          a: { light: '#dbeafe', DEFAULT: '#3b82f6', dark: '#1d4ed8' },
          b: { light: '#fef3c7', DEFAULT: '#f59e0b', dark: '#b45309' },
          c: { light: '#d1fae5', DEFAULT: '#10b981', dark: '#047857' },
          d: { light: '#fed7aa', DEFAULT: '#f97316', dark: '#c2410c' },
        },
      },
    },
  },
  plugins: [],
} satisfies Config;
