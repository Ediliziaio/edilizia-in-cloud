import { useQuery } from "@tanstack/react-query";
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

export function useSaldiRicevute(companyId: string | null | undefined, anno: string) {
  return useQuery({
    // Lo stesso prefisso del dettaglio aggiorna la lista quando cambiano rate e pagamenti.
    queryKey: ["fatture-ricevute-pagamento", "saldi", companyId, anno],
    enabled: !!companyId,
    staleTime: 30_000,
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

// Stessa proiezione della fattura. Trasferisce solo i saldi dei documenti visibili nella voce aperta.
export function useSaldiVoce(companyId: string | undefined, userId: string | undefined, ids: string[]) {
  const chiavi = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ["fatture-ricevute-pagamento", "saldi", companyId, "voce", userId, chiavi],
    enabled: !!companyId && !!userId && chiavi.length > 0,
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      const saldi = new Map<string, SaldoRicevuta>();
      for (let i = 0; i < chiavi.length; i += 100) {
        const righe = await tutteLePagine<SaldoRicevuta>((from, to) => supabase
          .rpc("fatture_ricevute_saldi" as never, { p_company_id: companyId!, p_anno: null } as never)
          .in("id", chiavi.slice(i, i + 100))
          .order("id").range(from, to).abortSignal(signal) as unknown as PromiseLike<{ data: SaldoRicevuta[] | null; error:unknown }>);
        for (const r of righe) saldi.set(r.id, r);
      }
      return saldi;
    },
  });
}
