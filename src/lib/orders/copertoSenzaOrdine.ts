/**
 * La merce che copre una riga di commessa senza passare da un ordine d'acquisto. Un ordine non è mai obbligatorio.
 *
 *   - Arrivata con una bolla senza ordine, o ricevuta a mano: il ricevuto sta solo sulla riga. Quando l'ordine c'è, la
 *     stessa consegna scrive il ricevuto sulla riga E sull'ordine: qui conta solo quello in più, mai due volte.
 *   - Messa da parte dalla scorta del magazzino per la commessa, o già uscita per lei.
 *
 * Se l'ordine usa un'altra unità di misura le quantità non si confrontano, e l'arrivato in più non si calcola.
 * La stessa regola è nel database, in _materiali_riconciliazione_righe (migrazione 20300125090300).
 */
export interface RigaCoperta {
  quantity_received?: number | null;
  stock_item_id?: string | null;
  warehouse_supply_quantity?: number | null;
}

const positiva = (valore: unknown) => {
  const n = Number(valore);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function copertoSenzaOrdine(riga: RigaCoperta, ricevutoDagliOrdini: number, unitaDiverse: boolean) {
  return {
    arrivato: unitaDiverse ? 0 : Math.round(Math.max(0, positiva(riga.quantity_received) - ricevutoDagliOrdini) * 1_000_000) / 1_000_000,
    daScorta: riga.stock_item_id ? positiva(riga.warehouse_supply_quantity) : 0,
  };
}
