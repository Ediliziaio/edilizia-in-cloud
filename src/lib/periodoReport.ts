/** Periodi dei report di chi segue più aziende (studio e agenzia). Modulo puro. */
export const PERIODI = [
  { value: "mese", label: "Questo mese" },
  { value: "mese-scorso", label: "Mese scorso" },
  { value: "trimestre", label: "Questo trimestre" },
  { value: "trimestre-scorso", label: "Trimestre scorso" },
  { value: "anno", label: "Da inizio anno" },
] as const;

export type PeriodoReport = (typeof PERIODI)[number]["value"];

const due = (n: number) => String(n).padStart(2, "0");
export const giornoIso = (d: Date) => `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;

export function leggiPeriodo(valore: string | null): PeriodoReport {
  return PERIODI.find((p) => p.value === valore)?.value ?? "mese";
}

/** Primo e ultimo giorno, compresi. I periodi in corso si fermano a oggi: il confronto è con altrettanti giorni prima. */
export function intervalloPeriodo(periodo: PeriodoReport, oggi = new Date()): { dal: string; al: string } {
  const anno = oggi.getFullYear(), mese = oggi.getMonth(), q = Math.floor(mese / 3) * 3;
  const giorno = (a: number, m: number, g: number) => giornoIso(new Date(a, m, g));
  switch (periodo) {
    case "mese-scorso": return { dal: giorno(anno, mese - 1, 1), al: giorno(anno, mese, 0) };
    case "trimestre": return { dal: giorno(anno, q, 1), al: giornoIso(oggi) };
    case "trimestre-scorso": return { dal: giorno(anno, q - 3, 1), al: giorno(anno, q, 0) };
    case "anno": return { dal: giorno(anno, 0, 1), al: giornoIso(oggi) };
    default: return { dal: giorno(anno, mese, 1), al: giornoIso(oggi) };
  }
}

export function dataBreve(iso: string): string {
  const [a, m, g] = iso.slice(0, 10).split("-");
  return `${g}/${m}/${a}`;
}

/** Variazione percentuale; null quando prima era zero: «+∞ %» non dice niente. */
export function variazione(adesso: number, prima: number): number | null {
  return prima > 0 ? Math.round(((adesso - prima) / prima) * 100) : null;
}

/** CSV che Excel italiano apre in colonne. Un testo che comincia con = + - @ non diventa una formula. */
export function creaCsv(intestazioni: string[], righe: (string | number | null)[][]): string {
  const cella = (v: string | number | null) => {
    if (v === null) return "";
    if (typeof v === "number") return String(v).replace(".", ",");
    const testo = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[";\n\r]/.test(testo) ? `"${testo.replace(/"/g, '""')}"` : testo;
  };
  return "﻿" + [intestazioni, ...righe].map((r) => r.map(cella).join(";")).join("\r\n");
}
