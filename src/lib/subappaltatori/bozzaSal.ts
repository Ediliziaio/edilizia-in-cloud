import type { StatoSALSub } from "@/types/subappaltatori";

/** Da dove arriva un SAL: null sulle righe registrate prima che si distinguesse. */
export type OrigineSal = "preparato_impresa" | "ricevuto_dalla_ditta" | "da_misure";
export interface DatiSal {
  numero_sal: string; data_emissione: string; importo_lordo: string; ritenuta_pct: string;
  note: string; stato: StatoSALSub; origine: Exclude<OrigineSal, "da_misure">;
}
export interface BozzaSal { dati: DatiSal; richiesta: string; salvata: number }

const PREFISSO = "eic:bozza-sal:";
const DURATA = 30 * 24 * 60 * 60 * 1000;
const STATI = ["ricevuto", "verificato", "contestato"];

/** Una chiave per utente, azienda, ditta e contratto: la bozza di uno non compare a un altro. */
export const chiaveBozzaSal = (...parti: (string | null | undefined)[]) =>
  parti.every(Boolean) ? PREFISSO + parti.join("/") : null;

export function leggiBozzaSal(chiave: string | null, adesso = Date.now()): BozzaSal | null {
  if (!chiave) return null;
  try {
    const b = JSON.parse(localStorage.getItem(chiave) ?? "null") as BozzaSal | null;
    const d = b?.dati;
    const buona = !!b && !!d && typeof b.richiesta === "string" && adesso - Number(b.salvata) < DURATA
      && [d.numero_sal, d.data_emissione, d.importo_lordo, d.ritenuta_pct, d.note].every((v) => typeof v === "string")
      && STATI.includes(d.stato) && (d.origine === "preparato_impresa" || d.origine === "ricevuto_dalla_ditta");
    if (!buona) { localStorage.removeItem(chiave); return null; }
    return b;
  } catch { return null; }
}

/** false se il browser non conserva (spazio finito, navigazione privata): chi chiama lo dice. */
export function salvaBozzaSal(chiave: string | null, dati: DatiSal, richiesta: string, adesso = Date.now()): boolean {
  if (!chiave) return false;
  try { localStorage.setItem(chiave, JSON.stringify({ dati, richiesta, salvata: adesso })); return true; } catch { return false; }
}
export function togliBozzaSal(chiave: string | null) {
  try { if (chiave) localStorage.removeItem(chiave); } catch { /* niente da togliere */ }
}
