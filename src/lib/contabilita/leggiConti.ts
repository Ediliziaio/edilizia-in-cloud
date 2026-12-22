import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import type { ContoContabile } from "./libroGiornale";

/**
 * Il piano dei conti per intero. PostgREST dà al più mille righe per chiamata e non avvisa di averne
 * tagliate: un piano importato da un altro gestionale, con un conto per ogni cliente e fornitore, le
 * supera, e i conti rimasti fuori sparivano da giornale, bilancio e scelte senza una parola.
 * Il codice è unico nell'azienda, quindi l'ordine fra una pagina e l'altra è stabile.
 */
export async function leggiPianoDeiConti(companyId: string): Promise<ContoContabile[]> {
  return await tutteLePagine((da, a) => supabase.from("contabilita_conti").select("*")
    .eq("company_id", companyId).order("codice").range(da, a)) as unknown as ContoContabile[];
}

/** Solo i conti su cui si può scrivere, per le tendine che chiedono «quale conto». Anche qui a pagine. */
export async function leggiContiMovimentabili(companyId: string) {
  return await tutteLePagine((da, a) => supabase.from("contabilita_conti").select("id, codice, descrizione, natura, codice_standard")
    .eq("company_id", companyId).eq("movimentabile", true).eq("attivo", true).order("codice").range(da, a));
}
