import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        voxly: {
          bg: "var(--voxly-bg-canvas)",
          sidebar: "var(--voxly-bg-sidebar)",
          surface: "var(--voxly-bg-surface)",
          primary: "var(--voxly-color-primary)",
          accent: "var(--voxly-color-accent)",
          text: "var(--voxly-text-primary)",
          muted: "var(--voxly-text-muted)",
          border: "var(--voxly-border-subtle)",
          dark: "#0B0F19",
          card: "#111827",
          blue: "#007BFF",
          aqua: "#2CEAA3",
          light: "#F8FAFC"
        }
      },
      screens: {
        xs: "360px",
        sm: "640px",
        md: "768px",
        lg: "1024px",
        xl: "1280px"
      }
    }
  },
  plugins: []
};

export default config;
