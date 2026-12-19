// src/lib/orders/generali/utileMensile.ts
// L'utile di una commessa generale mese per mese, per il grafico in Panoramica.
//
// L'asse va dall'inizio alla fine del cantiere, ricavati dalle voci del piano (mese e
// durata): i mesi futuri ci sono già, vuoti. I punti vengono dalle fotografie di fine mese
// (generale_fotografie, cron `generale-piano-fotografie`): uno a ogni mese chiuso. Il mese
// in corso è un punto provvisorio, calcolato dai numeri del piano già in pagina.
// Nessun conto nuovo: utile = ricavi meno costi, previsti o della stima finale, come in
// Andamento (che legge da qui `utilePrevisto` e `utileStimato`).
import type { FotografiaPiano } from "./pianoLettura";

type Importi = Pick<FotografiaPiano, "ricaviPrevisti" | "costiPrevisti" | "ricaviStima" | "costiStima">;

const arrotonda = (n: number) => Math.round(n * 100) / 100;

/** Utile previsto dal piano: ricavi previsti meno costi previsti. */
export const utilePrevisto = (f: Pick<Importi, "ricaviPrevisti" | "costiPrevisti">) =>
  arrotonda(f.ricaviPrevisti - f.costiPrevisti);
/** Utile stimato a lavori finiti: ricavi meno costi della stima finale. */
export const utileStimato = (f: Pick<Importi, "ricaviStima" | "costiStima">) =>
  arrotonda(f.ricaviStima - f.costiStima);
/** Di quanto la stima finale si scosta dal previsto (negativo = sotto il previsto). */
export const scostamentoUtile = (f: Importi) => arrotonda(utileStimato(f) - utilePrevisto(f));

const MESE = /^\d{4}-\d{2}$/;
const indice = (mese: string) => Number(mese.slice(0, 4)) * 12 + Number(mese.slice(5, 7)) - 1;
const daIndice = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;
/** «2026-11» + 3 → «2027-02». */
export const aggiungiMesi = (mese: string, n: number) => daIndice(indice(mese) + n);

/** Oltre dieci anni l'asse non si legge e un mese scritto male nel piano lo allungherebbe a dismisura. */
const MESI_MASSIMI = 120;
/** Senza date nel piano l'asse parte dal primo punto e lascia spazio a quelli che arriveranno. */
const MESI_SENZA_DATE = 6;

export type StatoMese =
  /** Mese chiuso con la sua fotografia di fine mese. */
  | "fotografato"
  /** Il mese di oggi: punto provvisorio, cambia fino all'ultimo giorno. */
  | "in_corso"
  /** Mese chiuso fra due fotografie, senza la sua: la linea lo attraversa, il punto non c'è. */
  | "mancante"
  /** Prima della prima fotografia: il cantiere c'era, lo storico no. */
  | "prima"
  | "futuro";

export interface PuntoUtile {
  mese: string;
  stato: StatoMese;
  /** Utile previsto dal piano com'era in quel mese; dopo l'ultimo dato resta quello (è l'obiettivo). */
  previsto: number | null;
  /** Utile stimato a fine lavori, fotografato a fine mese. Solo sui mesi chiusi. */
  stimato: number | null;
  /** Il tratto provvisorio: l'ultimo mese chiuso e il mese in corso. */
  inCorso: number | null;
  /** Ricavi e costi della stima finale di quel mese (per il fumetto). */
  ricavi: number | null;
  costi: number | null;
  /** Utile del mese meno previsto. */
  differenza: number | null;
}

export interface SerieUtile {
  punti: PuntoUtile[];
  /** Inizio e fine vengono dalle voci del piano (false: il piano non ha mesi, asse dai soli dati). */
  conDatePiano: boolean;
  /** Mesi chiusi con la fotografia. */
  chiusi: number;
  /** Il punto più recente con un utile: il mese in corso se c'è, altrimenti l'ultima fotografia. */
  ultimo: PuntoUtile | null;
  /** Mesi chiusi rimasti senza fotografia in mezzo allo storico. */
  mancanti: number;
}

export interface VocePeriodo { mese: string | null; durataMesi: number }

export interface DatiSerieUtile {
  fotografie: readonly FotografiaPiano[];
  /** Le voci del piano in vista: dicono quando il cantiere comincia e finisce. */
  voci?: readonly VocePeriodo[] | null;
  /** «2026-12-18» o «2026-12». */
  oggi: string;
  /** I numeri del piano adesso, se sono già in pagina: diventano il punto del mese in corso. */
  vivo?: Importi | null;
}

