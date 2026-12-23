/** Le viste salvate della panoramica: filtri con un nome, uguali per tutti. Modulo puro. */
import { SOGLIE } from "./segnalazioni";

export type Vista = "" | "da_seguire" | "budget" | "commerciale" | "dati_incompleti";

export const VISTE: readonly { value: Vista; label: string; spiega: string }[] = [
  { value: "", label: "Tutti", spiega: "Tutti i clienti con i numeri visibili" },
  { value: "da_seguire", label: "Da seguire", spiega: "Clienti con almeno una cosa da verificare oggi" },
  { value: "budget", label: "Budget", spiega: "Clienti con un budget concordato o una spesa nel periodo" },
  { value: "commerciale", label: "Commerciale", spiega: "Clienti con appuntamenti, trattative aperte o vendite" },
  { value: "dati_incompleti", label: "Dati incompleti", spiega: "Collegamenti da rifare, spesa senza lead, o troppo pochi dati per giudicare" },
];

export interface PerVista {
  lead: number; lead_prec: number; appuntamenti: number; vendite: number; trattative_aperte: number;
  daVerificare: readonly { tipo: string }[];
  scheda?: { budget: number | null } | null;
  ix: { spesa: number };
}

export function inVista(c: PerVista, vista: Vista): boolean {
  switch (vista) {
    case "da_seguire": return c.daVerificare.length > 0;
    case "budget": return (c.scheda?.budget ?? null) !== null || c.ix.spesa > 0;
    case "commerciale": return c.appuntamenti > 0 || c.trattative_aperte > 0 || c.vendite > 0;
    case "dati_incompleti": return c.daVerificare.some((s) => s.tipo === "dati") || (c.lead < SOGLIE.baseMinima && c.lead_prec < SOGLIE.baseMinima && c.ix.spesa === 0);
    default: return true;
  }
}

export const leggiVista = (v: string | null): Vista => (VISTE.some((x) => x.value === v) ? (v as Vista) : "");
