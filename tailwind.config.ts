import type { Config } from "tailwindcss";

export default {
  darkMode: ["class"],
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./features/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
    "./hooks/**/*.{js,ts,jsx,tsx,mdx}"
  ],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: { "2xl": "1400px" }
    },
    extend: {
      fontFamily: {
        sans: [
          "var(--font-geologica)",
          "-apple-system",
          "BlinkMacSystemFont",
          "system-ui",
          "sans-serif"
        ],
        display: [
          "var(--font-geologica)",
          "-apple-system",
          "system-ui",
          "sans-serif"
        ]
      },
      colors: {
        omf: {
          bg: "var(--omf-bg)",
          surface: "var(--omf-surface)",
          "surface-2": "var(--omf-surface-2)",
          line: "var(--omf-line)",
          "line-strong": "var(--omf-line-strong)",
          ink: "var(--omf-ink)",
          graphite: "var(--omf-graphite)",
          faint: "var(--omf-faint)",
          ultra: "var(--omf-ultra)",
          "ultra-text": "var(--omf-ultra-text)",
          violet: "var(--omf-violet)",
          "on-accent": "var(--omf-on-accent)",
          yellow: "var(--omf-yellow)",
          "yellow-ink": "var(--omf-yellow-ink)",
          green: "var(--omf-green)",
          red: "var(--omf-red)"
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))"
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))"
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))"
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))"
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))"
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))"
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))"
        },
        success: "hsl(var(--success))",
        warning: "hsl(var(--warning))",
        surface: "var(--omf-surface)",
        text: "var(--omf-ink)",
        "text-muted": "var(--omf-graphite)",
        "primary-hover": "var(--omf-ultra-hover)"
      },
      borderRadius: {
        sleeve: "var(--omf-sleeve-radius)",
        control: "var(--omf-control-radius)",
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)"
      },
      keyframes: {
        /* ── Magic UI (magicui.design, MIT) ── */
        aurora: {
          "0%": { backgroundPosition: "0% 50%", transform: "rotate(-5deg) scale(0.9)" },
          "25%": { backgroundPosition: "50% 100%", transform: "rotate(5deg) scale(1.1)" },
          "50%": { backgroundPosition: "100% 50%", transform: "rotate(-3deg) scale(0.95)" },
          "75%": { backgroundPosition: "50% 0%", transform: "rotate(3deg) scale(1.05)" },
          "100%": { backgroundPosition: "0% 50%", transform: "rotate(-5deg) scale(0.9)" }
        },
        "background-position-spin": {
          "0%": { backgroundPosition: "top center" },
          "100%": { backgroundPosition: "bottom center" }
        },
        meteor: {
          "0%": { transform: "rotate(var(--angle)) translateX(0)", opacity: "1" },
          "70%": { opacity: "1" },
          "100%": { transform: "rotate(var(--angle)) translateX(-500px)", opacity: "0" }
        },
        marquee: { from: { transform: "translateX(0)" }, to: { transform: "translateX(calc(-100% - var(--gap)))" } },
        "marquee-vertical": { from: { transform: "translateY(0)" }, to: { transform: "translateY(calc(-100% - var(--gap)))" } },
        "shimmer-slide": { to: { transform: "translate(calc(100cqw - 100%), 0)" } },
        "spin-around": {
          "0%": { transform: "translateZ(0) rotate(0)" },
          "15%, 35%": { transform: "translateZ(0) rotate(90deg)" },
          "65%, 85%": { transform: "translateZ(0) rotate(270deg)" },
          "100%": { transform: "translateZ(0) rotate(360deg)" }
        },
        ripple: {
          "0%, 100%": { transform: "translate(-50%, -50%) scale(1)" },
          "50%": { transform: "translate(-50%, -50%) scale(0.9)" }
        },
        "shiny-text": {
          "0%, 90%, 100%": { backgroundPosition: "calc(-100% - var(--shiny-width)) 0" },
          "30%, 60%": { backgroundPosition: "calc(100% + var(--shiny-width)) 0" }
        },
        gradient: { to: { backgroundPosition: "var(--bg-size, 300%) 0" } },
        orbit: {
          "0%": {
            transform:
              "rotate(calc(var(--angle) * 1deg)) translateY(calc(var(--radius) * 1px)) rotate(calc(var(--angle) * -1deg))"
          },
          "100%": {
            transform:
              "rotate(calc(var(--angle) * 1deg + 360deg)) translateY(calc(var(--radius) * 1px)) rotate(calc((var(--angle) * -1deg) - 360deg))"
          }
        },
        shine: {
          "0%": { backgroundPosition: "0% 0%" },
          "50%": { backgroundPosition: "100% 100%" },
          to: { backgroundPosition: "0% 0%" }
        },
        "magic-pulse": {
          "0%, 100%": { boxShadow: "0 0 0 0 var(--pulse-color)" },
          "50%": { boxShadow: "0 0 0 var(--distance) var(--pulse-color)" }
        },
        "pulse-ripple": {
          "0%": { boxShadow: "0 0 0 0 var(--pulse-color)" },
          "100%": { boxShadow: "0 0 0 var(--distance) transparent" }
        },
        rippling: { "0%": { opacity: "1" }, "100%": { transform: "scale(2)", opacity: "0" } },
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" }
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" }
        },
        /** Лёгкое «дыхание» всей SVG-группы с волнами */
        "empty-wave-breathe": {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-5px)" }
        },
        /** Пульс неонового свечения под волной */
        "empty-wave-glow": {
          "0%, 100%": { opacity: "0.45" },
          "50%": { opacity: "0.9" }
        },
        /** Фоновая волна за hero (библиотека) — CSS, не Framer */
        "hero-wave-bar": {
          "0%, 100%": { transform: "scaleY(0.08)" },
          "50%": { transform: "scaleY(var(--peak, 0.5))" }
        }
      },
      animation: {
        aurora: "aurora 8s ease-in-out infinite alternate",
        "background-position-spin": "background-position-spin 3000ms infinite alternate",
        meteor: "meteor 5s linear infinite",
        marquee: "marquee var(--duration) infinite linear",
        "marquee-vertical": "marquee-vertical var(--duration) linear infinite",
        "shimmer-slide": "shimmer-slide var(--speed) ease-in-out infinite alternate",
        "spin-around": "spin-around calc(var(--speed) * 2) infinite linear",
        ripple: "ripple var(--duration,2s) ease calc(var(--i, 0)*.2s) infinite",
        "shiny-text": "shiny-text 8s infinite",
        gradient: "gradient 8s linear infinite",
        orbit: "orbit calc(var(--duration)*1s) linear infinite",
        shine: "shine var(--duration) infinite linear",
        "magic-pulse": "magic-pulse var(--duration) ease-out infinite",
        "pulse-ripple": "pulse-ripple var(--duration) cubic-bezier(0.16, 1, 0.3, 1) infinite",
        rippling: "rippling var(--duration) ease-out",
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "empty-wave-breathe": "empty-wave-breathe 3.2s ease-in-out infinite",
        "empty-wave-glow": "empty-wave-glow 2.4s ease-in-out infinite",
        "hero-wave-bar": "hero-wave-bar var(--bar-dur, 1.6s) ease-in-out infinite"
      }
    }
  },
  plugins: [require("tailwindcss-animate")]
} satisfies Config;
