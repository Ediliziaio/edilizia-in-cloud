/** Le fatture ricevute vicine a un mese, con il loro costo: servono a dividere pedaggi e carburante sulle commesse. */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import type { QuotaCommessa } from "@/lib/fatturazione/ripartizioneFattura";
import type { FatturaMezzi } from "@/lib/mezzi/fatturaMovimenti";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";

export function useFattureMezzi(mese: string, abilitato: boolean) {
  const company = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["fatture-mezzi", company, mese],
    enabled: abilitato && !!company,
    staleTime: 15_000,
    queryFn: async (): Promise<FatturaMezzi[]> => {
      // Chi fattura a mese chiuso data il documento anche settimane dopo.
      const fine = new Date(Date.parse(`${mese}-01T00:00:00Z`) + 76 * 86_400_000).toISOString().slice(0, 10);
      const { data, error } = await supabase.from("fatture_ricevute")
        .select("id, numero_fattura, data_fattura, cedente_ragione_sociale, tipo_documento, imponibile_totale, totale_documento, purchase_order_id, company_cost_id")
        .eq("company_id", company!).gte("data_fattura", `${mese}-01`).lte("data_fattura", fine).neq("stato", "rifiutata")
        .order("data_fattura", { ascending: true }).order("id").limit(1000);
      if (error) throw error;
      const utili = (data ?? []).filter((f) => !/^TD0?[48]$/i.test(f.tipo_documento ?? "") && Number(f.imponibile_totale ?? f.totale_documento) > 0);
      const ids = [...new Set(utili.flatMap((f) => (f.company_cost_id ? [f.company_cost_id] : [])))];
      const costi = new Map<string, FatturaMezzi["costo"]>();
      for (let i = 0; i < ids.length; i += 100) {
        const r = await supabase.from("company_costs").select("id, order_id, allocations, quota_magazzino").eq("company_id", company!).in("id", ids.slice(i, i + 100));
        if (r.error) throw r.error;
        for (const c of r.data ?? []) costi.set(c.id, c);
      }
      return utili.map((f) => ({
        id: f.id, numero: f.numero_fattura, data: f.data_fattura, fornitore: f.cedente_ragione_sociale, suOrdine: !!f.purchase_order_id,
        imponibile: Number(f.imponibile_totale ?? f.totale_documento), totale: Number(f.totale_documento ?? f.imponibile_totale),
        costo: f.company_cost_id ? costi.get(f.company_cost_id) ?? null : null,
      }));
    },
  });
}

export function useDividiFatture() {
  const qc = useQueryClient();
  return useMutation({
    /** Una alla volta: se una non si può dividere, quelle prima restano fatte e si dice quale si è fermata. */
    mutationFn: async (lavori: { fattura: FatturaMezzi; quote: QuotaCommessa[] }[]) => {
      for (const { fattura, quote } of lavori) {
        const { error } = await (supabase as unknown as { rpc: (n: string, a: Record<string, unknown>) => Promise<{ error: { message: string } | null }> })
          .rpc("fattura_collega_commesse", { p_fattura_id: fattura.id, p_quote: quote, p_magazzino: 0, p_magazzino_righe: null });
        if (error) throw new Error(`${fattura.fornitore ?? ""} ${fattura.numero ?? ""}: ${error.message}`.trim());
      }
    },
    onSettled: () => {
      refreshFinancialQueries(qc);
      for (const k of ["fatture-mezzi", "fattura-collega-commesse", "fatture-ricevute", "fatture-costi-commesse", "fattura-ricevuta-riepilogo", "margin"]) void qc.invalidateQueries({ queryKey: [k] });
    },
  });
}
