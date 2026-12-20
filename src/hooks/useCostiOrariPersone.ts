import { tariffePersonaleVisibili } from "@/lib/authorization/consultazioniAccess";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";

export const chiaveCostiOrariPersone = (companyId: string | null) => ["personale", "costi-orari", companyId] as const;

/**
 * Il costo orario che vale oggi per ogni persona attiva, in una lettura sola (18/12/2026):
 * serve alla colonna dell'elenco Profili. Lo calcola il database con la stessa regola delle
 * commesse, e lo dà solo a chi ha il permesso «Costi».
 */
export function useCostiOrariPersone() {
  const companyId = useEffectiveCompanyId();
  const permissions = usePermissions();
  const canRead = !!permissions.canViewPersone && tariffePersonaleVisibili(permissions);
  const query = useQuery({
    queryKey: [...chiaveCostiOrariPersone(companyId), permissions.actionPermissionsRevision, canRead],
    enabled: !!companyId && canRead,
    staleTime: 60_000,
    queryFn: async () => {
      if (!canRead || !companyId) throw new Error("Accesso negato");
      const { data, error } = await supabase.rpc("programmazione_persone_extra", { p_company_id: companyId! });
      if (error) throw error;
      return new Map((data ?? []).map((r) => [r.hr_profilo_id, r.costo_orario == null ? null : Number(r.costo_orario)]));
    },
  });
  return { ...query, data: canRead ? query.data : undefined };
}
