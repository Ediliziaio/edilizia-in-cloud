import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";
import colors from "tailwindcss/colors";

/**
 * NIENTE VIOLA in Edilizia in Cloud (decisione del titolare). Le classi `violet-*`, `purple-*`, `fuchsia-*` e
 * `indigo-*` sono in centinaia di file: qui prendono un petrolio (gli azzurri di Tailwind un gradino più scuri,
 * così il testo bianco si legge) o il blu. I colori scritti a mano li controlla src/test/logic/nienteViola.test.ts.
 */
const { cyan } = colors;
const petrolio = {
  50: cyan[50], 100: cyan[100], 200: cyan[200], 300: cyan[300], 400: cyan[500], 500: cyan[600],
  600: cyan[700], 700: cyan[800], 800: cyan[900], 900: cyan[950], 950: "#042f3b",
};
/** Per distinguerlo dal blu negli elenchi di categorie: lo stesso blu, più scuro. */
const bluScuro = {
  ...colors.blue, 300: colors.blue[400], 500: colors.blue[700], 600: colors.blue[800], 700: colors.blue[900], 800: colors.blue[950],
};

/**
 * Colore che in white-label diventa quello del marchio. Senza la variabile vale il
 * colore di EdiliziaInCloud (stesso aspetto di prima); con `<alpha-value>` restano
 * validi i modificatori di trasparenza (`bg-orange-500/10`, `border-eic-orange/30`).
 * Le variabili le imposta applyBrandTheme (src/lib/brandTheme.ts).
 */
const marchio = (variabile: string, predefinito: string): string =>
  `rgb(var(--${variabile}, ${predefinito}) / <alpha-value>)`;

/**
 * Le tinte fredde (blue, sky, indigo e quelle che erano viola: violet, purple, fuchsia). Nell'area azienda prendono i
 * toni del blu del marchio (variabili --tono-* in src/styles/area-azienda.css); altrove restano
 * identiche. Dove il colore è una scelta dell'utente o distingue delle categorie si usa la
 * famiglia fissa `tinta-*` (es. `bg-tinta-violet-500`), che non cambia mai.
 */
type Scala = Record<string, string>;
const terna = (hex: string): string => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(" ");
const tono = (famiglia: string, scala: Scala): Scala =>
  Object.fromEntries(Object.entries(scala).map(([n, hex]) => [n, marchio(`tono-${famiglia}-${n}`, terna(hex))]));
/**
 * Arancio e blu di Tailwind: FISSI, perché dicono qualcosa (avviso, in ritardo, informazione). Prendono il
 * marchio solo sugli elementi che src/styles/marchio.css riconosce come tali (bottoni, collegamenti, schede e
 * voci scelte, icone dei titoli): è quel foglio a dare un valore a --marca-*, che non passa mai ai figli.
 */
const fisso = (famiglia: string, tonoAzienda: string | null, scala: Scala): Scala =>
  Object.fromEntries(Object.entries(scala).map(([n, hex]) => [n, marchio(`marca-${famiglia}-${n}`, tonoAzienda ? `var(--tono-${tonoAzienda}-${n}, ${terna(hex)})` : terna(hex))]));

