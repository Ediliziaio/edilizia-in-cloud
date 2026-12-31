import { supabase } from "@/integrations/supabase/client";

type RigaPrenotata = { stock_item_id: string | null; quantity: number | null; fulfillment_status: string | null; warehouse_reserved_quantity: number | null };

/** Quanto la commessa tiene da parte di ogni articolo: la stessa regola di `warehouse_effective_reserve_v2`. */
export function sommaPrenotato(righe: RigaPrenotata[]): Map<string, number> {
  const somma = new Map<string, number>();
  for (const r of righe) {
    if (!r.stock_item_id || r.fulfillment_status !== "received") continue;
    somma.set(r.stock_item_id, (somma.get(r.stock_item_id) ?? 0) + Math.max(0, Number(r.warehouse_reserved_quantity ?? r.quantity ?? 0)));
  }
  return somma;
}

export async function leggiPrenotatoCommessa(orderId: string): Promise<Map<string, number>> {
  const { data, error } = await supabase.from("order_items")
    .select("stock_item_id, quantity, fulfillment_status, warehouse_reserved_quantity")
    .eq("order_id", orderId).eq("fulfillment_status", "received").limit(1000);
  if (error) throw error;
  return sommaPrenotato(data ?? []);
}

/** Per la sua commessa è disponibile il libero più ciò che è già da parte per lei. */
export const disponibilePerCommessa = (articolo: { id: string; quantity_available: number | null }, prenotato: ReadonlyMap<string, number> | undefined) =>
  Number((Math.max(0, Number(articolo.quantity_available ?? 0)) + (prenotato?.get(articolo.id) ?? 0)).toPrecision(15));
