import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/personale/readAllPages";
import { analizzaAnagraficheHr, type ProfiloControlloHr } from "@/lib/personale/hrAnagraficheControllo";

/** Montato soltanto quando l'utente apre il controllo delle anagrafiche. */
export function useHrAnagraficheControllo() {
  const { effectiveCompany, user } = useAuth();
  const p = usePermissions();
  const companyId = effectiveCompany?.id;
  const allowed = !!companyId && !!user?.id && !p.isLoading && p.canViewPersone;
  const query = useQuery({
    queryKey: ["hr-anagrafiche-controllo", companyId, user?.id],
    enabled: allowed,
    queryFn: async ({ signal }) => {
      const profili = await readAllPages<ProfiloControlloHr>((from, to) => supabase.from("hr_profili")
        .select("id,company_id,nome,cognome,employee_id,matricola,codice_fiscale,data_assunzione,data_cessazione,attivo,reparto,sede_id")
        .eq("company_id", companyId!).order("cognome").order("nome").order("id").range(from, to).abortSignal(signal));
      signal.throwIfAborted();
      return { companyId: companyId!, userId: user!.id, ...analizzaAnagraficheHr(companyId!, profili) };
    },
    staleTime: 0,
  });
  return { allowed, permissionsLoading: p.isLoading, companyId, query,
    data: allowed && query.isSuccess && !query.isError && query.data.companyId === companyId && query.data.userId === user?.id ? query.data : undefined };
}
