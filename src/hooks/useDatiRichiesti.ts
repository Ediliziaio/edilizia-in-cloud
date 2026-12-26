import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { DATI_CONSIGLIATI } from "@/lib/personale/datiMancanti";
import { conDocumenti, DOCUMENTI_SCELTI } from "@/lib/personale/documentiRichiesti";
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
        .upsert({ company_id: companyId, dati_richiesti: [...new Set([...scelti, DOCUMENTI_SCELTI])] } as never, { onConflict: "company_id" });
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: chiave }),
    onError: (e) => toast.error(messaggioErrore(e, "Scelta non salvata. Riprova.")),
  });
  const scelti = q.data?.scelti;
  // Dati e documenti nella stessa lista: chi ha scelto prima che ci fossero i documenti riceve quelli consigliati.
  const richiesti = useMemo(() => conDocumenti(scelti ?? DATI_CONSIGLIATI), [scelti]);
  return { richiesti, disponibile: !!q.data?.disponibile, salva };
}
