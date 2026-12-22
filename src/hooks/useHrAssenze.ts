import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import type { HrAssenza } from "@/types/hrDocumenti";
import { toast } from "sonner";
import { aggiornaPresenze } from "@/lib/personale/aggiornaPresenze";
import { readAllPages } from "@/lib/personale/readAllPages";
import type { AssenzaScheda } from "@/lib/personale/avvisiPresenze";
import { TIPI_RICHIESTA_ASSENZA, type RichiestaAssenza } from "@/lib/personale/assenzeUnite";

export function useHrAssenze(profiloId: string | null | undefined) {
  return useQuery({
    queryKey: ["hr-assenze", profiloId],
    enabled: !!profiloId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hr_assenze_eventi")
        .select("*")
        .eq("hr_profilo_id", profiloId!)
        .order("data_inizio", { ascending: false });
      if (error) throw error;
      return (data ?? []) as HrAssenza[];
    },
    staleTime: 60 * 1000,
  });
}

/**
 * Le richieste di assenza della persona, in sola lettura. La chiave inizia con
 * "hr-richieste": chi crea o approva una richiesta aggiorna anche questo elenco.
 */
export function useRichiesteAssenzaPersona(companyId: string | null | undefined, profiloId: string | null | undefined, userId?: string | null) {
  return useQuery({
    queryKey: ["hr-richieste", "assenze-persona", companyId, profiloId, userId ?? null],
    enabled: !!companyId && !!profiloId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("hr_richieste")
        .select("id, tipo, stato, data_inizio, data_fine, ore_richieste")
        .eq("company_id", companyId!)
        // Chi chiede ferie dall'app senza scheda collegata lascia solo il suo account.
        .or(userId ? `profilo_id.eq.${profiloId},and(profilo_id.is.null,user_id.eq.${userId})` : `profilo_id.eq.${profiloId}`)
        .in("tipo", [...TIPI_RICHIESTA_ASSENZA])
        .order("data_inizio", { ascending: false });
      if (error) throw error;
      return (data ?? []) as RichiestaAssenza[];
    },
    staleTime: 60 * 1000,
  });
}

/** Le assenze scritte nelle schede che toccano un periodo, di tutta l'azienda: servono a Presenze. */
export function useHrAssenzePeriodo(companyId: string | null | undefined, dal: string, al: string, enabled = true) {
  return useQuery({
    queryKey: ["hr-assenze", "azienda", companyId, dal, al],
    enabled: enabled && !!companyId,
    queryFn: ({ signal }) => readAllPages<AssenzaScheda>((from, to) => supabase
      .from("hr_assenze_eventi")
      .select("id, hr_profilo_id, tipo, data_inizio, data_fine")
      .eq("company_id", companyId!)
      .lte("data_inizio", al)
      .or(`data_fine.gte.${dal},and(data_fine.is.null,data_inizio.gte.${dal})`)
      .order("data_inizio").order("id").range(from, to).abortSignal(signal)),
    staleTime: 60 * 1000,
  });
}

export function useUpsertHrAssenza(profiloId: string) {
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  return useMutation({
    mutationFn: async (a: Partial<HrAssenza> & { id?: string }) => {
      const { id, created_at, updated_at, ...rest } = a as any;
      for (const f of ["data_fine", "protocollo", "note", "certificato_path", "certificato_name"]) {
        if (rest[f] === "") rest[f] = null;
      }
      if (rest.giorni === "" || rest.giorni == null) rest.giorni = null;
      if (id) {
        const { error } = await supabase.from("hr_assenze_eventi").update(rest).eq("id", id);
        if (error) throw error;
      } else {
        const uid = (await supabase.auth.getUser()).data.user?.id ?? null;
        const { error } = await supabase.from("hr_assenze_eventi").insert({
          ...rest, hr_profilo_id: profiloId, company_id: companyId, created_by: uid,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-assenze"] });
      void aggiornaPresenze(qc);
      toast.success("Assenza salvata");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Errore salvataggio assenza"),
  });
}

export function useDeleteHrAssenza(profiloId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: HrAssenza) => {
      // Prima la riga, poi il file: se la riga non si elimina, il certificato resta.
      const { data, error } = await supabase.from("hr_assenze_eventi").delete().eq("id", a.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Assenza non eliminata. Aggiorna la pagina e riprova.");
      if (a.certificato_path) {
        // La riga non c'è più: un file rimasto non deve far sembrare fallita l'eliminazione.
        const { error: erroreFile } = await supabase.storage.from("hr-documenti").remove([a.certificato_path]);
        if (erroreFile) console.warn("Certificato non rimosso", erroreFile);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hr-assenze"] });
      void aggiornaPresenze(qc);
      toast.success("Assenza eliminata");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Errore eliminazione"),
  });
}
