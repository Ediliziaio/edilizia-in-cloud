import { supabase } from "@/integrations/supabase/client";
import { filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";

/** Oltre, l'indirizzo della richiesta diventa troppo lungo: chi cerca «a» trova comunque per codice e cantiere. */
const MASSIMO_CLIENTI = 100;

/** Il cliente collegato alla commessa: la pagina «Nuova Commessa» scrive questo e lascia `client_name` vuoto. */
export const CLIENTE_COLLEGATO = "customer:profiles!orders_customer_id_fkey(first_name,last_name)";
export type ClienteCollegato = { first_name: string | null; last_name: string | null } | null;
export const nomeClienteCollegato = (c: ClienteCollegato | undefined): string | null =>
  [c?.first_name, c?.last_name].map((v) => v?.trim()).filter(Boolean).join(" ") || null;

/**
 * Le condizioni `.or()` per cercare una commessa: ogni parola in uno dei campi della commessa oppure nel nome del
 * cliente collegato. Se i clienti non si leggono si cerca nei campi, come prima.
 */
export async function filtriRicercaCommesse(companyId: string, testo: string, campi: readonly string[]): Promise<string[]> {
  const condizioni = filtriRicercaParole(testo, campi);
  if (!condizioni.length) return condizioni;
  const perParola = await Promise.all(filtriRicercaParole(testo, ["first_name", "last_name"]).map(async (filtro) => {
    const { data } = await supabase.from("profiles").select("id").eq("company_id", companyId).or(filtro).limit(MASSIMO_CLIENTI);
    return (data ?? []).map((c) => c.id);
  }));
  return condizioni.map((c, i) => (perParola[i]?.length ? `${c},customer_id.in.(${perParola[i].join(",")})` : c));
}
