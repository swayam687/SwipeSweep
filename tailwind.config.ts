import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    // Ryan's Rule 2: one spacing scale, base 4, defining only 2 (8px), 3 (12px), 4 (16px), 6 (24px), 8 (32px)
    // plus '0' for zero resets (inset-0, p-0, gap-0).
    spacing: {
      '0': '0px',
      '2': '8px',
      '3': '12px',
      '4': '16px',
      '6': '24px',
      '8': '32px',
    },
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      // Named semantic spacing aliases mapped strictly to the 8px grid
      spacing: {
        tight: '8px',
        base: '16px',
        section: '32px',
      },
    },
  },
  plugins: [],
};

export default config;
