import { afterEach, describe, expect, it } from "vitest";
import { applyBrandTheme, clearBrandTheme, coloriApplicati, hexToHslComponents, type BrandThemeColors } from "@/lib/brandTheme";
import { contrasto, garantisciContrasto, paletteDaColore, rampaBrand, rgbToHsl, tintaChiara, hexToRgb, toniScuri } from "@/lib/brandPalette";

/**
 * Due colori, due ruoli (docs/piano-colori-azienda-20261221.md). La garanzia più importante:
 * chi NON sceglie il secondario vede esattamente le variabili di prima.
 */
const root = document.documentElement;
afterEach(() => { clearBrandTheme(); root.classList.remove("dark"); });

function variabili(): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < root.style.length; i++) {
    const nome = root.style.item(i);
    out[nome] = root.style.getPropertyValue(nome);
  }
  return out;
}

/** Il tema com'era fino al 21/12/2026, con un colore solo: il confronto «prima e dopo». */
function variabiliDiPrima(c: { primaryColor: string; accentColor: string; textOnPrimary: string }): Record<string, string> {
  const out: Record<string, string> = {};
  const set = (k: string, v: string | null) => { if (v) out[k] = v; };
  const testo = c.textOnPrimary;
  const primary = garantisciContrasto(c.primaryColor, testo, 4.5);
  const p = hexToHslComponents(primary)!;
  const fg = hexToHslComponents(testo)!;
  for (const k of ["--primary", "--ring", "--sidebar-primary", "--sidebar-ring"]) set(k, p);
  set("--primary-foreground", fg); set("--sidebar-primary-foreground", fg);
  const r = rampaBrand(primary)!;
  for (const [n, v] of Object.entries(r.orange)) set(`--brand-orange-${n}`, v);
  set("--brand-accent", r.accent); set("--brand-accent-dark", r.accentDark); set("--brand-accent-deep", r.accentDeep);
  set("--brand-accent-soft", r.accentSoft); set("--brand-navy", r.navy); set("--brand-navy-deep", r.navyDeep);
  // Aggiunta il 22/12/2026 (Centralino e Agenti AI): la tinta dello stesso blu scuro.
  const [h, s] = rgbToHsl(r.navy.split(" ").map(Number) as [number, number, number]);
  set("--brand-navy-tinta", `${Math.round(h)} ${Math.round(s * 100)}%`);
  // Aggiunta il 22/12/2026: il testo sui bottoni, lo stesso scelto dall'azienda.
  set("--brand-testo", fg);
  // Aggiunta il 22/12/2026 (area azienda): la scala del blu, dagli stessi toni del marchio.
  for (const [n, v] of Object.entries(r.orange)) set(`--brand-blu-${n}`, v);
  const lum = (() => { const h = c.accentColor.slice(1); const [R, G, B] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.299 * R + 0.587 * G + 0.114 * B; })();
  const sidebarAccent = lum >= 0.85 ? c.accentColor : tintaChiara(primary);
  // Dal 25/12/2026 la tinta passa da marchio.css, che nel tema scuro lascia i fondi del tema.
  set("--brand-tinta", hexToHslComponents(sidebarAccent));
  const at = garantisciContrasto(primary, sidebarAccent, 7);
  set("--brand-tinta-testo", hexToHslComponents(at));
  // Aggiunte il 25/12/2026: il colore come scritta su fondo chiaro e i toni per il tema scuro.
  set("--brand-accent-testo", r.accentTesto);
  if (contrasto(primary, "#FFFFFF") < 4.5) set("--primary-testo", hexToHslComponents(garantisciContrasto(primary, "#FFFFFF", 4.5)));
  const scuro = toniScuri(primary); const rs = rampaBrand(scuro.base)!;
  set("--brand-scuro-400", rs.orange["400"]); set("--brand-scuro-500", rs.orange["500"]); set("--brand-scuro-600", rs.accentDark); set("--brand-scuro-700", rs.accentDeep);
  set("--brand-scuro-testo", hexToRgb(scuro.testo).join(" "));
  return out;
}

const CAMPIONE = ["#0F766E", "#15803D", "#B45309", "#B91C1C", "#7E22CE", "#334155", "#A3E635", "#FACC15", "#1E3A8A", "#E11D48"];

