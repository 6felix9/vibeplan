import type { Config } from "tailwindcss"
import tailwindcssAnimate from "tailwindcss-animate"

const config = {
  darkMode: ["class"],
  // Touch screens keep :hover after a tap, which would leave cards lifted.
  future: { hoverOnlyWhenSupported: true },
  content: [
    './pages/**/*.{ts,tsx}',
    './components/**/*.{ts,tsx}',
    './app/**/*.{ts,tsx}',
    './src/**/*.{ts,tsx}',
	],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: {
        "2xl": "1400px",
      },
    },
    extend: {
      colors: {
        // One accent: `primary` is for actions, prices and selected states. Text is `foreground`.
        border: "hsl(350 35% 91%)",
        input: "hsl(350 35% 91%)",
        ring: "#d72d2d",
        background: "#fffcfc",
        foreground: "hsl(220 60% 15%)", // navy ink
        primary: {
          DEFAULT: "#d72d2d",
          dark: "#b82020", // hover, and small text on a tinted background
          foreground: "hsl(0 0% 100%)",
        },
        secondary: {
          DEFAULT: "hsl(350 60% 96.5%)",
          foreground: "hsl(220 60% 15%)",
        },
        destructive: {
          DEFAULT: "#b82020",
          foreground: "hsl(0 0% 100%)",
        },
        muted: {
          DEFAULT: "hsl(350 45% 95.5%)",
          foreground: "hsl(220 16% 42%)",
        },
        accent: {
          DEFAULT: "hsl(350 60% 96.5%)",
          foreground: "hsl(220 60% 15%)",
        },
        popover: {
          DEFAULT: "hsl(0 0% 100%)",
          foreground: "hsl(220 60% 15%)",
        },
        card: {
          DEFAULT: "hsl(0 0% 100%)",
          foreground: "hsl(220 60% 15%)",
        },
      },
      boxShadow: {
        card: "0 1px 2px rgba(93,28,28,0.05), 0 8px 24px -8px rgba(93,28,28,0.12)",
        "card-hover": "0 2px 4px rgba(93,28,28,0.05), 0 20px 40px -12px rgba(93,28,28,0.22)",
      },
      transitionTimingFunction: {
        smooth: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      backgroundImage: {
        'gradient-accent': 'linear-gradient(135deg, #ec4899 0%, #a855f7 50%, #10b981 100%)',
        'gradient-accent-hover': 'linear-gradient(135deg, #db2777 0%, #9333ea 50%, #059669 100%)',
      },
      borderRadius: {
        lg: "0.5rem",
        md: "calc(0.5rem - 2px)",
        sm: "calc(0.5rem - 4px)",
      },
      fontFamily: {
        sans: ['var(--font-instrument-sans)', 'system-ui', 'sans-serif'],
        serif: ['var(--font-instrument-serif)', 'serif'],
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [tailwindcssAnimate],
} satisfies Config

export default config
