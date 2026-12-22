import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { rileggiProfili } from "@/hooks/useOrganigramma";
import { supabase } from "@/integrations/supabase/client";
import { messaggioErroreProfilo } from "@/lib/hr/erroreProfilo";
import type { HrProfilo } from "@/types/hr";

export interface VoceScheda { profilo: Pick<HrProfilo, "id" | "updated_at">; dati: Partial<HrProfilo> }
const INSIEME = 5;
export const SCHEDA_CAMBIATA = "Questa scheda è cambiata nel frattempo: ricontrolla e salva di nuovo.";

/**
 * Più schede persona in un salvataggio solo. Ogni scheda vale per sé: se una non passa le altre restano salvate, e di
 * quella si sa il motivo. Chi ha cambiato la stessa scheda da un'altra parte non viene sovrascritto.
 */
export function useAggiornaSchede() {
  const companyId = useEffectiveCompanyId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (voci: VoceScheda[]) => {
      if (!companyId) throw new Error("companyId required");
      const salvate: string[] = [], errori: Record<string, string> = {};
      const salva = async ({ profilo, dati }: VoceScheda) => {
        try {
          let query = supabase.from("hr_profili").update({ ...dati, updated_at: new Date().toISOString() } as never).eq("id", profilo.id).eq("company_id", companyId);
          if (profilo.updated_at) query = query.eq("updated_at", profilo.updated_at);
          const { data, error } = await query.select("id").maybeSingle();
          if (error) throw error;
          if (data) salvate.push(profilo.id); else errori[profilo.id] = SCHEDA_CAMBIATA;
        } catch (e) { errori[profilo.id] = messaggioErroreProfilo(e); }
      };
      for (let i = 0; i < voci.length; i += INSIEME) await Promise.all(voci.slice(i, i + INSIEME).map(salva));
      return { salvate, errori };
    },
    onSettled: () => { rileggiProfili(qc, companyId); void qc.invalidateQueries({ queryKey: ["manodopera"] }); },
  });
}
