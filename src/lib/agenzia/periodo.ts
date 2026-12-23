/**
 * Periodi del report al cliente: quelli comuni (mese, trimestre, anno) più la settimana, che il
 * report settimanale dell'agenzia richiede (§9). Restano qui per non cambiare i menu dello studio.
 */
import { PERIODI, giornoIso, intervalloPeriodo, leggiPeriodo, type PeriodoReport } from "@/lib/periodoReport";

export const PERIODI_REPORT = [{ value: "settimana", label: "Questa settimana" }, { value: "settimana-scorsa", label: "Settimana scorsa" }, ...PERIODI] as const;
export type PeriodoAgenzia = (typeof PERIODI_REPORT)[number]["value"];

export function leggiPeriodoReport(valore: string | null): PeriodoAgenzia {
  return valore === "settimana" || valore === "settimana-scorsa" ? valore : leggiPeriodo(valore);
}

/** La settimana comincia il lunedì. Quella in corso si ferma a oggi, come il mese in corso. */
export function intervalloReport(periodo: PeriodoAgenzia, oggi = new Date()): { dal: string; al: string } {
  if (periodo !== "settimana" && periodo !== "settimana-scorsa") return intervalloPeriodo(periodo as PeriodoReport, oggi);
  const lunedi = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate() - ((oggi.getDay() + 6) % 7));
  if (periodo === "settimana") return { dal: giornoIso(lunedi), al: giornoIso(oggi) };
  const prima = new Date(lunedi); prima.setDate(prima.getDate() - 7);
  const domenica = new Date(lunedi); domenica.setDate(domenica.getDate() - 1);
  return { dal: giornoIso(prima), al: giornoIso(domenica) };
}

/** Un periodo chiuso non cambia più: il commento salvato vale solo per le stesse date esatte. */
export const periodoChiuso = (p: PeriodoAgenzia) => p.endsWith("scorso") || p.endsWith("scorsa");

/**
 * Il tipo di periodo con cui il report si salva: il mese in corso risalvato ogni giorno resta un
 * report solo (chiave: inizio e tipo), non uno per giorno. «altro» per date libere.
 */
export function tipoPeriodoReport(p: PeriodoAgenzia): "settimana" | "mese" | "trimestre" | "anno" | "altro" {
  const base = p.replace(/-scors[oa]$/, "");
  return base === "settimana" || base === "mese" || base === "trimestre" || base === "anno" ? base : "altro";
}
