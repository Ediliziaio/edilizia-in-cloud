/**
 * Due conti della scheda di un articolo (25/12/2026), fatti sui movimenti già letti: non toccano giacenze né costi.
 */
export interface MovimentoScheda {
  id: string; movement_type: string; quantity: number; notes: string | null; rientro_commessa: boolean;
  orderId: string | null; orderCode: string | null; cliente?: string | null;
}

/** Spostano una quantità fra le righe della stessa commessa: la merce è già uscita, la giacenza non cambia. */
export const eDivisione = (m: Pick<MovimentoScheda, "notes">) => !!m.notes?.startsWith("Divisione tra le fasi:");

/**
 * Quanto c'era dopo ogni movimento, a ritroso dalla giacenza di oggi. I movimenti vanno dal più recente.
 * Una rettifica non dice se ha aggiunto o tolto, e una giacenza sotto zero vuol dire che manca qualcosa:
 * da lì indietro il numero non si sa, e non si scrive.
 */
export function giacenzaDopo(movimenti: MovimentoScheda[], oggi: number): Map<string, number> {
  const dopo = new Map<string, number>();
  let saldo = oggi;
  for (const m of movimenti) {
    dopo.set(m.id, saldo);
    if (eDivisione(m)) continue;
    if (m.movement_type !== "carico" && m.movement_type !== "scarico") break;
    saldo = Math.round((saldo - (m.movement_type === "carico" ? 1 : -1) * Number(m.quantity)) * 1e6) / 1e6;
    if (saldo < 0) break;
  }
  return dopo;
}

export interface Destinazione { chiave: string; orderId: string | null; nome: string; cliente: string | null; quantita: number }

/** Dove è finita la merce uscita: per commessa al netto dei resi, per magazzino d'arrivo, e il resto. */
export function doveFinito(movimenti: MovimentoScheda[]): Destinazione[] {
  const voci = new Map<string, Destinazione>();
  for (const m of movimenti) {
    if (eDivisione(m)) continue;
    const reso = m.movement_type === "carico" && m.rientro_commessa;
    if (m.movement_type !== "scarico" && !reso) continue;
    const magazzino = m.orderId ? null : /^Trasferimento verso (.+)$/.exec(m.notes ?? "")?.[1] ?? null;
    if (reso && !m.orderId) continue;
    const chiave = m.orderId ?? (magazzino ? `magazzino:${magazzino}` : "altro");
    const voce = voci.get(chiave) ?? { chiave, orderId: m.orderId, nome: m.orderId ? m.orderCode ?? "" : magazzino ?? "", cliente: m.cliente ?? null, quantita: 0 };
    voce.quantita = Math.round((voce.quantita + (reso ? -1 : 1) * Number(m.quantity)) * 1e6) / 1e6;
    voci.set(chiave, voce);
  }
  return [...voci.values()].filter((v) => v.quantita > 0).sort((a, b) => Number(a.chiave === "altro") - Number(b.chiave === "altro") || b.quantita - a.quantita);
}

/** Quanto tiene impegnato una riga di commessa: la stessa regola di `warehouse_effective_reserve_v2`, che scrive il totale dell'articolo.
 *  `order_items.quantity_reserved` è la colonna di prima: nessuno la aggiorna più. */
export const impegnoRiga = (r: { fulfillment_status?: string | null; quantity?: number | null; warehouse_reserved_quantity?: number | null }): number =>
  r.fulfillment_status === "received" ? Math.max(Number(r.warehouse_reserved_quantity ?? r.quantity ?? 0), 0) : 0;
