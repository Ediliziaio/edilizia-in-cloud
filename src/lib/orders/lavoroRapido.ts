import { supabase } from "@/integrations/supabase/client";
import { payloadCommessaVeloce } from "./commessaVeloce";
import { createAuthorizedOrder } from "@/lib/authorization/orders";

export interface NuovoLavoroRapido {
  companyId: string;
  customerId: string;
  descrizione: string;
  indirizzo: string;
  giorno: string;
  requestId: string;
}

/** Un rifiuto esplicito del database annulla la transazione: i dati si possono correggere. */
export class LavoroRapidoRifiutato extends Error {}

/** La stessa creazione atomica della commessa ordinaria: permessi, numerazione e recupero dei retry. */
export async function creaLavoroRapido(
  p: NuovoLavoroRapido,
  scoped = false,
): Promise<string> {
  if (!p.companyId || !p.customerId)
    throw new Error("Scegli il committente del lavoro.");
  if (!p.descrizione.trim() || p.descrizione.trim().length > 500)
    throw new Error(
      "Inserisci una descrizione del lavoro entro 500 caratteri.",
    );
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.giorno))
    throw new Error("Inserisci il giorno del lavoro.");
  const payload = payloadCommessaVeloce(
    {
      clienteId: p.customerId,
      clienteNuovo: null,
      descrizione: p.descrizione,
      indirizzo: p.indirizzo,
      dal: p.giorno,
      al: null,
    },
    p.companyId,
    p.customerId,
    p.requestId,
  );
  let data: unknown;
  let error: { code?: string; message: string } | null = null;
  if (scoped) {
    try {
      data = await createAuthorizedOrder({
        companyId: p.companyId,
        data: payload,
        items: [],
        installments: [],
      });
    } catch (e) {
      if (
        e &&
        typeof e === "object" &&
        "code" in e &&
        typeof e.code === "string" &&
        "message" in e &&
        typeof e.message === "string"
      )
        error = { code: e.code, message: e.message };
      else throw e;
    }
  } else {
    const result = await supabase.rpc("create_order_atomic", {
      p_order_data: payload,
      p_items: [],
      p_installments: [],
    });
    data = result.data;
    error = result.error;
  }
  if (error) {
    if (/^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(error.code ?? ""))
      throw new LavoroRapidoRifiutato(error.message);
    throw error;
  }
  if (
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !("id" in data) ||
    typeof data.id !== "string"
  ) {
    throw new Error(
      "Non riesco a recuperare la commessa creata. Riprova l'apertura.",
    );
  }
  return data.id;
}
