import { supabase } from "@/integrations/supabase/client";

export interface NuovoInterventoDocumento {
  companyId: string; customerId: string; impiantoId: string; descrizione: string; requestId: string;
}
export class InterventoDocumentoRifiutato extends Error {}

/** Un UUID fissato prima dell'invio permette di recuperare una risposta persa senza un secondo ticket. */
export async function creaInterventoDocumento(p: NuovoInterventoDocumento) {
  if (!p.companyId || !p.customerId || !p.impiantoId || !p.requestId || !p.descrizione.trim() || p.descrizione.trim().length > 500) {
    throw new InterventoDocumentoRifiutato("Scegli la manutenzione e descrivi il lavoro entro 500 caratteri.");
  }
  const recupera = async () => {
    const { data, error } = await supabase.from("tickets").select("id,subject,order_id,impianto_id,customer_id")
      .eq("company_id", p.companyId).eq("id", p.requestId).maybeSingle();
    if (error) throw error;
    if (data && (data.impianto_id !== p.impiantoId || data.customer_id !== p.customerId || data.subject !== p.descrizione.trim())) {
      throw new Error("Il riferimento dell’intervento è cambiato. Verificalo dalla manutenzione prima di riprovare.");
    }
    return data;
  };
  const esistente = await recupera();
  if (esistente) return esistente;
  const { data: impianto, error: erroreImpianto } = await supabase.from("impianti_cliente").select("id,customer_id,attivo")
    .eq("company_id", p.companyId).eq("id", p.impiantoId).maybeSingle();
  if (erroreImpianto) throw erroreImpianto;
  if (!impianto || impianto.customer_id !== p.customerId || impianto.attivo === false) {
    throw new InterventoDocumentoRifiutato("La manutenzione non è più disponibile per questo cliente. Sceglila di nuovo.");
  }
  // Gli stessi dati minimi del modulo Nuovo intervento. La vecchia commessa
  // d'installazione dell'impianto non diventa automaticamente quella della manutenzione.
  const { data, error } = await supabase.from("tickets").insert({
    id: p.requestId, company_id: p.companyId, customer_id: p.customerId,
    impianto_id: p.impiantoId, subject: p.descrizione.trim(), tipo: "intervento", priority: "normale", status: "aperto", order_id: null,
  }).select("id,subject,order_id,impianto_id,customer_id").single();
  if (error) {
    if (error.code === "23505") { const recuperato = await recupera(); if (recuperato) return recuperato; }
    else if (/^[0-9A-Z]{5}$/.test(error.code ?? "")) throw new InterventoDocumentoRifiutato(error.message);
    throw error;
  }
  if (!data || data.id !== p.requestId) throw new Error("Non riesco a recuperare l’intervento creato. Riprova con gli stessi dati.");
  return data;
}
