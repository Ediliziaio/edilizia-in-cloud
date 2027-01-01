import { GIRO_CON_CANALE_MS } from "@/hooks/useSubappaltoRealtime";
import { useQuery } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { supabase } from "@/integrations/supabase/client";
import type { ContrattoCompleto } from "@/components/subappaltatori/ContrattiSubappalto";

export const chiaviContratti = {
  elenco: (subId: string | undefined) => ["contratti-sub", subId] as const,
  salTutti: (subId: string | undefined) => ["sal-sub-tutti", subId] as const,
};

/** Tutti i contratti del subappaltatore, il più recente prima. */
export function useContrattiSubappaltatore(subId: string | undefined) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: [...chiaviContratti.elenco(subId), companyId],
    refetchInterval: GIRO_CON_CANALE_MS,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contratti_subappalto" as never)
        .select("*, commessa:orders!contratti_subappalto_order_id_fkey(order_code, description, work_address, client_name, client_company, customer:profiles!orders_customer_id_fkey(first_name, last_name))")
        .eq("subappaltatore_id", subId!)
        .eq("company_id",companyId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      const contratti = (data ?? []) as unknown as ContrattoCompleto[];
      // Chi ha la scheda Subappaltatori ma non Commesse non legge gli ordini: il contratto dice
      // comunque a quale cantiere si riferisce.
      const senzaCommessa = [...new Set(contratti.filter((c) => !c.commessa && c.order_id).map((c) => c.order_id as string))];
      if (!senzaCommessa.length) return contratti;
      const { data: etichette, error: erroreEtichette } = await supabase.rpc("subappalto_etichette_commesse" as never, { p_order_ids: senzaCommessa } as never);
      if (erroreEtichette) throw erroreEtichette;
      const perOrdine = new Map(((etichette ?? []) as unknown as Array<{ order_id: string } & NonNullable<ContrattoCompleto["commessa"]>>).map((e) => [e.order_id, e]));
      return contratti.map((c) => (c.commessa ? c : { ...c, commessa: perOrdine.get(c.order_id as string) ?? null }));
    },
    enabled: !!subId && !!companyId,
  });
}
