import { supabase } from "@/integrations/supabase/client";
import { withClientTimeout } from "@/lib/query-timeout";
import { SyncDeferredError, SyncPermanentError, syncQueue, type CampoSyncResult } from "./sync-queue";

/** Il materiale avanzato che torna in magazzino. Un tipo di invio suo: una scheda vecchia non lo scambia per un prelievo. */
export interface ResoInCoda {
  company_id: string;
  user_id: string;
  order_id: string;
  nomeCantiere: string;
  note: string;
  righe: { stock_item_id: string; name: string; unita: string | null; quantita: number }[];
}

export interface MaterialeDaRiportare {
  stock_item_id: string;
  nome: string;
  unita_misura: string | null;
  magazzino: string | null;
  /** Il massimo che può tornare adesso. */
  rendibile: number;
  /** Dichiarato usato nei rapportini che aspettano l'ufficio. */
  giaUsato: number;
  /** L'avanzo vero, da mettere già scritto: il rendibile senza ciò che è dichiarato usato. */
  proposto: number;
}

const preciso = (n: number) => Number(n.toPrecision(15));

/** Toglie ciò che il server non sa ancora: i resi fermi sul telefono e il materiale usato nel rapportino aperto. */
export function materialiDaRiportare(
  righe: ReadonlyArray<{ stock_item_id: string; nome: string; unita_misura: string | null; magazzino: string | null; rendibile: number; gia_usato?: number | null }>,
  inCoda: ReadonlyMap<string, number>,
  usatiOra: (articolo: { stock_item_id: string; unita_misura: string | null }) => number,
): MaterialeDaRiportare[] {
  return righe.map(({ stock_item_id, nome, unita_misura, magazzino, rendibile, gia_usato }) => {
    const resta = Math.max(0, preciso(Number(rendibile) - (inCoda.get(stock_item_id) ?? 0) - usatiOra({ stock_item_id, unita_misura })));
    const giaUsato = Number(gia_usato) || 0;
    return { stock_item_id, nome, unita_misura, magazzino, rendibile: resta, giaUsato, proposto: Math.max(0, preciso(resta - giaUsato)) };
  });
}

/** Ogni reso ha il suo identificativo: il server lo riconosce e un doppio invio non conta due volte. */
export async function accodaReso(payload: ResoInCoda): Promise<void> {
  const operationId = crypto.randomUUID();
  await syncQueue.enqueue<ResoInCoda>({ type: "reso", operationId, dedupKey: operationId, payload });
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
