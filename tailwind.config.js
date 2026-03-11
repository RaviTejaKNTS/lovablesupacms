/** @type {import('tailwindcss').Config} */
export default {
  content: ['./app/**/*.{ts,tsx}', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: '#f6f7fb',
        panel: '#ffffff',
        ink: '#0f172a',
        muted: '#64748b',
        accent: '#0ea5e9',
      },
      boxShadow: {
        panel: '0 1px 2px rgba(2, 6, 23, 0.05), 0 8px 24px rgba(2, 6, 23, 0.08)',
      },
    },
  },
  plugins: [],
};
