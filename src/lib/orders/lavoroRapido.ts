import { supabase } from "@/integrations/supabase/client";
import { payloadCommessaVeloce } from "./commessaVeloce";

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
export async function creaLavoroRapido(p: NuovoLavoroRapido): Promise<string> {
  if (!p.companyId || !p.customerId) throw new Error("Scegli il committente del lavoro.");
  if (!p.descrizione.trim() || p.descrizione.trim().length > 500) throw new Error("Inserisci una descrizione del lavoro entro 500 caratteri.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.giorno)) throw new Error("Inserisci il giorno del lavoro.");
  const { data, error } = await supabase.rpc("create_order_atomic", {
    p_order_data: payloadCommessaVeloce({ clienteId: p.customerId, clienteNuovo: null,
      descrizione: p.descrizione, indirizzo: p.indirizzo, dal: p.giorno, al: null,
    }, p.companyId, p.customerId, p.requestId),
    p_items: [], p_installments: [],
  });
  if (error) {
    if (/^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(error.code ?? "")) throw new LavoroRapidoRifiutato(error.message);
    throw error;
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || typeof data.id !== "string") {
    throw new Error("Non riesco a recuperare la commessa creata. Riprova l'apertura.");
  }
  return data.id;
}
