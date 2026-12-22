import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Scoperti {
  scoperti: { anno: number; mese: number; cedolini: number }[];
  altrove: { mese: number; motivo: string }[];
  puoScrivere: boolean;
}

/** I mesi con cedolini e senza prima nota paghe: l'esercizio non si chiude finché mancano. */
export function usePagheScoperte(companyId: string, anno: number, attivo = true) {
  return useQuery({
    queryKey: ["contabilita-generale", companyId, "paghe-scoperti", anno],
    enabled: attivo && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("paghe_scoperti" as never, { p_company: companyId, p_anno: anno } as never);
      if (error) throw error;
      return data as unknown as Scoperti;
    },
  });
}

/** Dice che il costo del personale di uno o più mesi è registrato altrove (motivo assente = lo toglie). */
export function usePagheAltrove(companyId: string, anno: number) {
  const t = useT();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ mesi, motivo }: { mesi: number[]; motivo?: string }) => {
      const { error } = await supabase.rpc("paghe_altrove" as never,
        { p_company: companyId, p_anno: anno, p_mesi: mesi, p_motivo: motivo ?? null } as never);
      if (error) throw error;
    },
    onSuccess: (_, { motivo }) => {
      toast.success(motivo ? t("Mesi segnati come registrati altrove") : t("Segno tolto: il mese torna da registrare"));
      void qc.invalidateQueries({ queryKey: ["contabilita-generale", companyId] });
      void qc.invalidateQueries({ queryKey: ["paghe-mese", companyId] });
    },
    onError: (e) => toast.error(t("Mesi non aggiornati"), { description: messaggioErrore(e) }),
  });
}
