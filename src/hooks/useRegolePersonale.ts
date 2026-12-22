import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { messaggioErrore } from "@/lib/messaggioErrore";

/**
 * Presenze automatiche e preavviso dei contratti, scelti dall'azienda. Finché la tabella non è nel database (migrazione
 * 20300101090000) `disponibile` è falso: il preavviso vale 30 giorni e le scelte non si mostrano.
 */
export interface RegolePersonale { presenze_da_orario_dal: string | null; presenze_esclusi: string[]; contratti_giorni_preavviso: number; /** Il rapportino approvato segna la presenza di chi non ha timbrato. */ presenze_da_rapportini: boolean;
  /** Se uno ha timbrato e c'è il rapportino approvato: vero, contano le ore del rapportino; falso, quelle timbrate. */ rapportino_vale_su_timbratura: boolean }
const DI_PARTENZA: RegolePersonale = { presenze_da_orario_dal: null, presenze_esclusi: [], contratti_giorni_preavviso: 30, presenze_da_rapportini: true, rapportino_vale_su_timbratura: false };

export function useRegolePersonale(companyId: string | null | undefined) {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["hr-regole-personale", companyId],
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<{ disponibile: boolean; regole: RegolePersonale }> => {
      const { data: riga, error } = await supabase.from("hr_personale_regole" as never)
        .select("presenze_da_orario_dal, presenze_esclusi, contratti_giorni_preavviso, presenze_da_rapportini, rapportino_vale_su_timbratura").eq("company_id", companyId!).maybeSingle();
      if (error && ["42P01", "PGRST205"].includes(error.code)) return { disponibile: false, regole: DI_PARTENZA };
      if (error) throw error;
      return { disponibile: true, regole: (riga as RegolePersonale | null) ?? DI_PARTENZA };
    },
  });
  const salva = useMutation({
    mutationFn: async (regole: Partial<RegolePersonale>) => {
      const { error } = await supabase.rpc("hr_salva_regole_personale" as never, { p_company: companyId, p_regole: regole } as never);
      if (error) throw error;
    },
    onSuccess: async () => {
      await Promise.all(["hr-regole-personale", "hr-giornate", "hr-festivita", "hr-month-closure"].map((k) => qc.invalidateQueries({ queryKey: [k] })));
      toast.success("Scelta salvata");
    },
    onError: (e) => toast.error(messaggioErrore(e, "Scelta non salvata. Riprova.")),
  });
  return { disponibile: !!data?.disponibile, isLoading, regole: data?.regole ?? DI_PARTENZA, salva };
}
