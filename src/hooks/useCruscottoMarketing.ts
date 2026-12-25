/**
 * Le letture di Cruscotto → Marketing oltre ai numeri principali (`useMarketingDashboard`): cosa
 * aspetta una mossa, quanto ha lavorato ognuno, i dodici mesi. Le chiavi sono quelle di sempre.
 */
import { useQuery } from "@tanstack/react-query";
import type { MeseMarketing } from "@/components/cruscotto/marketing/AndamentoMarketing";
import type { ScelteMarketing } from "@/hooks/useMarketingDashboard";
import { supabase } from "@/integrations/supabase/client";
import { intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { DaFareMarketing, PersonaAttiva } from "@/lib/cruscotto/marketing";
import { safeNumber } from "@/lib/numberUtils";

const TRE_MINUTI = 3 * 60_000;

async function leggi<T>(funzione: string, argomenti: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(funzione as never, argomenti as never);
  if (error) throw error;
  return data as unknown as T;
}

/** Riguarda oggi, non il periodo: un lead mai chiamato aspetta anche se si guarda il mese scorso. */
export function useDaFareMarketing(companyId: string, persone: string[] | null, pipelineId: string | null) {
  return useQuery({
    queryKey: ["marketing-da-fare", companyId, persone, pipelineId],
    queryFn: () => leggi<DaFareMarketing>("marketing_da_fare", { p_company_id: companyId, p_assigned_user_ids: persone, p_pipeline_id: pipelineId }),
    staleTime: TRE_MINUTI,
  });
}

/** Chiamate, note, messaggi ed esiti di ogni persona. Non sa dividere per fonte né per pipeline. */
export function useAttivitaTeam(companyId: string, da: Date, a: Date, persone: string[] | null, attiva: boolean) {
  const [dal, al] = [da.toISOString(), a.toISOString()];
  return useQuery({
    queryKey: ["marketing-attivita-team", companyId, dal.slice(0, 13), al.slice(0, 13), persone],
    queryFn: () => leggi<{ persone: PersonaAttiva[] }>("marketing_attivita_team", { p_company_id: companyId, p_date_from: dal, p_date_to: al, p_assigned_user_ids: persone }),
    enabled: attiva,
    staleTime: TRE_MINUTI,
  });
}

/** Gli ultimi dodici mesi, sommati nel database con gli stessi filtri dei numeri in cima. */
export function useAndamentoMarketing(companyId: string, persone: string[] | null, { sources, pipelineId }: ScelteMarketing, attivo: boolean) {
  return useQuery({
    queryKey: ["marketing-dashboard-trend-12m", companyId, persone, sources, pipelineId],
    queryFn: async (): Promise<MeseMarketing[]> => {
      const righe = await leggi<Array<{ mese_key: string; lead: number; appuntamenti: number; contratti: number }> | null>("marketing_trend_12m", {
        p_company_id: companyId, p_assigned_user_ids: persone, p_sources: sources.length > 0 ? sources : null, p_pipeline_id: pipelineId,
      });
      const perMese = new Map((righe ?? []).map((r) => [r.mese_key, r]));
      const oggi = new Date();
      return Array.from({ length: 12 }, (_, indice) => {
        // dal primo del mese: il 31 ottobre, «31 settembre» diventava 1 ottobre e settembre spariva
        const primo = new Date(oggi.getFullYear(), oggi.getMonth() - (11 - indice), 1);
        const key = `${primo.getFullYear()}-${String(primo.getMonth() + 1).padStart(2, "0")}`;
        const riga = perMese.get(key);
        return {
          key,
          mese: `${primo.toLocaleDateString(intlCampo(), { month: "short" }).replace(".", "")} '${String(primo.getFullYear()).slice(-2)}`,
          lead: safeNumber(riga?.lead), appuntamenti: safeNumber(riga?.appuntamenti), contratti: safeNumber(riga?.contratti),
        };
      });
    },
    enabled: attivo,
    staleTime: 5 * 60_000,
  });
}
