import { supabase } from "@/integrations/supabase/client";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";

export type AmbitoConfrontoCosti = { companyId: string; documentoId: string; tipo: "computo" | "preventivo" };

export async function leggiConsuntivoCostiCollegato(ambito: AmbitoConfrontoCosti, signal?: AbortSignal) {
  if (!ambito.companyId || !ambito.documentoId) return null;
  let quoteId = ambito.documentoId;
  if (ambito.tipo === "computo") {
    const { data, error } = await supabase.from("quotes").select("id").eq("company_id", ambito.companyId)
      .eq("source", `modulo:computo:${ambito.documentoId}`).is("deleted_at", null).limit(2).abortSignal(signal ?? new AbortController().signal);
    if (error) throw error;
    if (data?.length !== 1) return null;
    quoteId = data[0].id;
  }
  const { data, error } = await supabase.from("orders").select("id,company_id,order_code")
    .eq("company_id", ambito.companyId).eq("quote_id", quoteId).is("deleted_at", null).limit(2).abortSignal(signal ?? new AbortController().signal);
  if (error) throw error;
  // Una conversione ambigua o non ancora effettuata non è un confronto attendibile.
  if (data?.length !== 1 || data[0].company_id !== ambito.companyId) return null;
  const ordine = data[0];
  const righe = await leggiEconomiaCommesse<{ id: string; consuntivo: number | null }>([ordine.id], {
    companyId: ambito.companyId, signal, colonne: "id,consuntivo",
  });
  const economia = righe.find(r => r.id === ordine.id);
  return { companyId: ambito.companyId, commessaId: ordine.id, numero: ordine.order_code,
    costo: economia?.consuntivo ?? null, completo: economia?.consuntivo != null };
}