/** Primo e ultimo mese toccati dalle voci del piano; null se nessuna voce ha un mese. */
export function periodoDelPiano(voci: readonly VocePeriodo[] | null | undefined): { inizio: string; fine: string } | null {
  let inizio: number | null = null;
  let fine: number | null = null;
  for (const v of voci ?? []) {
    if (!v.mese || !MESE.test(v.mese)) continue;
    const da = indice(v.mese);
    const a = da + Math.max(1, Math.round(v.durataMesi || 1)) - 1;
    inizio = inizio === null ? da : Math.min(inizio, da);
    fine = fine === null ? a : Math.max(fine, a);
  }
  return inizio === null || fine === null ? null : { inizio: daIndice(inizio), fine: daIndice(fine) };
}

export function serieUtileMensile({ fotografie, voci, oggi, vivo }: DatiSerieUtile): SerieUtile {
  const meseOggi = oggi.slice(0, 7);
  const perMese = new Map<string, FotografiaPiano>();
  for (const f of fotografie) if (MESE.test(f.mese)) perMese.set(f.mese, f);
  const mesiFoto = [...perMese.keys()].sort();
  const piano = periodoDelPiano(voci);
  const conDati = mesiFoto.length > 0 || !!vivo;
  if (!piano && !conDati) return { punti: [], conDatePiano: false, chiusi: 0, ultimo: null, mancanti: 0 };

  const estremi = [...mesiFoto, ...(conDati && MESE.test(meseOggi) ? [meseOggi] : [])];
  if (piano) estremi.push(piano.inizio, piano.fine);
  estremi.sort();
  const inizio = estremi[0];
  let fine = estremi[estremi.length - 1];
  if (!piano && indice(fine) - indice(inizio) + 1 < MESI_SENZA_DATE) fine = aggiungiMesi(inizio, MESI_SENZA_DATE - 1);
  // Un asse troppo lungo si accorcia tenendo la fine, dove stanno i dati di adesso.
  const lunghezza = Math.min(indice(fine) - indice(inizio) + 1, MESI_MASSIMI);
  const primo = aggiungiMesi(fine, -(lunghezza - 1));
  const primaFoto = mesiFoto[0] ?? null;

  let previstoCorrente: number | null = null;
  const punti: PuntoUtile[] = [];
  for (let i = 0; i < lunghezza; i++) {
    const mese = aggiungiMesi(primo, i);
    const foto = perMese.get(mese) ?? null;
    // Il mese di oggi è provvisorio anche se è già stato fotografato a mano.
    const fonte: Importi | null = mese === meseOggi ? vivo ?? foto : foto;
    const stato: StatoMese = mese === meseOggi
      ? "in_corso"
      : mese > meseOggi ? (foto ? "fotografato" : "futuro")
        : foto ? "fotografato" : primaFoto && mese > primaFoto ? "mancante" : "prima";
    if (fonte) previstoCorrente = utilePrevisto(fonte);
    const utile = fonte ? utileStimato(fonte) : null;
    punti.push({
      mese,
      stato,
      previsto: previstoCorrente,
      stimato: stato === "fotografato" ? utile : null,
      inCorso: stato === "in_corso" ? utile : null,
      ricavi: fonte ? arrotonda(fonte.ricaviStima) : null,
      costi: fonte ? arrotonda(fonte.costiStima) : null,
      differenza: fonte ? scostamentoUtile(fonte) : null,
    });
  }

  // Il tratteggio del mese in corso parte dall'ultimo mese chiuso.
  const corrente = punti.find((p) => p.stato === "in_corso" && p.inCorso !== null) ?? null;
  const chiusiPrima = punti.filter((p) => p.stimato !== null && (!corrente || p.mese < corrente.mese));
  const ultimoChiuso = chiusiPrima.at(-1) ?? null;
  if (corrente && ultimoChiuso) ultimoChiuso.inCorso = ultimoChiuso.stimato;

  const chiusi = punti.filter((p) => p.stimato !== null);
  return {
    punti,
    conDatePiano: !!piano,
    chiusi: chiusi.length,
    ultimo: corrente ?? chiusi.at(-1) ?? null,
    mancanti: punti.filter((p) => p.stato === "mancante").length,
  };
}

/** Le etichette dell'asse: sempre il primo e l'ultimo mese, in mezzo quante ne entrano. */
export function tacchePerLarghezza(mesi: readonly string[], quante: number): string[] {
  if (mesi.length <= Math.max(2, quante)) return [...mesi];
  const passo = Math.ceil((mesi.length - 1) / Math.max(1, quante - 1));
  const scelte = mesi.filter((_, i) => i % passo === 0);
  const ultimo = mesi[mesi.length - 1];
  // L'ultima tacca regolare troppo vicina alla fine lascia il posto alla fine.
  if (scelte[scelte.length - 1] !== ultimo) {
    if ((mesi.length - 1) % passo < passo / 2) scelte.pop();
    scelte.push(ultimo);
  }
  return scelte;
}
