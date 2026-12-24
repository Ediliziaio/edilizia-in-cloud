/**
 * Le proposte di collegamento fra un documento di trasporto e gli ordini d'acquisto.
 *
 * Il totale di un ordine è un costo e lo vede solo chi vede i costi. Nella proposta sta in tre punti: l'etichetta,
 * il riepilogo e la spiegazione, che il modello scrive confrontando proprio i totali. Le copie salvate (archivio
 * delle analisi, storico delle proposte, nota dell'allegato) le legge tutta l'azienda: ci vanno sempre senza importi.
 */
export interface PropostaOrdine {
  label: string;
  summary: { oda_number?: unknown; supplier_name?: unknown; total_eur?: unknown };
  reasoning: string;
}

/** Al posto della spiegazione del modello: un testo libero non si può ripulire con certezza dagli importi. */
export const SPIEGAZIONE_SENZA_IMPORTI = "Punteggio ottenuto confrontando i dati del documento con quelli dell'ordine.";

/** Senza `totale` l'etichetta non parla d'importi. Un ordine col totale vuoto resta «€0», come è sempre stato. */
export function etichettaOrdine(numero: unknown, fornitore: unknown, totale?: number | null): string {
  const base = `OdA ${numero} · ${fornitore}`;
  return totale === undefined ? base : `${base} · €${(totale ?? 0).toLocaleString("it-IT")}`;
}

/** La stessa proposta, coi punteggi e l'ordine di prima, senza nessun importo. */
export function propostaSenzaImporti<T extends PropostaOrdine>(proposta: T): T {
  return {
    ...proposta,
    label: etichettaOrdine(proposta.summary.oda_number, proposta.summary.supplier_name),
    summary: { ...proposta.summary, total_eur: null },
    reasoning: SPIEGAZIONE_SENZA_IMPORTI,
  };
}
