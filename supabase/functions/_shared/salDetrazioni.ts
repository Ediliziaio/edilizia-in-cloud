/**
 * Dal certificato di pagamento, che è cumulativo, alle detrazioni del solo periodo (23/12/2026).
 *
 * Una funzione sola per la scheda della commessa, il verbale stampato e l'email che accompagna il link di firma:
 * il verbale «Solo periodo» scriveva una riga unica («Detrazioni e conguagli») e l'email metteva accanto i lavori
 * dall'inizio e il netto di questo SAL, due numeri che fra loro non tornano.
 *
 * Modulo puro, senza import: lo usano src/ e le edge function.
 */
export interface CertificatoCumulativo {
  ritenuta_pct: number;
  ritenuta: number;
  recupero_anticipazione: number;
  altre_detrazioni: number;
  /** Rinviato al certificato dopo (arrotondamento del netto). */
  rinviato?: number | null;
  netto: number;
}

/** Una riga tra i nuovi lavori e il netto: `label` è la frase in italiano, `chiave` e `valori` servono a tradurla. */
export interface DetrazionePeriodo { label: string; chiave: string; valori: Record<string, string | number>; amount: number }

const tondo = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Le detrazioni del periodo, senza ricalcolare il netto: quello che non si spiega è una riga di conguaglio. */
export function detrazioniDelPeriodo(nuoviLavori: number, corrente: CertificatoCumulativo, precedente: CertificatoCumulativo | null, haSalPrecedente: boolean): DetrazionePeriodo[] {
  const righe: DetrazionePeriodo[] = [];
  const riga = (label: string, amount: number) => righe.push({ label, chiave: label, valori: {}, amount });
  if (precedente || !haSalPrecedente) {
    const pctRitenuta = String(Number(corrente.ritenuta_pct) || 0).replace(".", ",");
    righe.push({ label: `Ritenuta ${pctRitenuta}% del periodo`, chiave: "Ritenuta {pct}% del periodo", valori: { pct: pctRitenuta },
      amount: tondo((precedente?.ritenuta ?? 0) - corrente.ritenuta) });
    riga("Recupero anticipo del periodo", tondo((precedente?.recupero_anticipazione ?? 0) - corrente.recupero_anticipazione));
    riga("Altre detrazioni del periodo", tondo((precedente?.altre_detrazioni ?? 0) - corrente.altre_detrazioni));
  }
  if (precedente?.rinviato) riga("Rinviato dal SAL precedente", precedente.rinviato);
  if (corrente.rinviato) riga("Rinviato al prossimo SAL", -corrente.rinviato);
  const differenza = tondo(corrente.netto - nuoviLavori - righe.reduce((somma, voce) => somma + voce.amount, 0));
  if (differenza) riga("Conguaglio rispetto ai SAL precedenti", differenza);
  return righe.filter(voce => voce.amount !== 0);
}
