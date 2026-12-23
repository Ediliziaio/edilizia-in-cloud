import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { MESI } from "@/lib/controlloGestione/coefficientiTfr";
import { messaggioErrore } from "@/lib/messaggioErrore";

export interface Coefficiente { anno: number; mese: number; coefficiente_pct: number; fonte: string | null; updated_at: string }

const CHIAVE = ["admin", "tfr-coefficienti"];

/** Tabella condivisa da tutte le aziende: la scrive solo il super admin (regola sul database), la legge chiunque. */
export function useCoefficientiTfr() {
  const qc = useQueryClient();
  const elenco = useQuery({
    queryKey: CHIAVE,
    queryFn: async (): Promise<Coefficiente[]> => {
      const { data, error } = await supabase.from("cg_tfr_coefficienti_istat")
        .select("anno, mese, coefficiente_pct, fonte, updated_at")
        .order("anno", { ascending: false }).order("mese", { ascending: false }).limit(600);
      if (error) throw error;
      return data ?? [];
    },
  });
  const salva = useMutation({
    meta: { silent: true },
    mutationFn: async (r: Pick<Coefficiente, "anno" | "mese" | "coefficiente_pct" | "fonte">) => {
      const { error } = await supabase.from("cg_tfr_coefficienti_istat")
        .upsert({ ...r, updated_at: new Date().toISOString() }, { onConflict: "anno,mese" })
        .abortSignal(AbortSignal.timeout(20_000));
      if (error) throw error;
    },
    // Qui e non nel riquadro: l'avviso deve arrivare anche se intanto è stato chiuso o si è cambiata pagina.
    onError: (e, r) => {
      toast.error(`${MESI[r.mese - 1]} ${r.anno} non salvato`, { description: messaggioErrore(e) });
      // Dopo un tempo scaduto il server può aver salvato lo stesso: si rilegge.
      void qc.invalidateQueries({ queryKey: CHIAVE });
      void qc.invalidateQueries({ queryKey: ["cg"] });
    },
    onSuccess: async () => {
      // Conto economico e Stato patrimoniale delle aziende si ricalcolano alla prossima lettura.
      void qc.invalidateQueries({ queryKey: ["cg"] });
      await qc.invalidateQueries({ queryKey: CHIAVE });
    },
  });
  return { elenco, salva };
}
