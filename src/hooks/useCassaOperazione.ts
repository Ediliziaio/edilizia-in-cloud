import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { allPaymentRows } from "./useSupplierPayments";
import { useEffectiveCompanyId } from "./useEffectiveCompanyId";
import { useForecastLedger } from "./useForecastLedger";
import type { PagamentoEffettivo } from "@/lib/orders/generali/cassaOperazione";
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
      const campi = "id,entry_date,amount,direction,reversal_of,category,notes,cost_id";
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
      // Fatture segnate «pagate» senza alcun movimento in prima nota (07/12/2026): su Via
      // Callimaco 28 erano otto, terreno compreso, e la cassa diceva «Pagato 1.149 €» contro
      // 733.000 € pagati davvero. Contano alla data di pagamento, IVA compresa.
      const conMovimento = new Set(rows.map((r) => r.cost_id).filter(Boolean));
      const lordo = (c: (typeof costi)[number]) => Math.round(Number(c.amount) * (1 + (Number(c.vat_rate) || 0) / 100) * 100) / 100;
      // Un'uscita già in prima nota, stessa data e stesso importo ma senza il legame alla fattura,
      // è lo stesso pagamento: non si conta due volte.
      const giaInPrimaNota = (c: (typeof costi)[number]) => rows.some((r) => !r.cost_id && r.entry_date === c.paid_date
        && !["entrata", "in"].includes(r.direction) && Math.abs(Number(r.amount) - lordo(c)) < 0.01);
      const senzaMovimento = costi.filter((c) => c.is_paid && c.paid_date && !c.annullato_il && !conMovimento.has(c.id)
        && Number(c.amount) > 0 && !giaInPrimaNota(c));
      for (const c of senzaMovimento)
        rows.push({
          id: `costo-pagato:${c.id}`,
          entry_date: c.paid_date!,
          amount: lordo(c),
          direction: "uscita",
          reversal_of: null,
          category: "fattura_pagata",
          notes: null,
          cost_id: c.id,
        });
      const uniche = [...new Map(rows.map((r) => [r.id, r])).values()];
      return {
        senzaMovimento: senzaMovimento.length,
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
      return quota > 0 ? [{ ...m, cents: Math.round(m.cents * quota) }] : [];
    }
    return m.orderId && ids.includes(m.orderId) ? [m] : [];
  });
  return {
    registrati: registrati.data?.righe ?? [],
    /** Quante fatture pagate sono contate senza movimento in prima nota. */
    pagateSenzaMovimento: registrati.data?.senzaMovimento ?? 0,
    previsti,
    isLoading: registrati.isLoading || previsionale.isLoading,
    isError: registrati.isError || previsionale.isError,
    avvisi: previsionale.data?.issues ?? [],
    refetch: () => {
      void registrati.refetch();
      void previsionale.refetch();
    },
  };
}
