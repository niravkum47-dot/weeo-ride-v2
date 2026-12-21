/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        uber: {
          black: '#000000',
          white: '#FFFFFF',
          grey: '#F3F3F3',
          dark: '#111111',
        },
        lime: {
          DEFAULT: '#C6E000',
          hover: '#B5CD00',
          soft: '#F4F9CC',
        },
        sos: {
          DEFAULT: '#E11D48',
          hover: '#BE123C',
          soft: '#FFE4E6',
        },
        // Keep clean aliases so any shared modal classes map smoothly to Uber x Ola palette
        cream: '#F3F3F3',
        coral: {
          DEFAULT: '#E11D48',
          hover: '#BE123C',
          soft: '#FFE4E6',
        },
        electric: {
          DEFAULT: '#000000',
          hover: '#1F2937',
          soft: '#F3F3F3',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 8px 28px rgba(0, 0, 0, 0.08)',
        card: '0 2px 12px rgba(0, 0, 0, 0.05)',
        float: '0 -8px 32px rgba(0, 0, 0, 0.12)',
      },
      borderRadius: {
        '2xl': '16px',
        '3xl': '24px',
      },
    },
  },
  plugins: [],
};
