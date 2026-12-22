import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { contiQuotaCommessa } from "@/lib/orders/contiQuotaCommessa";
import { quoteDelCosto } from "@/lib/fatturazione/ripartizioneFattura";
import type { CostoConConto } from "@/lib/orders/contoCostoUscita";

/**
 * La data della fattura dei costi (07/12/2026): il quadro dei pagamenti dà numero, importi e
 * scadenze ma non la data del documento. Per i costi si legge dal costo stesso o dalla fattura
 * ricevuta collegata; per ordini e subappalti non c'è una fattura sola.
 */
export function useDettagliCosti(orderId: string, idCosti: string[]) {
  return useQuery({
    queryKey: ["order-supplier-payments", "dettagli-costi", orderId, idCosti.join(",")],
    enabled: idCosti.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const date = new Map<string, string>();
      const netti = new Map<string, number>();
      // Il conto di costo vero (18/12/2026): quello del costo e, se la fattura è divisa riga
      // per riga, le sue parti; e la fattura da cui lo si corregge.
      const conti = new Map<string, CostoConConto>();
      const fattureId = new Map<string, string>();
      for (let i = 0; i < idCosti.length; i += 100) {
        const blocco = idCosti.slice(i, i + 100);
        const [costi, fatture] = await Promise.all([
          supabase.from("company_costs").select("id, documento_data, amount, order_id, allocations, category, ripartizione_categorie").in("id", blocco),
          supabase.from("fatture_ricevute").select("id, company_cost_id, data_fattura, righe, conti_righe").in("company_cost_id", blocco),
        ]);
        // Senza queste letture la colonna resta vuota: il resto della tabella non ne dipende.
        for (const f of (fatture.data ?? []) as Array<{ id: string; company_cost_id: string | null; data_fattura: string | null }>) {
          if (f.company_cost_id) fattureId.set(f.company_cost_id, f.id);
          if (f.company_cost_id && f.data_fattura) date.set(f.company_cost_id, f.data_fattura.slice(0, 10));
        }
        for (const c of costi.data ?? []) {
          conti.set(c.id, { id: c.id, category: c.category, ripartizione_categorie: c.ripartizione_categorie });
          const quote = quoteDelCosto(c).filter(q => q.order_id === orderId);
          if (c.amount != null && quote.length) {
            // Le quote salvate in euro prevalgono sulla percentuale arrotondata.
            const netto = quote.reduce((somma, q) => somma + (q.importo ?? Number(c.amount) * q.pct / 100), 0);
            if (Number.isFinite(netto)) netti.set(c.id, netto);
            const fonti = (fatture.data ?? []).filter(f=>f.company_cost_id===c.id);
            if(fonti.length===1 && quote.some(q=>q.righe?.length)){
              const parti=contiQuotaCommessa(quote,netto,fonti[0],c.category);
              if(parti) conti.set(c.id,{id:c.id,category:c.category,ripartizione_categorie:parti});
            }
          }
          if (c.documento_data && !c.documento_data.startsWith("9999")) date.set(c.id, c.documento_data.slice(0, 10));
        }
      }
      return { date, netti, conti, fattureId };
    },
  });
}

