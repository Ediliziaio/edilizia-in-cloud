/**
 * Quanto materiale resta da comprare, commessa per commessa, con lo stato vero di ordini e bolle (`magazzino_righe`).
 * Serve alla stima a fine lavori: dividere tutti i costi per l'avanzamento ricomprava anche la merce già arrivata.
 */
import { righeMagazzino } from "@/lib/magazzino/righeMagazzino";
import { readAllOrderRows } from "@/lib/orders/listScope";

export interface MaterialiDaComprare {
  /** Costo di ciò che manca, al prezzo d'acquisto della riga, senza IVA. */
  costo: number;
  /** Qualche riga da comprare non ha un prezzo: quanto manca non si sa. */
  senzaPrezzo: boolean;
}

interface RigaDaComprare {
  order_id: string;
  da_comprare: number | string | null;
  purchase_price: number | string | null;
}

/** Una commessa senza righe di materiale non compare: non vuol dire che non le serva niente. */
export function sommaMaterialiDaComprare(righe: readonly RigaDaComprare[]): Map<string, MaterialiDaComprare> {
  const perCommessa = new Map<string, MaterialiDaComprare>();
  for (const riga of righe) {
    const somma = perCommessa.get(riga.order_id) ?? { costo: 0, senzaPrezzo: false };
    const manca = Number(riga.da_comprare);
    const prezzo = Number(riga.purchase_price);
    if (riga.da_comprare === null || !Number.isFinite(manca)) somma.senzaPrezzo = true;
    else if (manca > 0) {
      if (prezzo > 0) somma.costo = Math.round((somma.costo + manca * prezzo) * 100) / 100;
      else somma.senzaPrezzo = true;
    }
    perCommessa.set(riga.order_id, somma);
  }
  return perCommessa;
}

const BLOCCO = 100;

export async function leggiMaterialiDaComprare(companyId: string, orderIds: readonly string[]): Promise<Map<string, MaterialiDaComprare>> {
  const righe: RigaDaComprare[] = [];
  for (let i = 0; i < orderIds.length; i += BLOCCO) {
    righe.push(...await readAllOrderRows((da, a) => righeMagazzino(companyId, "id, order_id, da_comprare, purchase_price")
      .in("order_id", orderIds.slice(i, i + BLOCCO)).order("id").range(da, a) as unknown as
      PromiseLike<{ data: RigaDaComprare[] | null; error: unknown }>));
  }
  return sommaMaterialiDaComprare(righe);
}
