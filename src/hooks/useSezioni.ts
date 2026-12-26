/** Le sezioni spente dall'azienda: chi le legge (menu, schede, guardia) e chi le cambia (Impostazioni, superadmin). */
import { createContext, useContext, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { indirizzoSpento } from "@/lib/sezioni/catalogo";

export interface SezioneSpenta { sezione: string; spenta_da_nome: string | null; spenta_il: string }

export const chiaveSezioni = (companyId: string | undefined) => ["azienda-sezioni-spente", companyId] as const;

// La tabella non è ancora in types.ts: ci entra quando la migrazione `azienda_sezioni_spente` viene applicata.
export function useSezioniDi(companyId: string | undefined) {
  return useQuery({
    queryKey: chiaveSezioni(companyId),
    enabled: !!companyId,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    retry: 1,
    meta: { silent: true }, // se non si legge si mostra tutto: niente avviso su ogni pagina
    queryFn: async (): Promise<SezioneSpenta[]> => {
      const { data, error } = await supabase.from("azienda_sezioni_spente" as never)
        .select("sezione, spenta_da_nome, spenta_il").eq("company_id", companyId!);
      if (error) throw error;
      return (data ?? []) as unknown as SezioneSpenta[];
    },
  });
}

interface Spente { spenta: (id: string) => boolean; urlSpento: (url: string) => boolean }

/** Una lettura sola, nel guscio dell'app (CompanyLayout). Fuori dal guscio è tutto acceso. */
export const SezioniSpente = createContext<Spente>({ spenta: () => false, urlSpento: () => false });
export const useSezioniSpente = () => useContext(SezioniSpente);

/** Per l'azienda aperta: cosa è spento. Nel dubbio (lettura fallita, tabella assente) è tutto acceso. */
export function useLeggiSezioniSpente(companyId: string | undefined): Spente {
  const { data } = useSezioniDi(companyId);
  return useMemo(() => {
    const spente: ReadonlySet<string> = new Set((Array.isArray(data) ? data as SezioneSpenta[] : []).map((r) => r.sezione));
    return { spenta: (id) => spente.has(id), urlSpento: (url) => indirizzoSpento(url, spente) };
  }, [data]);
}

export function useImpostaSezione(companyId: string | undefined) {
  const qc = useQueryClient();
  const chiave = chiaveSezioni(companyId);
  return useMutation({
    // Una alla volta: due clic veloci sulla stessa sezione arrivano nell'ordine giusto.
    mutationKey: chiave,
    scope: { id: `sezioni-${companyId}` },
    mutationFn: async ({ id, accesa }: { id: string; accesa: boolean }) => {
      const { error } = await supabase.rpc("azienda_sezione_imposta" as never, { p_azienda: companyId, p_sezione: id, p_accesa: accesa } as never);
      if (error) throw error;
    },
    onMutate: async ({ id, accesa }) => {
      await qc.cancelQueries({ queryKey: chiave });
      const prima = qc.getQueryData<SezioneSpenta[]>(chiave)?.find((r) => r.sezione === id);
      qc.setQueryData<SezioneSpenta[]>(chiave, (r = []) => {
        const altre = r.filter((x) => x.sezione !== id);
        return accesa ? altre : [...altre, { sezione: id, spenta_da_nome: null, spenta_il: new Date().toISOString() }];
      });
      return { prima };
    },
    // Si rimette a posto solo questa: le altre cambiate nel frattempo restano.
    onError: (_e, { id }, c) => qc.setQueryData<SezioneSpenta[]>(chiave, (r = []) => [...r.filter((x) => x.sezione !== id), ...(c?.prima ? [c.prima] : [])]),
    // Si rilegge dopo l'ultima: rileggere con altre in coda le farebbe lampeggiare.
    onSettled: () => { if (qc.isMutating({ mutationKey: chiave }) === 1) { void qc.invalidateQueries({ queryKey: chiave }); void qc.invalidateQueries({ queryKey: queryKeys.admin.companyFlagAuditLog(companyId ?? "") }); } },
  });
}
