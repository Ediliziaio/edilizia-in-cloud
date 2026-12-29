/**
 * Toglie le righe di commesse nel cestino, o che chi legge non può vedere. Le commesse si chiedono per numero, una
 * volta sola: con `order:orders!inner(deleted_at)` il database ricontrolla i permessi su TUTTE le commesse per ogni
 * riga letta. Il 29/12/2026 diciotto rapportini da approvare costavano 5,9 secondi (a volte l'errore degli 8); così 0,05.
 */
import { supabase } from "@/integrations/supabase/client";
import { raccogliALotti } from "@/lib/lottiDiId";

export async function soloCommesseAttive<T extends { order_id: string | null }>(righe: T[], signal: AbortSignal): Promise<T[]> {
  const ids = [...new Set(righe.flatMap((r) => (r.order_id ? [r.order_id] : [])))];
  const attive = await raccogliALotti<string, { id: string }>(ids, async (lotto) => {
    const { data, error } = await supabase.from("orders").select("id").in("id", lotto).is("deleted_at", null).abortSignal(signal);
    if (error) throw error;
    return data ?? [];
  });
  const vive = new Set(attive.map((o) => o.id));
  return righe.filter((r) => !!r.order_id && vive.has(r.order_id));
}
