import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Chi può registrare in contabilità generale, chiesto al database (`contabilita_puo_scrivere`): titolare,
 * super admin e studio con accesso operativo. Chi ha la sola consultazione vedeva gli stessi pulsanti e
 * scopriva il divieto premendoli. Solo un «no» esplicito li toglie: mentre si legge, o se la domanda non
 * riesce, restano, e a decidere è comunque la regola del database.
 */
export function useContabilitaPuoScrivere(companyId: string | null | undefined): boolean {
  const { data } = useQuery({
    queryKey: ["contabilita-puo-scrivere", companyId],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data: risposta, error } = await supabase.rpc("contabilita_puo_scrivere", { p_company: companyId! });
      if (error) throw error;
      return risposta !== false;
    },
  });
  return data !== false;
}
