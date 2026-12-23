import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { LettoreRicevuta } from "@/lib/fatturazione/letturaRicevuta";
type Lettura = { id: string; stato: string; da_leggere: boolean };
const chiaveLettori = (companyId: string | null | undefined) => ["fatture-ricevute-lettori", companyId];

/** Badge e contatori subito, senza riscaricare tutto l'elenco. */
function applicaLettura(client: QueryClient, companyId: string, updated: Lettura) {
  // Update badges and derived counters immediately, without downloading the entire register.
  client.setQueriesData<
    ({ id: string; stato: string; da_leggere?: boolean | null } & Record<
      string,
      unknown
    >)[]
  >({ queryKey: ["fatture-ricevute", companyId] }, (rows) =>
    Array.isArray(rows)
      ? rows.map((row) =>
          row.id === updated.id ? { ...row, ...updated } : row,
        )
      : rows,
  );
  client.setQueryData<{ fattura: Record<string, unknown> }>(
    ["fattura-ricevuta-riepilogo", companyId, updated.id],
    (old) =>
      old ? { ...old, fattura: { ...old.fattura, ...updated } } : old,
  );
  void client.invalidateQueries({
    queryKey: ["fatture-ricevute-tipi-fornitori", companyId],
  });
  void client.invalidateQueries({ queryKey: chiaveLettori(companyId) });
}

/** Chi ha aperto le fatture dell'azienda: { fattura: persone }. */
export function useLettoriRicevute(companyId: string | null | undefined) {
  return useQuery({
    queryKey: chiaveLettori(companyId),
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("fatture_ricevute_lettori", { p_company: companyId! });
      if (error) throw error;
      return (data ?? {}) as unknown as Record<string, LettoreRicevuta[]>;
    },
  });
}

/**
 * Da chiamare a ogni apertura, anche se la fattura è già letta: registra chi l'ha aperta.
 * Decide il server: per l'assistenza non segna niente. Se non riesce, la fattura resta
 * «Non letta» e chi la sta guardando non viene interrotto.
 */
export function useApriRicevuta(companyId: string | null | undefined) {
  const client = useQueryClient();
  return useCallback(async (id: string) => {
    if (!companyId) return;
    const { data, error } = await supabase.rpc("fattura_ricevuta_aperta", { p_company: companyId, p_fattura: id });
    const esito = data as unknown as Lettura | null;
    if (error || esito?.id !== id || typeof esito.da_leggere !== "boolean") return;
    applicaLettura(client, companyId, esito);
  }, [client, companyId]);
}

export function useLetturaRicevuta(companyId: string | null | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      daLeggere,
    }: {
      id: string;
      daLeggere: boolean;
    }) => {
      if (!companyId) throw new Error("Azienda non disponibile");
      const { data, error } = await supabase.rpc(
        "fattura_ricevuta_lettura" as never,
        {
          p_company: companyId,
          p_fattura: id,
          p_da_leggere: daLeggere,
        } as never,
      );
      if (error) throw error;
      const result = data as unknown as Lettura;
      if (!result || result.id !== id || typeof result.da_leggere !== "boolean")
        throw new Error("Stato di lettura non aggiornato");
      return result;
    },
    onSuccess: (updated) => applicaLettura(client, companyId!, updated),
    onError: (error) =>
      toast.error("Stato di lettura non aggiornato", {
        description: messaggioErrore(error),
      }),
  });
}
