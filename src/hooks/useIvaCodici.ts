import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import type { CodiceIva, LatoIva, RegimeIva, RegistroIvaCodice } from "@/lib/contabilita/ivaCodici";
import { aggiornaIva } from "@/lib/contabilita/aggiornaIva";

const COLONNE =
  "id,codice,descrizione,aliquota,lato,regime,detraibile_percentuale,natura_sdi,registro,attivo,norma";

export interface CodiceIvaDaSalvare {
  id?: string | null;
  codice: string;
  descrizione: string;
  aliquota: number | null;
  lato: LatoIva;
  regime: RegimeIva;
  detraibile_percentuale: number;
  natura_sdi: string | null;
  registro: RegistroIvaCodice | null;
  attivo: boolean;
  /** «art. 10 DPR 633/1972»; vuota = nessuna norma (la si toglie). */
  norma: string | null;
}

/**
 * L'anagrafica dei codici IVA dell'azienda. Le scritture passano dalle funzioni
 * SECURITY DEFINER (`iva_codice_salva`, `iva_codice_attiva`,
 * `iva_codici_precarica`): sulla tabella il browser ha solo la SELECT.
 */
export function useIvaCodici() {
  const company = useEffectiveCompanyId();
  const qc = useQueryClient();
  const permessi = usePermissions();
  const puoModificare = permessi.isAdmin && !permessi.solaLettura && !permessi.isLoading;
  const key = ["iva-codici", company];

  const query = useQuery({
    queryKey: key,
    enabled: !!company,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("iva_codici" as never)
        .select(COLONNE)
        .eq("company_id", company!)
        .order("codice", { ascending: true })
        .abortSignal(signal);
      if (error) throw error;
      return ((data ?? []) as unknown as CodiceIva[]).map((c) => ({
        ...c,
        aliquota: c.aliquota === null ? null : Number(c.aliquota),
        detraibile_percentuale: Number(c.detraibile_percentuale ?? 100),
      }));
    },
  });

  const invalida = (): void => { void qc.invalidateQueries({ queryKey: key }); void aggiornaIva(qc, company); };
  const errore = (e: unknown, fallback: string): void =>
    void toast.error(
      e instanceof Error && /duplicate key|already exists/i.test(e.message)
        ? "Esiste già un codice con questa sigla."
        : e instanceof Error && /permesso/i.test(e.message)
          ? e.message
          : e instanceof Error && /check|violates/i.test(e.message)
            ? "Un valore non è valido: controlla aliquota, natura e percentuale."
            : fallback,
    );

  const salva = useMutation({
    mutationFn: async (v: CodiceIvaDaSalvare) => {
      if (!company || !puoModificare) throw Error("Modifica non autorizzata");
      const { error } = await supabase.rpc("iva_codice_salva" as never, {
        p_company: company,
        p_codice: v.codice,
        p_descrizione: v.descrizione,
        p_regime: v.regime,
        p_id: v.id ?? null,
        p_aliquota: v.aliquota,
        p_lato: v.lato,
        p_detraibile: v.detraibile_percentuale,
        p_natura: v.natura_sdi,
        p_registro: v.registro,
        p_attivo: v.attivo,
        // Stringa vuota = togli la norma; NULL lascerebbe quella che c'è.
        p_norma: v.norma ?? "",
      } as never);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      toast.success(v.id ? `Codice ${v.codice.toUpperCase()} aggiornato` : `Codice ${v.codice.toUpperCase()} creato`);
      invalida();
    },
    onError: (e) => errore(e, "Codice non salvato. Riprova."),
  });

  const attiva = useMutation({
    mutationFn: async ({ id, attivo }: { id: string; attivo: boolean }) => {
      if (!puoModificare) throw Error("Modifica non autorizzata");
      const { error } = await supabase.rpc("iva_codice_attiva" as never, { p_id: id, p_attivo: attivo } as never);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      toast.success(v.attivo ? "Codice riattivato" : "Codice disattivato: non si propone più, i documenti restano");
      invalida();
    },
    onError: (e) => errore(e, "Non è stato possibile cambiare lo stato del codice."),
  });

  const precarica = useMutation({
    mutationFn: async () => {
      if (!company || !puoModificare) throw Error("Modifica non autorizzata");
      const { data, error } = await supabase.rpc("iva_codici_precarica" as never, { p_company: company } as never);
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: (n) => {
      toast.success(n > 0 ? `${n} codici standard aggiunti` : "Nessun codice da aggiungere: c'erano già tutti");
      invalida();
    },
    onError: (e) => errore(e, "Codici standard non caricati. Riprova."),
  });

  return {
    codici: query.data ?? [],
    isLoading: query.isPending,
    isError: query.isError,
    refetch: query.refetch,
    salva: salva.mutateAsync,
    isSalvando: salva.isPending,
    attiva: attiva.mutateAsync,
    precarica: precarica.mutateAsync,
    isPrecaricando: precarica.isPending,
    puoModificare,
  };
}
