import { useAmbitoLettura } from "./useAmbitoLettura";
import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";

export interface SaldoRicevuta {
  id: string;
  dovuto: number | null;
  pagato: number | null;
  residuo: number | null;
  iva_split: number;
  pagata_il: string | null;
  data_saldo: string | null;
  rate_pagate: number;
  rate_totali: number;
  stornata: boolean;
  /**
   * Quanto delle rate «pagate» non ha un pagamento registrato (segnate a mano,
   * senza scrittura). Già spostato dal pagato al residuo dal server. NULL se nulla.
   */
  segnata_non_registrata?: number | null;
}

const VALIDITA_MS = 30_000;
type Ambito = ReturnType<typeof useAmbitoLettura>;
function chiaveSaldi(companyId: string | null | undefined, anno: string, ambito: Ambito) {
  return ["fatture-ricevute-pagamento", "saldi", companyId, anno, ambito] as const;
}

// Solo saldi già restituiti dal server per lo stesso lettore. Se manca un
// documento, si rilegge l'intero gruppo per non mescolare istanti diversi.
export function saldiDisponibili(client: QueryClient, companyId: string, anno: number | null,
  ambito: Ambito, ids: string[]) {
  if (!ambito.utente || ambito.isImpersonating || !ids.length) return;
  const periodo = anno ? String(anno) : "all";
  const stato = client.getQueryState<Map<string, SaldoRicevuta>>(chiaveSaldi(companyId, periodo, ambito));
  if (!stato || stato.status !== "success" || stato.fetchStatus !== "idle" || stato.isInvalidated
    || Date.now() - stato.dataUpdatedAt >= VALIDITA_MS
    || stato.dataUpdatedAt > Date.now() || !(stato.data instanceof Map)) return;
  const mappa = stato.data;
  if (ids.every(id => mappa.get(id)?.id === id)) return ids.map(id => mappa.get(id)!);
}

export function useSaldiRicevute(companyId: string | null | undefined, anno: string) {
  const ambito = useAmbitoLettura();
  return useQuery({
    // Lo stesso prefisso del dettaglio aggiorna la lista quando cambiano rate e pagamenti.
    queryKey: chiaveSaldi(companyId, anno, ambito),
    enabled: !!companyId,
    staleTime: VALIDITA_MS,
    queryFn: async ({ signal }) => {
      const righe = await tutteLePagine<SaldoRicevuta>((from, to) => supabase
        .rpc("fatture_ricevute_saldi" as never, {
          p_company_id: companyId!, p_anno: anno === "all" ? null : Number(anno),
        } as never)
        .order("id").range(from, to).abortSignal(signal) as unknown as PromiseLike<{ data: SaldoRicevuta[] | null; error: unknown }>);
      return new Map(righe.map(saldo => [saldo.id, saldo]));
    },
  });
}
