import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/**
 * Le email di outreach spedite da ogni casella, da sempre: servono per giudicare
 * la reputazione sul TASSO di rimbalzi (saluteCasella), non sul numero.
 *
 * Le righe sono decine di migliaia (17.062 al 17/12/2026): dal browser non si
 * contano, e PostgREST qui non ha gli aggregati. Le conta la funzione SQL
 * `outreach_inviate_per_casella` (proposta 20261217_outreach_inviate_per_casella).
 * Finché la funzione non c'è, la mappa è null e la salute resta sul conto
 * assoluto di prima: niente errore a schermo.
 */
export function useInviatePerCasella(companyId: string) {
  return useQuery({
    queryKey: ["outreach-inviate-per-casella", companyId],
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<Record<string, number> | null> => {
      const { data, error } = await supabase.rpc("outreach_inviate_per_casella" as never, { p_company: companyId } as never);
      if (error) return null;
      const out: Record<string, number> = {};
      for (const r of (data ?? []) as unknown as { sender_id: string; inviate: number }[]) out[r.sender_id] = Number(r.inviate) || 0;
      return out;
    },
  });
}