describe("Tema a due colori: chi non sceglie il secondario non vede cambiare niente", () => {
  it.each(CAMPIONE)("%s: stesse variabili di prima, col secondario assente, vuoto o nullo", (colore) => {
    const p = paletteDaColore(colore);
    const base = { primaryColor: p.secondary, accentColor: p.accent, textOnPrimary: p.textOnPrimary };
    const attese = variabiliDiPrima(base);
    for (const secondaryColor of [undefined, null, "", "non-un-colore"]) {
      applyBrandTheme({ ...base, secondaryColor });
      expect(variabili()).toEqual(attese);
    }
  });

  it("i colori di serie restano al CSS anche col secondario vuoto", () => {
    applyBrandTheme({ primaryColor: "#1E40AF", secondaryColor: null, accentColor: "#DBEAFE", textOnPrimary: "#FFFFFF" });
    expect(root.style.length).toBe(0);
  });
});

describe("Tema a due colori: blu del marchio e arancione dei bottoni", () => {
  const blu = "#1E3A8A";
  const arancione = "#C2410C";
  const colori: BrandThemeColors = { primaryColor: blu, secondaryColor: arancione, accentColor: tintaChiara(blu), textOnPrimary: "#FFFFFF" };

  it("bottoni, anelli e rampa arancione dal secondario; barra e blocchi scuri dal principale", () => {
    applyBrandTheme(colori);
    expect(root.style.getPropertyValue("--primary")).toBe(hexToHslComponents(arancione));
    expect(root.style.getPropertyValue("--ring")).toBe(hexToHslComponents(arancione));
    expect(root.style.getPropertyValue("--brand-orange-500")).toBe(rampaBrand(arancione)!.orange["500"]);
    expect(root.style.getPropertyValue("--brand-accent")).toBe(rampaBrand(arancione)!.accent);
    expect(root.style.getPropertyValue("--sidebar-primary")).toBe(hexToHslComponents(blu));
    expect(root.style.getPropertyValue("--brand-navy")).toBe(rampaBrand(blu)!.navy);
    expect(root.style.getPropertyValue("--brand-tinta")).toBe(hexToHslComponents(tintaChiara(blu)));
  });

  it("un secondario giallo chiaro diventa un tono leggibile per i bottoni, senza toccare il dato", () => {
    const giallo = "#FDE047";
    const c = coloriApplicati({ ...colori, secondaryColor: giallo });
    expect(c.primary).not.toBe(giallo);
    expect(contrasto(c.primary!, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
    expect(c.marchio).toBe(garantisciContrasto(blu, "#FFFFFF", 4.5));
  });

  it("colori di serie con un secondario scelto: cambiano solo bottoni ed evidenze", () => {
    applyBrandTheme({ primaryColor: "#1E40AF", secondaryColor: arancione, accentColor: "#DBEAFE", textOnPrimary: "#FFFFFF" });
    expect(root.style.getPropertyValue("--primary")).toBe(hexToHslComponents(arancione));
    expect(root.style.getPropertyValue("--brand-orange-500")).not.toBe("");
    for (const k of ["--sidebar-primary", "--brand-navy", "--brand-navy-tinta", "--brand-tinta"]) expect(root.style.getPropertyValue(k)).toBe("");
  });

  it("tema scuro: la barra tiene i fondi del tema, i bottoni prendono il secondario", () => {
    root.classList.add("dark");
    applyBrandTheme(colori);
    expect(root.style.getPropertyValue("--accent")).toBe("");
    expect(root.style.getPropertyValue("--primary")).toBe(hexToHslComponents(arancione));
  });

  it("un marchio quasi nero, nel tema scuro, si schiarisce quanto basta per vedersi; un grigio non diventa rosa", () => {
    for (const colore of ["#0A0A0A", "#172B46", "#334155"]) {
      const t = toniScuri(colore);
      expect(contrasto(t.base, "#19191B"), colore).toBeGreaterThanOrEqual(3);
      expect(contrasto(t.testo, "#19191B"), colore).toBeGreaterThanOrEqual(4.5);
    }
    expect(new Set(rampaBrand("#0A0A0A")!.orange["50"].split(" ")).size).toBe(1);
  });

  it("un bottone giallo col testo nero: come scritta sul bianco il colore si scurisce", () => {
    applyBrandTheme({ primaryColor: "#FACC15", accentColor: "#FEF9E3", textOnPrimary: "#111827" });
    expect(root.style.getPropertyValue("--primary-testo")).not.toBe("");
    const rgb = root.style.getPropertyValue("--brand-orange-600").split(" ").map(Number);
    expect(contrasto(`#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`, "#FFFFFF")).toBeGreaterThanOrEqual(4.5);
  });
});
