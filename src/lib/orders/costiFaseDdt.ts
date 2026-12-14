import type { RigaAcquisto } from "./economiaFasi";

export type AcquistoFase = RigaAcquisto & { id: string };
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
