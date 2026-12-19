/**
 * Le frasi della variazione sotto le schede dei report (venditori, call
 * center): punti per i tassi, percentuale per gli importi e i conteggi.
 */
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";

export type VariazioneKpi = { testo: string; buona: boolean | null } | null;

/** Differenza in punti percentuali tra due tassi. */
export function variazionePunti(ora: number | null | undefined, prima: number | null | undefined, meglioSeMinore = false): VariazioneKpi {
  if (ora == null || prima == null) return null;
  const d = Math.round((ora - prima) * 10) / 10;
  if (d === 0) return { testo: "= periodo precedente", buona: null };
  return { testo: `${d > 0 ? "▲ +" : "▼ "}${d.toLocaleString("it-IT")} pt vs periodo precedente`, buona: meglioSeMinore ? d < 0 : d > 0 };
}

/**
 * Variazione percentuale di un importo o di un conteggio; meglioSeMinore per tempi e attese.
 * Il calcolo è quello comune (`variazionePercentuale`): con base 0 non c'è una
 * percentuale. Da zero a qualcosa resta la parola «nuovo», senza colore: non è
 * un numero e non si giudica né buono né cattivo.
 */
export function variazionePercento(ora: number | null | undefined, prima: number | null | undefined, meglioSeMinore = false): VariazioneKpi {
  if (ora == null || prima == null) return null;
  if (prima === 0) return ora > 0 ? { testo: "nuovo rispetto al periodo precedente", buona: null } : null;
  const v = variazionePercentuale(ora, prima);
  if (v === null) return null;
  const d = Math.round(v);
  if (d === 0) return { testo: "= periodo precedente", buona: null };
  return { testo: `${d > 0 ? "▲ +" : "▼ "}${d}% vs periodo precedente`, buona: meglioSeMinore ? d < 0 : d > 0 };
}
