import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { queryKeys } from "@/lib/queryKeys";
import type { AnagraficaAzienda } from "@/types/fatturazione";

function opzioniAnagrafica(companyId: ReturnType<typeof useEffectiveCompanyId>) {
  return {
    queryKey: queryKeys.anagraficaAzienda.detail(companyId ?? undefined),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("anagrafica_azienda" as never)
        .select("*")
        .eq("company_id", companyId!)
        .maybeSingle();

      if (error) throw error;
      return data as unknown as AnagraficaAzienda | null;
    },
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  };
}

export function useAnagraficaAzienda() {
  const companyId = useEffectiveCompanyId();
  return useQuery({ ...opzioniAnagrafica(companyId), enabled: !!companyId });
}

// Per azioni occasionali come il download XML, con la stessa cache della scheda.
export function useLeggiAnagraficaAzienda() {
  const companyId = useEffectiveCompanyId();
  const client = useQueryClient();
  return () => companyId ? client.fetchQuery(opzioniAnagrafica(companyId)) : Promise.resolve(null);
}
