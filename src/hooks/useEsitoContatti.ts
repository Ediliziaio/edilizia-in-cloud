/** Cosa sono diventati i contatti di una campagna: appuntamenti e lavori presi, letti da agenda e trattative. */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const A_BLOCCHI = 100;
const stato = (v: unknown) => String(v ?? "").trim().toLowerCase();

export interface EsitoContatti { conAppuntamento: Set<string>; presi: Set<string>; valoreCent: number }

export function useEsitoContatti(companyId: string | undefined, ids: string[]) {
  return useQuery({
    queryKey: ["esito-contatti-inserzioni", companyId, ids],
    enabled: !!companyId && ids.length > 0, staleTime: 60_000,
    queryFn: async (): Promise<EsitoContatti> => {
      const esito: EsitoContatti = { conAppuntamento: new Set(), presi: new Set(), valoreCent: 0 };
      for (let i = 0; i < ids.length; i += A_BLOCCHI) {
        const blocco = ids.slice(i, i + A_BLOCCHI);
        const [trattative, appuntamenti] = await Promise.all([
          supabase.from("marketing_opportunities").select("contact_id, status, value").eq("company_id", companyId!).is("deleted_at", null).in("contact_id", blocco),
          supabase.from("appointments").select("contact_id, status").eq("company_id", companyId!).in("contact_id", blocco),
        ]);
        if (trattative.error) throw trattative.error;
        if (appuntamenti.error) throw appuntamenti.error;
        for (const r of appuntamenti.data ?? []) if (r.contact_id && !["cancelled", "canceled", "annullato"].includes(stato(r.status))) esito.conAppuntamento.add(r.contact_id);
        for (const r of trattative.data ?? []) if (["won", "closed_won", "vinto"].includes(stato(r.status))) {
          esito.presi.add(r.contact_id);
          esito.valoreCent += Math.round(Number(r.value ?? 0) * 100);
        }
      }
      return esito;
    },
  });
}
