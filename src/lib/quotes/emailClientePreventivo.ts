/**
 * L'email che il preventivo non ha ma la scheda sì (28/12/2026). Il preventivo copia i dati del cliente
 * quando nasce: un'email aggiunta dopo nella scheda non ci arrivava, e restava «—».
 */
import { supabase } from "@/integrations/supabase/client";
import { emailDaMostrare } from "@/lib/orders/nuovaCommessaProposte";

export async function emailClientePreventivo(
  companyId: string,
  legami: { customer_id?: string | null; contact_id?: string | null },
): Promise<string | null> {
  const profili = async (colonna: "id" | "marketing_contact_id", valore: string) => {
    const { data, error } = await supabase.from("profiles").select("email").eq("company_id", companyId).eq(colonna, valore).limit(2);
    if (error) throw error;
    // Due clienti sullo stesso contatto: non si sceglie a caso.
    return data?.length === 1 ? emailDaMostrare(data[0].email) : null;
  };
  if (legami.customer_id) return profili("id", legami.customer_id);
  if (!legami.contact_id) return null;
  const { data, error } = await supabase.from("marketing_contacts").select("email").eq("company_id", companyId).eq("id", legami.contact_id).maybeSingle();
  if (error) throw error;
  return emailDaMostrare(data?.email) ?? (await profili("marketing_contact_id", legami.contact_id));
}
