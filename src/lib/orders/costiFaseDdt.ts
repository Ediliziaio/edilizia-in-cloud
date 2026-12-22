import type { RigaAcquisto } from "./economiaFasi";

export type AcquistoFase = RigaAcquisto & { id: string };
export type RigaOdaFase = AcquistoFase & { purchase_order_id: string };
export type RegistrazioneOda = {
  id: string;
  purchase_order_id: string;
  order_work_phase_id: string | null;
  amount: number;
};

// La fase di un acquisto extra può essere indicata sul costo anche se non esiste
// un articolo di contratto. Mai aggiungere la fattura alle righe già valorizzate,
// neppure per gli ordini misti, dove la quota extra non è separabile con certezza.
export function ordiniSenzaArticoli(righe: RigaOdaFase[]) {
  const ids = new Set(righe.map(r => r.purchase_order_id));
  for (const r of righe) if (r.order_item_id) ids.delete(r.purchase_order_id);
  return ids;
}

export function registrazioniPerFase(ids: ReadonlySet<string>, costi: RegistrazioneOda[]) {
  const visti = new Set<string>();
  return costi.flatMap(c => {
    if (!ids.has(c.purchase_order_id) || visti.has(c.id)) return [];
    visti.add(c.id);
    return [{ phase_id: c.order_work_phase_id, importo: Number(c.amount) }];
  });
}

export type CostoDdt = { acquisto: string; quantita: number; importo: number };

/** Una sola base di costo per acquisto. L'ordine resta il riferimento per righe incerte. */
export function acquistiPerFase(righe: AcquistoFase[], valori: CostoDdt[]): RigaAcquisto[] {
  const indice = new Map<string, CostoDdt | null>();
  for (const v of valori) indice.set(v.acquisto, indice.has(v.acquisto) ? null : v);
  return righe.map(r => {
    const v = indice.get(r.id);
    const quantity = Number(r.quantity ?? 0);
    const confermato = v && quantity > 0 && Number(v.quantita) === quantity
      && Number.isFinite(Number(v.importo)) && Number(v.importo) > 0;
    return {
      order_item_id: r.order_item_id,
      quantity,
      line_total: confermato ? Number(v.importo) : Number(r.line_total ?? 0),
    };
  });
}
