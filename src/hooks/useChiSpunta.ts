// src/hooks/useChiSpunta.ts
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useAuth } from "@/contexts/AuthContext";
import { messaggioModello } from "@/hooks/useModelliFasi";
import { chiSpuntaValido, type ChiSpunta } from "@/lib/orders/chiSpunta";

// La colonna non è ancora nei tipi generati: cast localizzato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export const chiaveChiSpunta = (companyId: string | undefined) => ["chi-spunta-fasi", companyId] as const;

/** Chi può spuntare le sottofasi. Senza scelta: chiunque lavori sulla commessa, come oggi. */
export function useChiSpunta() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const qc = useQueryClient();
  const t = useT();

  const query = useQuery({
    queryKey: chiaveChiSpunta(companyId),
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async (): Promise<ChiSpunta> => {
      const { data, error } = await db.from("company_fasi_settings").select("chi_spunta").eq("company_id", companyId!).maybeSingle();
      if (error) throw error;
      return chiSpuntaValido(data?.chi_spunta);
    },
  });

  const salva = useMutation({
    mutationFn: async (chiSpunta: ChiSpunta) => {
      const { error } = await db.rpc("fasi_impostazioni_salva", { p_company_id: companyId, p_valori: { chi_spunta: chiSpunta } });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Fatto: vale da subito, anche per chi ha l'app aperta"));
      return qc.invalidateQueries({ queryKey: chiaveChiSpunta(companyId) });
    },
    onError: (e) => toast.error(t(messaggioModello(e, "queste impostazioni"))),
  });

  return {
    // Mentre si salva vale già la scelta appena fatta; se il salvataggio fallisce torna da sola quella di prima.
    chiSpunta: (salva.isPending ? salva.variables : undefined) ?? query.data ?? "tutti",
    isLoading: query.isLoading,
    /** La scelta non si è letta: quella di partenza non è per forza la vostra, non va mostrata come tale. */
    erroreLettura: query.isError,
    riprovaLettura: query.refetch,
    salva,
  };
}
