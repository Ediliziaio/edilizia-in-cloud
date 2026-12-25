import { useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useAuth } from "@/contexts/AuthContext";
import { enrichCommercialOpportunities } from "@/lib/commercial/api";

/** Chi può scrivere gli appunti di questo preventivo: lo decide qui, per il riquadro e per il popup che lo contiene. */
export function useAccessoAppunti({ company, opportunitaId, pipelineId, contattoId, pronto }: {
  company: string; opportunitaId: string | null; pipelineId: string | null; contattoId: string | null; pronto: boolean;
}) {
  const perm = usePermissions();
  const { user, viewAsUserId } = useAuth();
  // Stessi permessi della scheda opportunità; senza opportunità contano quelli sul contatto.
  const puoToccare =
    !perm.isLoading && !perm.loadError && !perm.solaLettura && !viewAsUserId && !!user?.id &&
    perm.canEditMarketingContacts && (!opportunitaId || perm.canEditMarketingOpportunities);
  // La pipeline dell'opportunità può essere di sola lettura per chi guarda.
  const verifica = useQuery({
    queryKey: ["hub-accesso-opportunita", company, user?.id, opportunitaId, pipelineId],
    enabled: pronto && puoToccare && !!opportunitaId,
    retry: false,
    queryFn: async () => {
      const [riga] = await enrichCommercialOpportunities([{ id: opportunitaId!, pipeline_id: pipelineId }], company);
      return !!riga && riga.commercial_access?.edit !== false;
    },
  });
  const puoModificare = puoToccare && (!opportunitaId || verifica.data === true);
  return {
    puoModificare,
    puoAnnotare: pronto && puoModificare && !!contattoId,
    inVerifica: puoToccare && (!pronto || verifica.isLoading),
    errore: verifica.isError,
    riprova: () => { void verifica.refetch(); },
  };
}

export type AccessoAppunti = ReturnType<typeof useAccessoAppunti>;
