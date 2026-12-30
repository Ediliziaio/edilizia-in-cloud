import type { SupabaseClient } from "@supabase/supabase-js";

export interface ConflittiMezzo {
  /** Prenotazioni sovrapposte che chi guarda può leggere. */
  totale: number;
  /** Nome dei cantieri, uno per commessa. */
  cantieri: string[];
}

/**
 * Altri cantieri dove il mezzo è già prenotato nel periodo.
 * Il limite di visibilità è del server: la regola di lettura di `mezzi_piani_cantiere` dà solo le
 * prenotazioni delle commesse che l'utente vede, e `orders_visibili` (security_invoker) solo quelle
 * commesse. Qui non si filtra niente in più: un cantiere che non si può vedere non arriva affatto.
 */
export async function leggiCantieriInConflitto(
  db: Pick<SupabaseClient, "from">,
  p: { companyId: string; mezzoId: string; orderId: string; dal: string; al: string | null | undefined },
  signal?: AbortSignal,
): Promise<ConflittiMezzo> {
  let richiesta = db.from("mezzi_piani_cantiere").select("order_id", { count: "exact" })
    .eq("company_id", p.companyId).eq("mezzo_id", p.mezzoId).neq("order_id", p.orderId)
    .eq("annullato", false).is("rientrato_il", null).or(`al.is.null,al.gte.${p.dal}`);
  if (p.al) richiesta = richiesta.lte("dal", p.al);
  const { data, count, error } = await richiesta.limit(200).abortSignal(signal as AbortSignal);
  if (error || !data || count == null) throw error ?? new Error("Conteggio non disponibile");
  const ids = [...new Set((data as { order_id: string }[]).map(r => r.order_id))];
  if (!ids.length) return { totale: count, cantieri: [] };
  const commesse = await db.from("orders_visibili").select("id,order_code,client_name,description")
    .eq("company_id", p.companyId).in("id", ids).abortSignal(signal as AbortSignal);
  if (commesse.error || !commesse.data) throw commesse.error ?? new Error("Cantieri non disponibili");
  const cantieri = (commesse.data as { order_code: string | null; client_name: string | null; description: string | null }[])
    .map(c => [c.order_code, c.client_name || c.description].filter(Boolean).join(" · "))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "it"));
  return { totale: count, cantieri };
}
