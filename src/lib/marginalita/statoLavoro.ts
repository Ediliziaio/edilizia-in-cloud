/**
 * Quanto ci si può fidare del margine di una commessa, e cosa manca per saperlo (26/12/2026).
 *
 * Contratto intero meno i costi di oggi: su un lavoro aperto può solo scendere. Quindi un lavoro aperto non è
 * «Sano» finché non c'è una stima a fine lavori, e lo stato segue la stima e non i costi di oggi.
 */
import { costiDelLavoro, margineAffidabile } from "@/lib/marginalita/fasceMargine";
import type { MaterialiDaComprare } from "@/lib/marginalita/materialiDaComprare";

export interface AvanzamentoLavoro {
  work_state?: "open" | "completed" | "support" | "cancelled";
  /** Da 0 a 1. */
  pct_avanzamento: number;
  margine_atteso_perc: number | null;
}

export interface RigaEconomica {
  preventivo_totale: number | null;
  consuntivo: number | null;
  costo_provvigioni?: number | null;
  costo_acquisti?: number | null;
  costo_materiali_magazzino?: number | null;
  costo_errori?: number | null;
  movimenti_magazzino_senza_costo?: number | null;
  work_start_date: string | null;
  percentuale_avanzamento: number | null;
}

const numero = (v: number | null | undefined) => (Number.isFinite(Number(v ?? 0)) ? Number(v ?? 0) : 0);

/** Finito davvero. Senza lo stato della commessa vale solo il 100%: nel dubbio il lavoro è aperto. */
export function lavoroFinito(riga: Pick<RigaEconomica, "percentuale_avanzamento">, avanzamento?: AvanzamentoLavoro | null): boolean {
  if (avanzamento?.work_state && avanzamento.work_state !== "open") return true;
  return (avanzamento ? numero(avanzamento.pct_avanzamento) * 100 : numero(riga.percentuale_avanzamento)) >= 100;
}

/**
 * Margine % sul contratto a fine lavori, prima della struttura. Vince il costo previsto della commessa, se c'è per
 * tutte le lavorazioni (lo stesso conto del cruscotto); altrimenti la proiezione dall'avanzamento, che sotto il 20%
 * non esiste. Mai meglio dei costi già registrati.
 *
 * Con l'avanzamento crescono solo manodopera, ditte, altri costi diretti e rimborsi. La merce comprata non si
 * ricompra: si aggiunge quella che manca, al suo prezzo. Se non si sa quanta ne manca resta la proiezione prudente,
 * che fa crescere tutto.
 */
export function margineFineLavori(
  riga: RigaEconomica,
  avanzamento?: AvanzamentoLavoro | null,
  previsto?: { costo: number; parziale: boolean } | null,
  materiali?: MaterialiDaComprare | null,
): number | null {
  if (!margineAffidabile(riga) || lavoroFinito(riga, avanzamento)) return null;
  const ricavo = numero(riga.preventivo_totale);
  const registrati = numero(riga.consuntivo);
  if (previsto && previsto.costo > 0 && !previsto.parziale) {
    // Il previsto è materiali e lavoro: le provvigioni registrate si aggiungono, non stanno dentro.
    const aFine = Math.max(costiDelLavoro(riga), previsto.costo) + numero(riga.costo_provvigioni);
    return ((ricavo - aFine) / ricavo) * 100;
  }
  if (!avanzamento || avanzamento.margine_atteso_perc === null || numero(avanzamento.pct_avanzamento) <= 0) return null;
  const comprati = numero(riga.costo_acquisti) + numero(riga.costo_materiali_magazzino);
  if (materiali && !materiali.senzaPrezzo && comprati > 0) {
    const cresce = Math.max(0, registrati - comprati - numero(riga.costo_errori) - numero(riga.costo_provvigioni));
    const aFine = registrati - cresce + cresce / Math.min(1, avanzamento.pct_avanzamento) + materiali.costo;
    return ((ricavo - aFine) / ricavo) * 100;
  }
  return Math.min(avanzamento.margine_atteso_perc, ((ricavo - registrati) / ricavo) * 100);
}

export type DatoMancante = "ricavo" | "costi" | "inizio" | "avanzamento";

/**
 * I dati da completare. Una commessa non ancora cominciata non ha niente da completare: costi e avanzamento si
 * chiedono solo se c'è un segno che il lavoro è partito.
 */
export function datiMancanti(riga: RigaEconomica, oggi: string, avanzamento?: AvanzamentoLavoro | null): DatoMancante[] {
  if (avanzamento?.work_state === "cancelled") return [];
  const finito = lavoroFinito(riga, avanzamento);
  const conCosti = costiDelLavoro(riga) > 0;
  const pct = avanzamento ? numero(avanzamento.pct_avanzamento) : numero(riga.percentuale_avanzamento) / 100;
  const partito = finito || conCosti || pct > 0 || (!!riga.work_start_date && riga.work_start_date <= oggi);
  if (!partito) return [];
  const mancano: DatoMancante[] = [];
  if (numero(riga.preventivo_totale) <= 0) mancano.push("ricavo");
  if (!conCosti || numero(riga.movimenti_magazzino_senza_costo) > 0) mancano.push("costi");
  if (!riga.work_start_date) mancano.push("inizio");
  // Solo se l'avanzamento è stato letto davvero: una lettura mancata non è uno zero.
  if (avanzamento && !finito && pct <= 0) mancano.push("avanzamento");
  return mancano;
}
