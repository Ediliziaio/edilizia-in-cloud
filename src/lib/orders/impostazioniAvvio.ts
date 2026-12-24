// src/lib/orders/impostazioniAvvio.ts
/**
 * Le scelte dell'azienda sulla nascita di una commessa, lette in un colpo solo (24/12/2026).
 *
 * Sono colonne della stessa riga di `company_fasi_settings`. Chi ne vuole una parte (`useImpostazioniAvvio`,
 * `useContractWorkflowProfile`) usa questa lettura e questa chiave: aprendo una commessa la riga si chiede una volta.
 */
import { supabase } from "@/integrations/supabase/client";
import { controlliValidi, type ControlloAvvio } from "@/lib/orders/nuovaCommessa";
import { tipiDalDb, type TipoLavoro } from "@/lib/orders/tipiLavoro";

export interface ImpostazioniAvvio {
  /** Il modello di fasi di partenza dell'azienda (l'id del modello), o nessuno. */
  modelloFasi: string | null;
  /** Cosa controlla il riquadro «Cantiere da organizzare». */
  controlli: ControlloAvvio[];
  /** I lavori che l'azienda ha detto di fare; null = non l'ha detto (vale il settore). */
  tipiLavoro: TipoLavoro[] | null;
  /** Per tipo di lavoro: da dove vengono le misure definitive. Se manca, la regola di partenza. */
  misureRegola: RegolaMisure;
  /** Come l'azienda organizza i contratti, com'è scritto nel database: lo interpreta `contractWorkflowProfile`. */
  profiloContratto: string | null;
}

export type RegolaMisure = Partial<Record<TipoLavoro, "sopralluogo" | "definitive">>;

export const chiaveImpostazioniAvvio = (companyId: string | undefined) => ["impostazioni-avvio", companyId, "completa"] as const;

/** Una lettura fallita resta un errore: chi la usa decide cosa mostrare. */
export const letturaImpostazioniAvvio = (companyId: string | undefined) => ({
  queryKey: chiaveImpostazioniAvvio(companyId),
  enabled: !!companyId,
  staleTime: 60_000,
  queryFn: async (): Promise<ImpostazioniAvvio> => {
    const { data, error } = await supabase
      .from("company_fasi_settings")
      .select("modello_fasi_predefinito, controlli_avvio, tipi_lavoro, misure_regola, contract_workflow_profile")
      .eq("company_id", companyId!)
      .maybeSingle();
    if (error) throw error;
    return {
      modelloFasi: data?.modello_fasi_predefinito ?? null,
      controlli: controlliValidi(data?.controlli_avvio),
      tipiLavoro: tipiDalDb(data?.tipi_lavoro),
      misureRegola: (data?.misure_regola as RegolaMisure | null | undefined) ?? {},
      profiloContratto: data?.contract_workflow_profile ?? null,
    };
  },
});
