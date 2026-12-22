/**
 * «Margine commesse nel periodo» del cruscotto: la stessa fonte di scheda
 * commessa e Marginalità cantieri, la vista `v_ordine_marginalita`.
 * Margine % = somma dei margini / somma dei preventivi totali (contratto più
 * variazioni approvate), sulle commesse del periodo CHE HANNO COSTI: una
 * commessa senza costi registrati non guadagna il 100%, ha i dati da
 * completare (come nella scheda, dove il margine resta nascosto). Contarla
 * gonfiava la percentuale: Ke Bei, 345 commesse e zero costi. Modulo puro.
 */
import { fasciaMargine, percentuale, type FasciaMargine } from "@/lib/kpi/definizioniComuni";

export interface RigaMargineCommessa {
  margine: number | string | null;
  preventivo_totale: number | string | null;
  consuntivo: number | string | null;
}

const numero = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const haCosti = (r: RigaMargineCommessa) => numero(r.consuntivo) > 0;

/** Una commessa entra nelle percentuali solo con un ricavo e con costi. */
const valutabile = (r: RigaMargineCommessa) => haCosti(r) && numero(r.preventivo_totale) > 0;

/** Quante commesse del periodo entrano nel margine e quante restano fuori (senza costi o senza contratto). */
export function copertura(righe: ReadonlyArray<RigaMargineCommessa>): { conCosti: number; senzaCosti: number } {
  const conCosti = righe.filter(valutabile).length;
  return { conCosti, senzaCosti: righe.length - conCosti };
}

export interface MargineSuiTotali {
  /** Somma dei preventivi totali (contratto più varianti approvate, IVA esclusa) delle commesse valutabili. */
  ricavi: number;
  /** Somma dei margini delle stesse commesse, presi dalla vista (non ricalcolati). */
  margine: number;
  /** Margine sui ricavi, in percentuale. `null` se nessuna commessa è valutabile: «nessun dato», non 0%. */
  percentuale: number | null;
  /** Commesse valutabili: con un ricavo E almeno un costo registrato. */
  valutabili: number;
}

/**
 * IL margine % delle commesse del Cruscotto (18/12/2026): una formula per i tre
 * posti che lo mostrano (periodo del filtro, «Marginalità Cantieri», punto di
 * pareggio). Somma dei margini diviso somma dei ricavi — mai media delle
 * percentuali — sulle sole commesse valutabili: con un ricavo e con costi.
 * Cambia solo l'universo (quali commesse), che ogni riquadro scrive accanto.
 * La divisione è `percentuale` di `lib/kpi/definizioniComuni`.
 */
export function margineSuiTotali(tutte: ReadonlyArray<RigaMargineCommessa>): MargineSuiTotali {
  const righe = tutte.filter(valutabile);
  const ricavi = righe.reduce((s, r) => s + numero(r.preventivo_totale), 0);
  const margine = righe.reduce((s, r) => s + numero(r.margine), 0);
  return { ricavi, margine, percentuale: percentuale(margine, ricavi), valutabili: righe.length };
}

/** Come `margineSuiTotali`, col vecchio contratto: 0 senza dati, mai fuori da ±100. */
export function margineCommesseNelPeriodo(tutte: ReadonlyArray<RigaMargineCommessa>): number {
  const p = margineSuiTotali(tutte).percentuale;
  return p === null ? 0 : Math.min(100, Math.max(-100, p));
}

/**
 * Il colore di un margine %: le fasce uniche di `fasciaMargine` (sotto 0 perdita,
 * sotto 10 basso, sotto 25 medio, da 25 buono). Prima il dettaglio usava 20, il
 * riquadro 10 e 25 e la sua icona 15. Senza dato il tono è neutro: né rosso né verde.
 */
export interface TonoMargine {
  fascia: FasciaMargine | null;
  /** classe del testo */
  testo: string;
  /** classe della barra di avanzamento */
  barra: string;
  /** classi del bollino */
  bollino: string;
  /** colore pieno, per i grafici */
  colore: string;
}

const TONI_MARGINE: Record<FasciaMargine | "nd", Omit<TonoMargine, "fascia">> = {
  perdita: { testo: "text-red-600", barra: "bg-red-500", bollino: "bg-red-100 text-red-800 border-red-200 border", colore: "hsl(0 72% 50%)" },
  basso: { testo: "text-allerta-600", barra: "bg-allerta-500", bollino: "bg-allerta-100 text-allerta-800 border-allerta-200 border", colore: "hsl(25 95% 53%)" },
  medio: { testo: "text-amber-600", barra: "bg-amber-500", bollino: "bg-amber-100 text-amber-800 border-amber-200 border", colore: "hsl(43 96% 50%)" },
  buono: { testo: "text-green-600", barra: "bg-green-500", bollino: "bg-green-100 text-green-800 border-green-200 border", colore: "hsl(142 64% 40%)" },
  nd: { testo: "text-muted-foreground", barra: "bg-muted-foreground/40", bollino: "bg-muted text-muted-foreground border", colore: "hsl(var(--muted-foreground))" },
};

export function tonoDellaFascia(fascia: FasciaMargine | null): TonoMargine {
  return { fascia, ...TONI_MARGINE[fascia ?? "nd"] };
}

export function tonoMargine(perc: number | null | undefined): TonoMargine {
  return tonoDellaFascia(fasciaMargine(perc));
}

/** Gli id in blocchi, per tenere corta la richiesta `in.(…)`. */
export function idABlocchi(ids: ReadonlyArray<string>, dimensione = 100): string[][] {
  const blocchi: string[][] = [];
  for (let i = 0; i < ids.length; i += dimensione) blocchi.push(ids.slice(i, i + dimensione));
  return blocchi;
}