export default {
  darkMode: ["class"],
  // Translation corpora, test fixtures and generated type declarations cannot
  // contribute rendered class names. Scanning them retained ~2.3 GB in the CSS
  // compiler alongside Rollup's module graph and exhausted the build heap.
  // Product modules and data/templates remain included, including class maps.
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
    "!./src/lib/campo/lingua/dizionari/**",
    "!./src/test/**",
    "!./src/integrations/supabase/types.ts",
    "!./src/**/*.d.ts",
    "!./src/**/*.{test,spec}.{ts,tsx}",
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
        // Un soffio più scuro del grigio di Tailwind (#64748b): sul fondo azzurrino delle pagine si fermava a 4,35:1,
        // sotto il minimo di 4,5 per i testi piccoli.
        slate: { 500: "#5f6e85" },
        eic: {
          navy: marchio("brand-navy", "30 58 95"),
          "navy-deep": marchio("brand-navy-deep", "23 59 103"),
          "navy-90": "#0F1E33",
          "navy-50": "#3B5A85",
          orange: marchio("brand-accent", "249 115 22"),
          "orange-dark": marchio("brand-accent-dark", "217 94 11"),
          "orange-deep": marchio("brand-accent-deep", "201 79 6"),
          "orange-soft": marchio("brand-accent-soft", "253 167 107"),
          // La fine delle sfumature arancione→ambra («Nuovo …»).
          amber: marchio("brand-orange-400", "251 191 36"),
          "amber-strong": marchio("brand-orange-600", "245 158 11"),
          cream: "#FAF7F2",
          ink: "#0A0A0A",
        },
        // Fisso: è il colore degli avvisi. Segue il marchio solo dove lo dice src/styles/marchio.css.
        orange: fisso("arancio", null, colors.orange),
        // L'arancione degli STATI (urgente, in ritardo, margine basso): fisso ovunque, anche dentro un bottone.
        allerta: colors.orange,
        blue: fisso("blu", "blu", colors.blue),
        sky: fisso("cielo", "cielo", colors.sky),
        indigo: fisso("blu", "blu", colors.blue),
        violet: tono("ardesia", petrolio),
        purple: tono("ardesia", petrolio),
        fuchsia: tono("ardesia", petrolio),
        tinta: { blue: colors.blue, sky: colors.sky, indigo: bluScuro, violet: colors.stone, purple: petrolio },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      // Il colore dei bottoni può essere chiaro (un giallo col testo nero): come scritta serve un tono che si legga.
      textColor: {
        eic: { orange: marchio("brand-accent-testo", "249 115 22") },
        orange: { 500: marchio("marca-arancio-testo", "249 115 22") },
        primary: { DEFAULT: "hsl(var(--primary-testo, var(--primary)) / <alpha-value>)" },
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-inter)", "system-ui", "sans-serif"],
      },
      fontSize: {
        "display-xl": ["clamp(2.25rem, 4.8vw, 4.6rem)", { lineHeight: "1", letterSpacing: "-0.035em" }],
        "display-lg": ["clamp(1.9rem, 3.2vw, 3.15rem)", { lineHeight: "1.06", letterSpacing: "-0.03em" }],
        "mega-num": ["clamp(3.25rem, 6.5vw, 5.8rem)", { lineHeight: "0.94", letterSpacing: "-0.05em" }],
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
        "fade-in-up": {
          "0%": { opacity: "0", transform: "translateY(40px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "count-up": {
          "0%": { opacity: "0", transform: "scale(0.8)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
        "float": {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-20px)" },
        },
        "float-slow": {
          "0%, 100%": { transform: "translateY(0) rotate(0deg)" },
          "50%": { transform: "translateY(-15px) rotate(3deg)" },
        },
        "aurora-a": {
          "0%, 100%": { transform: "translate(0, 0) scale(1)" },
          "50%": { transform: "translate(30px, -22px) scale(1.18)" },
        },
        "aurora-b": {
          "0%, 100%": { transform: "translate(0, 0) scale(1.1)" },
          "50%": { transform: "translate(-34px, 20px) scale(1.28)" },
        },
        "aurora-c": {
          "0%, 100%": { transform: "translate(0, 0) scale(0.95)" },
          "33%": { transform: "translate(24px, 18px) scale(1.15)" },
          "66%": { transform: "translate(-20px, -14px) scale(1.05)" },
        },
        "pulse-glow": {
          "0%, 100%": { boxShadow: "0 0 20px rgba(15,166,140,0.3)" },
          "50%": { boxShadow: "0 0 50px rgba(15,166,140,0.6)" },
        },
        "slide-in-left": {
          "0%": { opacity: "0", transform: "translateX(-60px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        "slide-in-right": {
          "0%": { opacity: "0", transform: "translateX(60px)" },
          "100%": { opacity: "1", transform: "translateX(0)" },
        },
        "shimmer": {
          "0%": { backgroundPosition: "-200% 0" },
          "100%": { backgroundPosition: "200% 0" },
        },
        "marquee": {
          "0%": { transform: "translateX(0)" },
          "100%": { transform: "translateX(-50%)" },
        },
        "sidebar-slide-down": {
          from: { opacity: "0", height: "0", transform: "translateY(-4px)" },
          to: { opacity: "1", height: "var(--radix-collapsible-content-height)", transform: "translateY(0)" },
        },
        "sidebar-slide-up": {
          from: { opacity: "1", height: "var(--radix-collapsible-content-height)", transform: "translateY(0)" },
          to: { opacity: "0", height: "0", transform: "translateY(-4px)" },
        },
        "scan": {
          "0%": { top: "0%" },
          "50%": { top: "100%" },
          "100%": { top: "0%" },
        },
        "silvio-breathe": {
          "0%, 100%": { transform: "scale(1)" },
          "50%": { transform: "scale(1.06)" },
        },
        "silvio-bob": {
          "0%, 100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-2px)" },
        },
        // Striscia di 26 fotogrammi: 25 scatti dal primo all'ultimo (SilvioVivo).
        "silvio-gesto": {
          from: { backgroundPosition: "0% 0" },
          to: { backgroundPosition: "100% 0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-in-up": "fade-in-up 0.7s ease-out forwards",
        "fade-in": "fade-in 0.5s ease-out forwards",
        "count-up": "count-up 0.5s ease-out forwards",
        "float": "float 6s ease-in-out infinite",
        "float-slow": "float-slow 8s ease-in-out infinite",
        "aurora-a": "aurora-a 11s ease-in-out infinite",
        "aurora-b": "aurora-b 14s ease-in-out infinite",
        "aurora-c": "aurora-c 17s ease-in-out infinite",
        "pulse-glow": "pulse-glow 2s ease-in-out infinite",
        "slide-in-left": "slide-in-left 0.7s ease-out forwards",
        "slide-in-right": "slide-in-right 0.7s ease-out forwards",
        "shimmer": "shimmer 3s linear infinite",
        "marquee": "marquee 25s linear infinite",
        "sidebar-slide-down": "sidebar-slide-down 200ms ease-out forwards",
        "sidebar-slide-up": "sidebar-slide-up 200ms ease-out forwards",
        "scan": "scan 1.4s linear infinite",
        "silvio-breathe": "silvio-breathe 3.5s ease-in-out infinite",
        "silvio-bob": "silvio-bob 1.4s ease-in-out infinite",
        "silvio-gesto": "silvio-gesto 2.6s steps(25, end) both",
      },
    },
  },
  plugins: [
    tailwindcssAnimate,
    function({ addUtilities }: { addUtilities: (utilities: Record<string, Record<string, string>>) => void }) {
      addUtilities({
        ".pt-safe": { paddingTop: "env(safe-area-inset-top)" },
        ".pb-safe": { paddingBottom: "env(safe-area-inset-bottom)" },
        ".pl-safe": { paddingLeft: "env(safe-area-inset-left)" },
        ".pr-safe": { paddingRight: "env(safe-area-inset-right)" },
        ".mt-safe": { marginTop: "env(safe-area-inset-top)" },
        ".mb-safe": { marginBottom: "env(safe-area-inset-bottom)" },
      });
    },
  ],
} satisfies Config;
