/**
 * brandTheme — applica i colori white-label al design system shadcn.
 *
 * Il tema dell'app è definito in index.css con variabili HSL "h s% l%"
 * (es. --primary: 214 80% 50%) consumate via hsl(var(--primary)).
 * I colori brand sono salvati in HEX su companies.brand_* — qui avviene
 * la conversione e l'override runtime quando il white-label è attivo.
 *
 * Punto di applicazione: i layout (CompanyLayout / CustomerLayout) e, prima dell'accesso,
 * LoginForm sugli indirizzi web delle aziende.
 * Nessun altro hook deve scrivere queste variabili.
 *
 * Due colori, due ruoli (piano docs/piano-colori-azienda-20261221.md):
 *   · principale («Colore del marchio») → blocchi scuri (eic-navy), barra laterale, voci attive;
 *   · secondario («Colore dei bottoni e delle evidenze») → --primary, anelli di focus e la
 *     rampa arancione della piattaforma (orange-*, eic-orange).
 * Secondario vuoto = ricavato dal principale: le variabili sono identiche a prima.
 *
 * Il marchio non tocca i colori che dicono qualcosa (avvisi, stati, fasi, grafici): `orange-*` e `blue-*`
 * sono fissi e seguono il marchio solo dove lo decide src/styles/marchio.css, acceso dall'attributo
 * `data-marchio` che applyBrandTheme mette su <html>. Senza l'attributo l'app è quella di serie.
 */

import { contrasto, garantisciContrasto, hexToRgb, rampaBrand, rgbToHsl, tintaChiara, toniScuri } from "./brandPalette";

export interface BrandThemeColors {
  primaryColor: string;
  /** Bottoni ed evidenze. Vuoto/null/non valido = come il colore principale. */
  secondaryColor?: string | null;
  accentColor: string;
  textOnPrimary: string;
}

const HEX_REGEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isValidHexColor(value: string | null | undefined): value is string {
  return typeof value === "string" && HEX_REGEX.test(value.trim());
}

/** Converte "#RRGGBB" (o "#RGB") in componenti HSL formato shadcn "h s% l%". */
export function hexToHslComponents(hex: string): string | null {
  if (!isValidHexColor(hex)) return null;
  let value = hex.trim().slice(1);
  if (value.length === 3) {
    value = value.split("").map((c) => c + c).join("");
  }
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      default: h = ((r - g) / d + 4) / 6; break;
    }
  }

  const hDeg = Math.round(h * 360);
  const sPct = Math.round(s * 1000) / 10;
  const lPct = Math.round(l * 1000) / 10;
  return `${hDeg} ${sPct}% ${lPct}%`;
}

/** Il valore che fino al 21/12/2026 riempiva brand_secondary_color senza che nessuno lo scegliesse. */
export const SECONDARIO_DI_SERIE_STORICO = "#3B82F6";

/** Il secondario scelto davvero (HEX valido), altrimenti null = «come il marchio». */
export function secondarioScelto(colors: Pick<BrandThemeColors, "secondaryColor">): string | null {
  return isValidHexColor(colors.secondaryColor) ? colors.secondaryColor.trim() : null;
}

/**
 * La palette precompilata non è una scelta dell'azienda: resta il tema CSS.
 * Conta solo il principale (con sfondo e testo di serie): un secondario scelto sopra i colori
 * di serie cambia i bottoni e lascia il resto com'è (vedi applyBrandTheme).
 */
export function usesPlatformColors(colors: BrandThemeColors): boolean {
  return hexToHslComponents(colors.primaryColor) === hexToHslComponents("#1E40AF")
    && hexToHslComponents(colors.accentColor) === hexToHslComponents("#DBEAFE")
    && hexToHslComponents(colors.textOnPrimary) === hexToHslComponents("#FFFFFF");
}

