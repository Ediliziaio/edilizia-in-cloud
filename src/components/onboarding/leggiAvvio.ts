import { supabase } from "@/integrations/supabase/client";

export type Ambito = { azienda: string; utente: string; campo?: boolean };
type Passo = { testo: string; azione: string; url: string };

export async function leggiAvvio({ azienda, utente, campo }: Ambito): Promise<Passo> {
  if (campo) {
    const { data, error } = await supabase.from("order_campo_assignments")
      .select("order_id, orders!inner(id)").eq("company_id", azienda).eq("user_id", utente)
      .eq("is_capocantiere", true).is("orders.deleted_at", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    if (!data) return { testo: "Nessun cantiere assegnato come capocantiere. Verifica con il responsabile.", azione: "Vedi calendario", url: "/campo/calendario" };
    const esito = await supabase.from("campo_rapportini").select("id").eq("company_id", azienda)
      .eq("user_id", utente).eq("order_id", data.order_id).is("annullato_at", null)
      .in("stato", ["inviato", "approvato"]).limit(1).maybeSingle();
    if (esito.error) throw esito.error;
    return esito.data
      ? { testo: "Il server conferma un tuo rapportino sul cantiere assegnato più di recente.", azione: "Verifica invii", url: "/campo/invii" }
      : { testo: "Apri il cantiere assegnato più di recente e verifica il giornaliero.", azione: "Apri cantiere", url: "/campo/lavoro/" + data.order_id };
  }
  const profilo = await supabase.from("companies").select("name,vat_number").eq("id", azienda).single();
  if (profilo.error) throw profilo.error;
  if (!profilo.data.name?.trim() || !profilo.data.vat_number?.trim()) {
    return { testo: "Verifica ragione sociale e partita IVA.", azione: "Completa profilo", url: "/azienda/impostazioni/profilo" };
  }
  const ordine = await supabase.from("orders").select("id").eq("company_id", azienda)
    .is("deleted_at", null).order("created_at").order("id").limit(1).maybeSingle();
  if (ordine.error) throw ordine.error;
  if (!ordine.data) return { testo: "Profilo completo. Puoi aprire la prima commessa.", azione: "Prepara commessa", url: "/azienda/ordini/nuovo" };
  const costo = await supabase.from("company_costs").select("id").eq("company_id", azienda)
    .eq("order_id", ordine.data.id).gt("amount", 0).limit(1).maybeSingle();
  if (costo.error) throw costo.error;
  return {
    testo: costo.data ? "La prima commessa ha un costo aziendale collegato." : "Verifica il primo costo aziendale da collegare alla commessa.",
    azione: "Apri la prima commessa", url: "/azienda/ordini/" + ordine.data.id,
  };
}
