/**
 * Le offerte delle ditte a parità di perimetro: stesse voci e stesse quantità, più i costi fissi che la ditta
 * chiede fuori dalle voci (trasporto, ponteggio…). Il prezzo unitario più basso da solo inganna: 22 €/m² più
 * 150 € fissi su 100 m² costa più di 23 €/m². Chi non copre tutto ha un totale parziale, mai «il più basso».
 */
export interface OffertaVoce { dittaId: string; quantita: number; prezzo: number }
export interface TotaleDitta {
  dittaId: string; voci: number; fissi: number; totale: number;
  /** Righe del confronto senza prezzo di questa ditta, e righe quotate per meno della quantità chiesta. */
  mancanti: number; ridotte: number; completa: boolean;
  /** Quanto costa in più della migliore offerta completa; null se questa è parziale. */
  differenza: number | null;
}

export function totaliConfronto(righe: readonly (readonly OffertaVoce[])[], ditte: readonly string[], fissi: Readonly<Record<string, number>> = {}): TotaleDitta[] {
  const totali = ditte.map((dittaId) => {
    let voci = 0, mancanti = 0, ridotte = 0;
    for (const riga of righe) {
      const base = Math.max(...riga.map((o) => o.quantita));
      // Con più offerte della stessa ditta vale la più completa; a pari quantità, la meno cara.
      const sua = riga.filter((o) => o.dittaId === dittaId).sort((a, b) => b.quantita - a.quantita || a.prezzo - b.prezzo)[0];
      if (!sua) { mancanti++; continue; }
      if (sua.quantita < base) ridotte++;
      voci += Math.round((Math.round(sua.quantita * 1000) * Math.round(sua.prezzo * 100)) / 1000);
    }
    const extra = Math.round((fissi[dittaId] ?? 0) * 100);
    return { dittaId, voci: voci / 100, fissi: extra / 100, totale: (voci + extra) / 100, mancanti, ridotte, completa: !mancanti && !ridotte };
  });
  const migliore = Math.min(...totali.filter((d) => d.completa).map((d) => d.totale));
  return totali.map((d) => ({ ...d, differenza: d.completa ? Math.round((d.totale - migliore) * 100) / 100 : null }));
}