/** Luminosità percepita 0–1 (per scegliere testo chiaro/scuro su un fondo). */
function perceivedLightness(hex: string): number {
  let value = hex.trim().slice(1);
  if (value.length === 3) value = value.split("").map((c) => c + c).join("");
  const r = parseInt(value.slice(0, 2), 16) / 255;
  const g = parseInt(value.slice(2, 4), 16) / 255;
  const b = parseInt(value.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

const THEME_VARS = [
  "--primary",
  "--primary-foreground",
  "--ring",
  "--primary-testo",
  "--sidebar-primary",
  "--sidebar-primary-foreground",
  "--sidebar-ring",
  // Fondo e scritta delle voci evidenziate: marchio.css li porta su --accent, solo nel tema chiaro.
  "--brand-tinta",
  "--brand-tinta-testo",
  // Il marchio al posto dell'arancione e del blu scuro di EdiliziaInCloud
  // (vedi tailwind.config: orange-*, eic-orange, eic-navy leggono queste variabili).
  ...["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"].map((n) => `--brand-orange-${n}`),
  "--brand-accent",
  "--brand-accent-dark",
  "--brand-accent-deep",
  "--brand-accent-soft",
  "--brand-accent-testo",
  "--brand-testo",
  ...["400", "500", "600", "700", "testo"].map((n) => `--brand-scuro-${n}`),
  ...["50", "100", "200", "300", "400", "500", "600", "700", "800", "900", "950"].map((n) => `--brand-blu-${n}`),
  "--brand-navy",
  "--brand-navy-deep",
  "--brand-navy-tinta",
] as const;

/**
 * I colori effettivamente applicati. Il brand arriva dall'azienda e può avere
 * un contrasto scarso (un verde lime con testo bianco): qui si corregge SENZA
 * cambiare i dati salvati, tenendo la tinta e regolando solo la luminosità.
 *   · primario: scurito finché il testo sopra si legge (4.5:1);
 *   · evidenziazione della barra: se non è un fondo chiaro si usa una tinta
 *     delicata del primario, altrimenti le voci attive escono illeggibili;
 *   · testo sulla voce evidenziata: il primario scurito fino a un contrasto alto.
 *
 * `primary` è il colore dei BOTTONI (il secondario se scelto, altrimenti il principale);
 * `marchio` è il principale reso leggibile: da lì i blocchi scuri e la barra laterale.
 */
export function coloriApplicati(colors: BrandThemeColors): {
  primary: string | null;
  marchio: string | null;
  textOnPrimary: string;
  sidebarAccent: string | null;
  accentText: string | null;
} {
  const testo = isValidHexColor(colors.textOnPrimary) ? colors.textOnPrimary : "#FFFFFF";
  const marchio = isValidHexColor(colors.primaryColor)
    ? garantisciContrasto(colors.primaryColor, testo, 4.5)
    : null;
  const secondario = secondarioScelto(colors);
  const primary = secondario ? garantisciContrasto(secondario, testo, 4.5) : marchio;
  let sidebarAccent: string | null = null;
  if (isValidHexColor(colors.accentColor)) {
    sidebarAccent = perceivedLightness(colors.accentColor) >= 0.85
      ? colors.accentColor
      : (marchio ? tintaChiara(marchio) : null);
  } else if (marchio) {
    sidebarAccent = tintaChiara(marchio);
  }
  const accentText = marchio && sidebarAccent ? garantisciContrasto(marchio, sidebarAccent, 7) : marchio;
  return { primary, marchio, textOnPrimary: testo, sidebarAccent, accentText };
}

/**
 * Applica i colori brand alle variabili tema. I valori non validi vengono
 * ignorati (il default di index.css resta in vigore) — protegge da dati
 * sporchi nel DB (es. stringhe HSL salvate al posto dell'hex).
 */
export function applyBrandTheme(colors: BrandThemeColors): void {
  // Abilitare il white-label sblocca la personalizzazione, senza imporre
  // la palette blu precompilata. Ripulire prima evita residui tra aziende.
  clearBrandTheme();
  // Colori di serie + un secondario scelto: cambiano solo bottoni ed evidenze.
  const soloSecondario = usesPlatformColors(colors);
  // #3B82F6 era il secondario di serie, mai mostrato: accanto ai colori di serie non è una scelta.
  const sec = secondarioScelto(colors);
  if (soloSecondario && (!sec || sec.toUpperCase() === SECONDARIO_DI_SERIE_STORICO)) return;

  const root = document.documentElement;
  const c = coloriApplicati(colors);

  const primary = c.primary ? hexToHslComponents(c.primary) : null;
  const fg = hexToHslComponents(c.textOnPrimary) ?? "0 0% 100%";
  if (primary) {
    root.style.setProperty("--primary", primary);
    root.style.setProperty("--ring", primary);
    root.style.setProperty("--primary-foreground", fg);
  }

  // Arancione della piattaforma → il colore dei bottoni (secondario, o il marchio se manca).
  const rampa = c.primary ? rampaBrand(c.primary) : null;
  if (rampa) {
    for (const [n, v] of Object.entries(rampa.orange)) root.style.setProperty(`--brand-orange-${n}`, v);
    root.style.setProperty("--brand-accent", rampa.accent);
    root.style.setProperty("--brand-accent-dark", rampa.accentDark);
    root.style.setProperty("--brand-accent-deep", rampa.accentDeep);
    root.style.setProperty("--brand-accent-soft", rampa.accentSoft);
    // Il testo sui bottoni scelto dall'azienda: su un giallo chiaro il bianco non si legge.
    root.style.setProperty("--brand-testo", fg);
    root.style.setProperty("--brand-accent-testo", rampa.accentTesto);
    // Un bottone chiaro (testo scuro) come scritta sul bianco non si legge: `text-primary` prende il tono scurito.
    if (contrasto(c.primary!, "#FFFFFF") < 4.5) root.style.setProperty("--primary-testo", hexToHslComponents(garantisciContrasto(c.primary!, "#FFFFFF", 4.5))!);
    const scuro = toniScuri(c.primary!);
    const rampaScura = rampaBrand(scuro.base)!;
    for (const n of ["400", "500", "600", "700"] as const) {
      root.style.setProperty(`--brand-scuro-${n}`, n === "600" ? rampaScura.accentDark : n === "700" ? rampaScura.accentDeep : rampaScura.orange[n]);
    }
    root.style.setProperty("--brand-scuro-testo", hexToRgb(scuro.testo).join(" "));
    root.dataset.marchio = "";
  }
  if (soloSecondario) return;

  // Barra laterale e blu scuro della piattaforma → il colore del marchio.
  const marchio = c.marchio ? hexToHslComponents(c.marchio) : null;
  if (marchio) {
    root.style.setProperty("--sidebar-primary", marchio);
    root.style.setProperty("--sidebar-ring", marchio);
    root.style.setProperty("--sidebar-primary-foreground", fg);
  }
  const rampaMarchio = c.marchio ? rampaBrand(c.marchio) : null;
  if (rampaMarchio) {
    // Tutta la scala del blu (icone, etichette, fondi chiari): i toni del marchio.
    for (const [n, v] of Object.entries(rampaMarchio.orange)) root.style.setProperty(`--brand-blu-${n}`, v);
    root.style.setProperty("--brand-navy", rampaMarchio.navy);
    root.style.setProperty("--brand-navy-deep", rampaMarchio.navyDeep);
    // Tinta e saturazione («h s%») dello stesso blu scuro: le pagine che lo usano come --primary
    // scelgono la luminosità, scura nel tema chiaro e chiara in quello scuro.
    const [r, g, b] = rampaMarchio.navy.split(" ").map(Number);
    const [h, s] = rgbToHsl([r, g, b]);
    root.style.setProperty("--brand-navy-tinta", `${Math.round(h)} ${Math.round(s * 100)}%`);
  }

  // Le voci evidenziate (barra laterale, passaggio del mouse) restano coerenti con la tinta scelta. Nel tema scuro
  // valgono i fondi del tema: lo decide marchio.css, così cambiando tema a pagina aperta il colore segue.
  const tinta = c.sidebarAccent ? hexToHslComponents(c.sidebarAccent) : null;
  const tintaTesto = c.accentText ? hexToHslComponents(c.accentText) : null;
  if (tinta) root.style.setProperty("--brand-tinta", tinta);
  if (tinta && tintaTesto) root.style.setProperty("--brand-tinta-testo", tintaTesto);
}

/** Ripristina il tema di default rimuovendo gli override inline. */
export function clearBrandTheme(): void {
  const root = document.documentElement;
  for (const v of THEME_VARS) root.style.removeProperty(v);
  delete root.dataset.marchio;
}
