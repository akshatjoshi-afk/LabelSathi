/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        serif: [
          '"Noto Serif"',
          '"Noto Serif Devanagari"',
          "serif",
        ],
        sans: [
          '"Noto Sans"',
          '"Noto Sans Devanagari"',
          "sans-serif",
        ],
      },
      colors: {
        sand: "var(--bg)",
        surface: "var(--surface)",
        "ink-border": "var(--border)",
        ink: "var(--text)",
        muted: "var(--muted)",
        "brand-deep": "var(--brand-deep)",
        primary: "var(--primary)",
        "primary-hover": "var(--primary-hover)",
        tint: "var(--tint)",
        "on-tint": "var(--on-tint)",
      },
      keyframes: {
        "fade-in": {
          "0%": { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "fade-in": "fade-in 200ms ease-out",
      },
    },
  },
  plugins: [],
};
