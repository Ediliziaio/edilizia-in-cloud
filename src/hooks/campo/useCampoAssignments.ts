import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { loadCampoAssignments } from "@/lib/campo/assignments";

/** Shared read model, keyed by both tenant and user. */
export function useCampoAssignments(abilitato = true, azienda?: string | null) {
  const { user, profile } = useAuth();
  const companyId = azienda === undefined ? profile?.company_id : azienda;
  return useQuery({
    queryKey: ["campo-assignments", companyId, user?.id],
    enabled: abilitato && !!user?.id && !!companyId,
    queryFn: () => loadCampoAssignments(user!.id, companyId!),
    // Le assegnazioni cambiano quando l'ufficio assegna qualcuno: non ogni minuto. Ogni rilettura sono 4-7
    // richieste, e il telefono le rifaceva a ogni minuto (e a ogni ritorno da Maps o da una chiamata).
    staleTime: 120_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    refetchInterval: 300_000,
    refetchIntervalInBackground: false,
  });
}
