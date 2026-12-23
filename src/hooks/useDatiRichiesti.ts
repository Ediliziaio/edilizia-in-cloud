import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { DATI_CONSIGLIATI } from "@/lib/personale/datiMancanti";
import { messaggioErrore } from "@/lib/messaggioErrore";

/**
 * I dati che l'azienda vuole in ogni scheda persona. Finché la tabella non è nel database (migrazione
 * 20291227090000) `disponibile` è falso: valgono i consigliati e la scelta non si mostra.
 */
export function useDatiRichiesti(companyId: string | null | undefined) {
  const qc = useQueryClient();
  const chiave = ["hr-dati-richiesti", companyId];
  const q = useQuery({
    queryKey: chiave,
    enabled: !!companyId,
    staleTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<{ disponibile: boolean; scelti: string[] | null }> => {
      const { data, error } = await supabase
        .from("hr_scheda_regole" as never)
        .select("dati_richiesti")
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error && ["42P01", "PGRST205"].includes(error.code)) return { disponibile: false, scelti: null };
      if (error) throw error;
      return { disponibile: true, scelti: (data as { dati_richiesti?: string[] | null } | null)?.dati_richiesti ?? null };
    },
  });
  const salva = useMutation({
    mutationFn: async (scelti: string[]) => {
      const { error } = await supabase
        .from("hr_scheda_regole" as never)
        .upsert({ company_id: companyId, dati_richiesti: scelti } as never, { onConflict: "company_id" });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chiave }),
    onError: (e) => toast.error(messaggioErrore(e, "Scelta non salvata. Riprova.")),
  });
  return { richiesti: q.data?.scelti ?? DATI_CONSIGLIATI, disponibile: !!q.data?.disponibile, salva };
}
