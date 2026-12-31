import { supabase } from "@/integrations/supabase/client";
import { withClientTimeout } from "@/lib/query-timeout";
import { SyncDeferredError, SyncPermanentError, type CampoSyncResult } from "./sync-queue";

/** Il materiale avanzato che torna in magazzino. Un tipo di invio suo: una scheda vecchia non lo scambia per un prelievo. */
export interface ResoInCoda {
  company_id: string;
  user_id: string;
  order_id: string;
  nomeCantiere: string;
  note: string;
  righe: { stock_item_id: string; name: string; unita: string | null; quantita: number }[];
}

export async function inviaResoInCoda(payload: ResoInCoda, operationId: string): Promise<CampoSyncResult> {
  const { company_id, user_id, order_id, righe, note } = payload;
  if (!order_id || !Array.isArray(righe) || !righe.length) throw new SyncPermanentError("Reso non leggibile. Registralo di nuovo.");
  const { data, error } = await withClientTimeout(supabase.rpc("campo_magazzino_rendi", {
    p_azienda: company_id,
    p_cantiere: order_id,
    p_righe: righe.map(({ stock_item_id, quantita }) => ({ stock_item_id, quantita })),
    p_note: note?.trim() || null,
    p_richiesta_id: operationId,
  }), "Registrazione reso");
  if (error) {
    if (error.code === "PGRST301" || error.code === "PGRST303") throw new SyncDeferredError("Sessione da rinnovare.");
    if (error.code === "22023" || error.code === "P0001" || error.code === "42501") throw new SyncPermanentError(error.message);
    throw new Error(error.message);
  }
  const esito = data as { id?: unknown; stato?: unknown } | null;
  if (typeof esito?.id !== "string" || (esito.stato !== "richiesto" && esito.stato !== "consegnato" && esito.stato !== "rifiutato")) {
    throw new Error("Il magazzino non ha confermato l’esito del reso.");
  }
  return { tipo: "reso", companyId: company_id, userId: user_id, orderId: order_id, id: esito.id, stato: esito.stato };
}
