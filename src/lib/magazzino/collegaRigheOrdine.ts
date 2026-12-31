import { supabase } from "@/integrations/supabase/client";

export class ErroreCollegamento extends Error {}

/**
 * Scrive sulle righe d'ordine senza articolo quello scelto da chi riceve. Mai sopra un articolo già collegato:
 * se nel frattempo ce n'è uno diverso ci si ferma, perché la merce andrebbe sulla riga sbagliata.
 */
export async function collegaRigheOrdine(companyId: string, scelte: [riga: string, articolo: string][], t: (s: string) => string) {
  for (const [riga, articolo] of scelte) {
    const { data, error } = await supabase.from("purchase_order_items").update({ stock_item_id: articolo })
      .eq("id", riga).eq("company_id", companyId).is("stock_item_id", null).select("id");
    if (error && error.code !== "42501") throw new ErroreCollegamento(error.message);
    if (data?.length) continue;
    const { data: adesso } = await supabase.from("purchase_order_items").select("stock_item_id").eq("id", riga).eq("company_id", companyId).maybeSingle();
    if (adesso?.stock_item_id === articolo) continue;
    throw new ErroreCollegamento(adesso?.stock_item_id
      ? t("La riga dell’ordine ha già un altro articolo collegato: riapri la ricezione.")
      : t("Non hai il permesso di collegare la riga dell’ordine all’articolo. Fallo fare a chi segue gli acquisti."));
  }
}
