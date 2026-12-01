/**
 * Il filtro delle scadenze nelle fatture ricevute (01/12/2026).
 *
 * «Devo vedere le fatture che ho ricevuto e che hanno una RiBa con scadenza il 30 di
 * novembre» — e poi la stessa cosa su più mesi insieme, perché i soldi si guardano a
 * periodi. Prima c'era solo la tendina della modalità di pagamento: diceva «questa fattura
 * ha una RiBa da qualche parte nel piano», non QUANDO.
 *
 * Il punto delicato è proprio questo: periodo e modalità vanno verificati sulla STESSA
 * rata. Una fattura con la prima rata in bonifico a novembre e la seconda in RiBa a
 * gennaio non è una «RiBa di novembre», ma due filtri indipendenti la farebbero passare.
 * Per questo `corrispondeScadenze` cerca una rata che soddisfi tutte le condizioni insieme.
 *
 * Qui dentro non si guarda il database: le rate arrivano dalla colonna `piano_pagamento`
 * che la lista già carica, quindi il filtro è un conto in memoria e non un'altra query.
 */
import { etichettaModalitaPagamento } from "@/lib/fatturazione/pagamentoFatturaRicevuta";

/** Come si guarda la scadenza. `all` = non si guarda (resta eventualmente la modalità). */
export type ModoScadenza = "all" | "mesi" | "intervallo" | "scadute" | "senza";

export interface FiltroScadenze {
  modo: ModoScadenza;
  /** Mesi scelti, formato `YYYY-MM`. Vale col modo `mesi`. */
  mesi: readonly string[];
  /** Estremi inclusi, formato `YYYY-MM-DD`. Valgono col modo `intervallo`; uno dei due può mancare. */
  da: string;
  a: string;
  /** L'etichetta della modalità («RiBa», «Bonifico») oppure `all`. */
  metodo: string;
  /** Solo le rate non ancora segnate pagate. */
  soloNonPagate: boolean;
}

export const FILTRO_SCADENZE_VUOTO: FiltroScadenze = {
  modo: "all", mesi: [], da: "", a: "", metodo: "all", soloNonPagate: false,
};

export interface RataScadenza {
  /** `YYYY-MM-DD`, oppure null se la rata non ha una data leggibile. */
  scadenza: string | null;
  /** L'etichetta della modalità, come la mostra la lista. */
  modalita: string | null;
  importo: number | null;
  /** Quando è stata segnata pagata, se lo è. */
  pagataIl: string | null;
}

interface RataGrezza { scadenza?: unknown; modalita?: unknown; importo?: unknown; pagata_il?: unknown }

const giorno = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;

/** Le rate di un piano di pagamento, normalizzate. Un piano assente o rovinato dà un elenco vuoto. */
export function rateScadenza(piano: unknown): RataScadenza[] {
  if (!Array.isArray(piano)) return [];
  return (piano as RataGrezza[]).filter((r): r is RataGrezza => !!r && typeof r === "object").map((r) => ({
    scadenza: giorno(r.scadenza),
    modalita: etichettaModalitaPagamento(r.modalita),
    importo: Number.isFinite(Number(r.importo)) && r.importo !== null && r.importo !== "" ? Number(r.importo) : null,
    pagataIl: giorno(r.pagata_il),
  }));
}

/** I mesi (`YYYY-MM`) in cui cade almeno una scadenza, dal più recente. Per la tendina della scelta. */
export function mesiDelleScadenze(piani: readonly unknown[]): string[] {
  const mesi = new Set<string>();
  for (const piano of piani) {
    for (const rata of rateScadenza(piano)) if (rata.scadenza) mesi.add(rata.scadenza.slice(0, 7));
  }
  return [...mesi].sort().reverse();
}

/** Vero se la rata cade nel periodo chiesto. Col modo `senza` non si chiama: lì conta l'assenza di date. */
function nelPeriodo(rata: RataScadenza, filtro: FiltroScadenze, oggi: string): boolean {
  if (!rata.scadenza) return false;
  if (filtro.modo === "mesi") return filtro.mesi.includes(rata.scadenza.slice(0, 7));
  if (filtro.modo === "intervallo") {
    return (!filtro.da || rata.scadenza >= filtro.da) && (!filtro.a || rata.scadenza <= filtro.a);
  }
  if (filtro.modo === "scadute") return rata.scadenza < oggi;
  return true;
}

/** Vero se il filtro non chiede niente: la lista passa intera senza girare le rate. */
export function filtroScadenzeSpento(filtro: FiltroScadenze): boolean {
  if (filtro.metodo !== "all" || filtro.soloNonPagate) return false;
  if (filtro.modo === "all") return true;
  // Mesi scelti ma nessuno spuntato, o intervallo senza estremi: non c'è niente da filtrare.
  if (filtro.modo === "mesi") return filtro.mesi.length === 0;
  if (filtro.modo === "intervallo") return !filtro.da && !filtro.a;
  return false;
}

/**
 * La fattura passa il filtro? Serve UNA rata che soddisfi insieme periodo, modalità e
 * «non pagata»: è la differenza fra «la RiBa di novembre» e «una RiBa, e una scadenza a
 * novembre, magari di due rate diverse».
 *
 * Col modo `senza` si cerca il contrario: nessuna rata con una data (un piano vuoto, o
 * rate che portano solo l'importo). La modalità, se chiesta, vale comunque sulle rate che ci sono.
 */
export function corrispondeScadenze(piano: unknown, filtro: FiltroScadenze, oggi: string): boolean {
  if (filtroScadenzeSpento(filtro)) return true;
  const rate = rateScadenza(piano);
  const modalitaOk = (r: RataScadenza) => filtro.metodo === "all" || r.modalita === filtro.metodo;
  const pagamentoOk = (r: RataScadenza) => !filtro.soloNonPagate || !r.pagataIl;

  if (filtro.modo === "senza") {
    if (rate.some((r) => r.scadenza)) return false;
    if (filtro.metodo === "all") return true;
    return rate.some((r) => modalitaOk(r) && pagamentoOk(r));
  }
  return rate.some((r) => nelPeriodo(r, filtro, oggi) && modalitaOk(r) && pagamentoOk(r));
}

/** Quante condizioni sono accese: il numerino sul bottone del pannello. */
export function scadenzeAttive(filtro: FiltroScadenze): number {
  return (filtroScadenzeSpento(filtro) || filtro.modo === "all" ? 0 : 1)
    + (filtro.metodo !== "all" ? 1 : 0)
    + (filtro.soloNonPagate ? 1 : 0);
}

const MESI_IT = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** «novembre 2026» da `2026-11`. Un valore inatteso torna com'è, senza rompere la tendina. */
export function nomeMese(mese: string): string {
  const [anno, numero] = mese.split("-");
  const nome = MESI_IT[Number(numero) - 1];
  return nome ? `${nome} ${anno}` : mese;
}

/** Il mese di una data, spostato di `delta` mesi: `mesePiu("2026-11-30", 1)` → `2026-12`. */
export function mesePiu(oggi: string, delta: number): string {
  const anno = Number(oggi.slice(0, 4));
  const mese = Number(oggi.slice(5, 7)) - 1 + delta;
  const d = new Date(Date.UTC(anno, mese, 1));
  return d.toISOString().slice(0, 7);
}
