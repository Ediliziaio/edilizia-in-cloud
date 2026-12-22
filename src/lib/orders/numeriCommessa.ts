/**
 * I numeri della commessa in due righe (31/10/2026, richiesta di Florin):
 * PREVISTO, quello che il contratto prometteva, e REALE, quello che è
 * successo finora. Ogni numero viene da UNA fonte che la pagina usa già:
 *
 * - ricavo: l'imponibile della commessa (la stessa base di v_ordine_marginalita);
 * - costo previsto: le lavorazioni (economiaFasi: assegnazioni, righe
 *   collegate, voci del preventivo/computo) più le provvigioni, che si
 *   conoscono già alla firma;
 * - costi sostenuti e margine reale: v_ordine_marginalita (costi registrati
 *   davvero: acquisti emessi, magazzino, manodopera, ditte, costi diretti…);
 * - da pagare: i costi registrati e non ancora pagati (useEsposizioneCommessa,
 *   lo stesso numero della cassa), IVA compresa.
 *
 * Qui non si somma niente due volte: si confrontano soltanto.
 *
 * A metà lavori il margine reale è ottimista per forza (ricavo intero, costi
 * fin qui): per questo c'è anche la STIMA A FINE LAVORI, in cui i costi sono
 * il più alto tra sostenuti e previsti. Finché si spende meno del previsto si
 * conta il previsto (il resto arriverà); quando lo si supera, il reale.
 *
 * 18/12/2026: la stima ignorava i CONTRATTI DI SUBAPPALTO non ancora maturati.
 * Su ORD-2026-001 (Demo 2) diceva +4.699,80 € con un subappalto da 28.000 € a
 * contratto e maturato zero: quei soldi sono già firmati, a fine lavori il
 * costo non può stare sotto «costi reali + impegni non maturati». Gli ordini
 * d'acquisto aperti NON vanno passati qui: sono già dentro i costi reali.
 */

/**
 * La parte dei contratti di subappalto non ancora maturata, senza IVA.
 * commessa_quadro_pagamenti restituisce contratto e maturato già con l'IVA
 * (tranne in reverse charge): qui si torna all'imponibile, la base dei costi.
 */
export function subappaltiNonMaturati(
  uscite: ReadonlyArray<{ origine_tipo: string; contratto: number | null; maturato_lordo: number | null; iva_pct?: number | null; reverse_charge?: boolean | null }>,
): number {
  const totale = uscite.reduce((somma, u) => {
    if (u.origine_tipo !== "subappalto" || !u.contratto || u.contratto <= 0) return somma;
    const fattoreIva = u.reverse_charge ? 1 : 1 + Math.max(0, Number(u.iva_pct) || 0) / 100;
    return somma + Math.max(0, u.contratto - (Number(u.maturato_lordo) || 0)) / fattoreIva;
  }, 0);
  return Math.round(totale * 100) / 100;
}

export interface PrevistoCommessa {
  costo: number;
  margine: number;
  marginePct: number | null;
  /** Lavorazioni senza un costo previsto: il previsto è parziale. */
  lavorazioniSenzaPrevisto: number;
}

export interface NumeriCommessa {
  /** null = non c'è un costo previsto da confrontare. */
  previsto: PrevistoCommessa | null;
  reale: { costi: number; margine: number; marginePct: number | null };
  /** Costi reali meno costo previsto: sopra zero si spende più del previsto. */
  scostamento: number | null;
  /** null senza previsto e senza impegni non maturati. */
  aFinire: {
    costo: number;
    margine: number;
    marginePct: number | null;
    /** Previsto ancora da spendere (mai sotto zero). */
    residuo: number;
    /** Quanto del previsto è già speso, in % (può superare 100). null senza previsto. */
    spesoPct: number | null;
    /** Contratti firmati non ancora maturati, già dentro `costo`. */
    impegniNonMaturati: number;
    /** I costi certi (reali + impegni non maturati) superano il previsto: il budget è già sforato. */
    oltrePrevisto: boolean;
    /**
     * Manca il previsto di tutte o di alcune lavorazioni: `costo` è un minimo
     * e `margine` il massimo possibile, non una stima.
     */
    incompleta: boolean;
  } | null;
}

const centesimi = (n: number) => Math.round(n * 100) / 100;
// Niente arrotondamento qui (09/12/2026): arrotondare a un decimale PRIMA di mostrare il numero
// trasformava 99,9645 in 100, e nessun formattatore poteva più accorgersene. La percentuale esce
// com'è e la arrotonda chi la scrive (percentualeSincera), che sa non spacciare un 99,96 per «100 %».
const pct = (margine: number, ricavo: number) => (ricavo > 0 ? (margine / ricavo) * 100 : null);

export function numeriCommessa(input: {
  ricavo: number;
  costoPrevistoLavorazioni: number;
  lavorazioniSenzaPrevisto: number;
  provvigioni: number;
  costiReali: number;
  margineReale: number;
  /**
   * Impegni firmati e non ancora maturati (subappaltiNonMaturati). Mai gli
   * ordini d'acquisto aperti: quelli sono già nei costi reali.
   */
  impegniNonMaturati?: number;
}): NumeriCommessa {
  const ricavo = Math.max(0, input.ricavo || 0);
  const lavori = Math.max(0, input.costoPrevistoLavorazioni || 0);
  const previsto = lavori > 0
    ? (() => {
      const costo = centesimi(lavori + Math.max(0, input.provvigioni || 0));
      const margine = centesimi(ricavo - costo);
      return { costo, margine, marginePct: pct(margine, ricavo), lavorazioniSenzaPrevisto: input.lavorazioniSenzaPrevisto };
    })()
    : null;
  const costi = centesimi(input.costiReali || 0);
  const margine = centesimi(input.margineReale || 0);
  const impegni = centesimi(Math.max(0, input.impegniNonMaturati || 0));
  // Quello che a fine lavori si sarà speso di sicuro: il già registrato più il già firmato.
  const certi = centesimi(costi + impegni);
  const aFinire = previsto || impegni > 0
    ? (() => {
      const costo = Math.max(certi, previsto?.costo ?? 0);
      const m = centesimi(ricavo - costo);
      return {
        costo, margine: m, marginePct: pct(m, ricavo),
        residuo: previsto ? centesimi(Math.max(0, previsto.costo - costi)) : 0,
        spesoPct: previsto ? Math.round((costi / previsto.costo) * 100) : null,
        impegniNonMaturati: impegni,
        oltrePrevisto: !!previsto && certi > previsto.costo,
        incompleta: !previsto || (input.lavorazioniSenzaPrevisto || 0) > 0,
      };
    })()
    : null;
  return {
    previsto,
    reale: { costi, margine, marginePct: pct(margine, ricavo) },
    scostamento: previsto ? centesimi(costi - previsto.costo) : null,
    aFinire,
  };
}
