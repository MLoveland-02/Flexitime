import type { Config } from "tailwindcss";

const withVar = (v: string) => `rgb(var(${v}) / <alpha-value>)`;

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      colors: {
        bg: withVar("--bg"),
        surface: withVar("--surface"),
        hairline: withVar("--border"),
        muted: withVar("--muted"),
        fg: withVar("--fg"),
        brand: {
          DEFAULT: withVar("--brand"),
          fg: withVar("--brand-fg"),
          strong: withVar("--brand-strong"),
          weak: withVar("--brand-weak"),
        },
        accent: {
          DEFAULT: withVar("--accent"),
          strong: withVar("--accent-strong"),
          fg: withVar("--accent-fg"),
        },
        success: { DEFAULT: withVar("--success"), weak: withVar("--success-weak") },
        warn: { DEFAULT: withVar("--warn"), weak: withVar("--warn-weak") },
        danger: { DEFAULT: withVar("--danger"), weak: withVar("--danger-weak") },
      },
      borderRadius: {
        xl: "var(--radius)",
      },
      boxShadow: {
        card: "0 1px 2px rgb(16 24 40 / 0.04), 0 1px 3px rgb(16 24 40 / 0.06)",
        "card-hover": "0 4px 12px rgb(16 24 40 / 0.08), 0 2px 4px rgb(16 24 40 / 0.05)",
        pop: "0 12px 32px rgb(16 24 40 / 0.12)",
      },
    },
  },
  plugins: [],
};

export default config;
