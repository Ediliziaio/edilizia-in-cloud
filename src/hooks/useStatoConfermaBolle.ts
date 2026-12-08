/**
 * Lo stato di ogni bolla rispetto alla merce (L1, 07/12/2026): `public.ddt_stato_conferma`,
 * calcolato dal database e mai scritto a mano. Serve all'elenco per dire quali bolle hanno merce
 * arrivata e non ancora confermata (né giacenza né materiale della commessa).
 */
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { documentiDb } from "@/lib/ddt/documentiPersistenti";
import { queryKeys } from "@/lib/queryKeys";

export type StatoConfermaBolla = "caricata" | "da_confermare" | "confermata" | "fatturata" | "senza_righe";

export interface StatoBolla {
  ddt_id: string;
  righe: number;
  righe_aperte: number;
  stato: StatoConfermaBolla;
}

export const chiaveStatoConfermaBolle = (companyId: string | undefined) =>
  [...queryKeys.ddtRicezione.all, "stato-conferma", companyId] as const;

export function useStatoConfermaBolle() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  return useQuery<Map<string, StatoBolla>>({
    queryKey: chiaveStatoConfermaBolle(companyId),
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await documentiDb.rpc("ddt_stato_conferma", { p_company: companyId });
      if (error) throw error;
      return new Map(((data ?? []) as StatoBolla[]).map((s) => [s.ddt_id, s]));
    },
  });
}
