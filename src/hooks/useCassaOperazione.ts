import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { allPaymentRows } from "./useSupplierPayments";
import { useEffectiveCompanyId } from "./useEffectiveCompanyId";
import { useForecastLedger } from "./useForecastLedger";
import { importiDocumentati, type DocumentoCassa, pagamentiDaIntegrare, type PagamentoEffettivo } from "@/lib/orders/generali/cassaOperazione";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { leggiCostiOperazione, quotaCostoOperazione } from "@/lib/orders/generali/costiOperazione";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
export function useCassaOperazione(r: RiepilogoGenerale) {
  const companyId = useEffectiveCompanyId();
  const ids = [r.generale.id, ...r.figlie.map((f) => f.id)];
  const previsionale = useForecastLedger();
  const registrati = useQuery({
    queryKey: ["generale-cassa-effettiva", companyId, ids.join(",")],
    enabled: !!companyId && r.permessi.costi && r.permessi.importi,
    queryFn: async () => {
      const costi = await leggiCostiOperazione(companyId!, ids);
      const quote = new Map(costi.map((c) => [c.id, quotaCostoOperazione(c, ids)]));
      const rows: (PagamentoEffettivo & { cost_id: string | null })[] = [];
      const campi = "id,order_id,entry_date,amount,direction,reversal_of,category,notes,cost_id";
      const leggi = async (colonna: string, valori: string[]) => {
        for (let i = 0; i < valori.length; i += 40)
          rows.push(
            ...(await allPaymentRows<PagamentoEffettivo & { cost_id: string | null }>((a, b) =>
              db
                .from("prima_nota_entries")
                .select(campi)
                .eq("company_id", companyId)
                .in(colonna, valori.slice(i, i + 40))
                .order("id")
                .range(a, b),
            )),
          );
      };
      await leggi("order_id", ids);
      await leggi(
        "cost_id",
        costi.map((c) => c.id),
      );
      await leggi("reversal_of", [...new Set(rows.map((r) => r.id))]);
      // Una sola lettura per blocco, con il profilo e le policy della sessione.
      const documenti: DocumentoCassa[] = [];
      for (let i = 0; i < costi.length; i += 40) {
        documenti.push(...await allPaymentRows<DocumentoCassa>((a,b) => db.from("fatture_ricevute")
          .select("company_cost_id,imponibile_totale,iva_totale,totale_documento,netto_a_pagare,tipo_documento")
          .eq("company_id",companyId).in("company_cost_id",costi.slice(i,i+40).map(c => c.id))
          .order("id").range(a,b)));
      }
      const verifica = importiDocumentati(costi,documenti);
      const { aggiunte, presunti } = pagamentiDaIntegrare(costi, rows, verifica.importi);
      const diretti = new Map(costi.filter(c => !c.is_paid && verifica.importi.has(c.id) && c.vat_rate != null)
        .map(c => [c.id, { netto: verifica.importi.get(c.id)!, lordo: Math.round(Math.round(Number(c.amount) * 100) * (1 + Number(c.vat_rate)/100)) }]));
      rows.push(...aggiunte);
      const uniche = [...new Map(rows.map((r) => [r.id, r])).values()];
      return {
        documenti: [...verifica.importi.keys()].every(id => quote.get(id) === 1) ? verifica.riepilogo : null,
        senzaMovimento: aggiunte.length, presunti, diretti, incerti: verifica.incerti, trattenute: verifica.trattenute,
        quote,
        righe: uniche.map((r) => ({
          ...r,
          amount:
            r.cost_id && quote.has(r.cost_id)
              ? Math.round(Number(r.amount) * quote.get(r.cost_id)! * 100) / 100
              : r.amount,
        })),
      };
    },
  });
  const quote = registrati.data?.quote;
  const previsti = (previsionale.data?.movements ?? []).flatMap((m) => {
    if (m.costId && quote?.has(m.costId)) {
      const quota = quote.get(m.costId)!;
      // Mai sovrascrivere rate, acconti, compensazioni o scadenze esplicite.
      const f = registrati.data?.diretti.get(m.costId);
      const cents = f && m.id === "costo:" + m.costId && m.direction === "out" && m.cents === f.lordo
        ? f.netto : m.cents;
      return quota > 0 && (cents !== 0 || m.cents === 0) ? [{ ...m, cents: Math.round(cents * quota) }] : [];
    }
    return m.orderId && ids.includes(m.orderId) ? [m] : [];
  });
  return {
    registrati: registrati.data?.righe ?? [],
    /** Quante fatture pagate sono contate senza movimento in prima nota. */
    abbinamentiPresunti: registrati.data?.presunti ?? 0,
    pagateSenzaMovimento: registrati.data?.senzaMovimento ?? 0,
    previsti,
    isLoading: registrati.isLoading || previsionale.isLoading,
    isError: registrati.isError || previsionale.isError,
    documenti: registrati.data?.documenti,
    trattenute: registrati.data?.trattenute ?? 0,
    avvisi: [...(previsionale.data?.issues ?? []), ...(registrati.data?.incerti
      ? [registrati.data.incerti + " costi con fatture da riconciliare. Verifica gli importi stimati."] : [])],
    refetch: () => {
      void registrati.refetch();
      void previsionale.refetch();
    },
  };
}
