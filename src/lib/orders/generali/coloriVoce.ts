/**
 * I colori delle voci del piano economico (richiesta URBAN VISION, dicembre 2026):
 * giallo le voci ancora provvisorie, arancione quelle con maggior spesa, verde le definitive.
 *
 * Lo STATO (provvisoria / definitiva) lo scrive chi tiene il piano, voce per voce. Il COLORE
 * si calcola: la maggior spesa non si salva da nessuna parte, viene dalla stima finale, e
 * vince sugli altri — una voce segnata definitiva che poi sfora torna arancione.
 * Funzioni pure: nessuna lettura, nessun componente.
 */
import { stimaMancante } from "./budgetCompletezza";
import type { RigaConfronto, VocePiano } from "./pianoConti";

export type StatoVoce = "provvisoria" | "definitiva";
export type ColoreVoce = "maggior_spesa" | "provvisoria" | "definitiva";

export const STATI_VOCE: readonly StatoVoce[] = ["provvisoria", "definitiva"];
/** L'ordine in cui i colori si leggono, dal più urgente. */
export const COLORI_VOCE: readonly ColoreVoce[] = ["maggior_spesa", "provvisoria", "definitiva"];

/** Sotto il mezzo euro è arrotondamento, non una spesa in più. */
export const TOLLERANZA_COLORE = 0.5;

export const statoVoceValido = (x: unknown): StatoVoce | null =>
  x === "provvisoria" || x === "definitiva" ? x : null;

type RigaColore = Pick<RigaConfronto, "tipo" | "previsto" | "stima"> & {
  voce: Pick<VocePiano, "nota" | "stato"> | null;
  /** Con l'interruttore «Con IVA» la riga mostrata è lorda: il colore si decide sempre sul netto. */
  netto?: RigaColore;
};

/** La riga su cui si decide il colore: il netto, anche quando a schermo c'è il lordo. */
const base = <R extends RigaColore>(r: R): RigaColore => r.netto ?? r;

/**
 * La stima finale è peggiore del previsto: più spesa sui costi, meno incasso sui ricavi.
 * Una voce «da stimare» non ha ancora un previsto con cui confrontarsi: non sfora, è provvisoria.
 */
export function inMaggiorSpesa(riga: RigaColore): boolean {
  const r = base(riga);
  if (!r.voce || stimaMancante(r.voce)) return false;
  const differenza = r.tipo === "costo" ? r.stima - r.previsto : r.previsto - r.stima;
  return differenza > TOLLERANZA_COLORE;
}

/** Il colore della riga; null = nessuno (voce non indicata, o riga fuori piano). */
export function coloreVoce(riga: RigaColore): ColoreVoce | null {
  const r = base(riga);
  if (!r.voce) return null;
  if (inMaggiorSpesa(r)) return "maggior_spesa";
  if (r.voce.stato === "provvisoria" || stimaMancante(r.voce)) return "provvisoria";
  if (r.voce.stato === "definitiva") return "definitiva";
  return null;
}

type RigaProposta = Pick<RigaConfronto, "tipo" | "reale" | "pagato" | "daPagare" | "aFinire"> & {
  voce: Pick<VocePiano, "nota" | "stato"> | null;
  netto?: RigaProposta;
};

/**
 * Una voce di costo tutta fatturata e tutta pagata: si può proporre «definitiva», con un clic.
 * Non si mette da sola: è chi tiene il piano a sapere se arriverà ancora qualcosa.
 */
export function proponiDefinitiva(
  riga: RigaProposta,
  pagatoNoto: boolean,
): boolean {
  const r = riga.netto ?? riga;
  if (!pagatoNoto || !r.voce || r.tipo !== "costo" || r.voce.stato === "definitiva" || stimaMancante(r.voce)) return false;
  return r.reale > TOLLERANZA_COLORE
    && Math.abs(r.aFinire) <= TOLLERANZA_COLORE
    && r.daPagare <= TOLLERANZA_COLORE
    && r.pagato >= r.reale - TOLLERANZA_COLORE;
}

export interface TotaleColore {
  voci: number;
  /** Somma delle stime finali delle voci di quel colore. */
  stima: number;
  /** Quanto la stima è peggiore del previsto (solo per la maggior spesa è la cifra che conta). */
  differenza: number;
}
export type TotaliColori = Record<ColoreVoce, TotaleColore> & { senza: TotaleColore };

/**
 * Quanto pesa ogni colore, su righe dello stesso tipo (i costi e i ricavi non si sommano).
 * Il colore viene dal netto; le cifre dalla riga mostrata (lorde con l'interruttore «Con IVA»).
 */
export function totaliPerColore(righe: readonly (RigaColore & Pick<RigaConfronto, "tipo">)[]): TotaliColori {
  const vuoto = (): TotaleColore => ({ voci: 0, stima: 0, differenza: 0 });
  const t: TotaliColori = { maggior_spesa: vuoto(), provvisoria: vuoto(), definitiva: vuoto(), senza: vuoto() };
  for (const r of righe) {
    if (!r.voce) continue;
    const dove = t[coloreVoce(r) ?? "senza"];
    dove.voci += 1;
    dove.stima += r.stima;
    dove.differenza += Math.max(0, r.tipo === "costo" ? r.stima - r.previsto : r.previsto - r.stima);
  }
  return t;
}

/** Il filtro per colore: nessun colore scelto = tutte le righe. */
export function filtraPerColore<R extends RigaColore>(righe: readonly R[], colori: readonly ColoreVoce[]): R[] {
  if (!colori.length) return [...righe];
  return righe.filter((r) => {
    const c = coloreVoce(r);
    return c !== null && colori.includes(c);
  });
}
