import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { usePermissions } from "@/hooks/usePermissions";
import type { Apertura } from "@/lib/quotes/apriNelPreventivatore";

/** Porta un preventivo classico nel preventivatore nuovo, con i permessi e le funzioni di chi lavora. */
export function usePortaNelPreventivatore() {
  const companyId = useEffectiveCompanyId();
  const queryClient = useQueryClient();
  const permessi = usePermissions();
  const funzioni = useFeatureFlags();
  const { canEditMarketingOpportunities } = permessi;
  const { isFeatureEnabled } = funzioni;
  const pronto = !!companyId && !permessi.isLoading && !funzioni.isLoading;
  const porta = useCallback(async (id: string): Promise<Apertura> => {
    if (!companyId) throw new Error("Azienda non disponibile.");
    const { apriNelPreventivatore } = await import("@/lib/quotes/apriNelPreventivatore");
    const esito = await apriNelPreventivatore(id, companyId, (flag) => canEditMarketingOpportunities && isFeatureEnabled(flag));
    void queryClient.invalidateQueries({ queryKey: ["quotes"] });
    void queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("unified-prev") });
    return esito;
  }, [companyId, queryClient, canEditMarketingOpportunities, isFeatureEnabled]);
  return { pronto, porta };
}
