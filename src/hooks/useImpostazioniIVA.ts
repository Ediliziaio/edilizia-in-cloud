import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { useContabilitaPuoScrivere } from "@/hooks/useContabilitaPuoScrivere";

/** Una riga di `fiscalita_impostazioni_iva`: le scelte IVA dell'azienda per un anno. */
export interface ImpostazioniIVA {
  periodicita: "mensile" | "trimestrale" | "trimestrale_speciale";
  regime: "ordinario" | "forfettario" | "altro";
  iva_per_cassa: boolean;
  /** La percentuale APPLICATA nelle liquidazioni dell'anno: provvisoria
   *  (art. 19 c. 5 secondo periodo DPR 633/72). */
  pro_rata_percentuale: number | null;
  /** La percentuale DEFINITIVA dell'anno, dalla dichiarazione annuale: propone la
   *  provvisoria dell'anno dopo e determina il conguaglio. Non entra nelle
   *  liquidazioni dell'anno a cui si riferisce. */
  pro_rata_definitivo_percentuale: number | null;
  attivita_separate: boolean;
  credito_anno_precedente: number;
  metodo_acconto: "storico" | "previsionale" | "analitico";
  cf_contribuente: string | null;
  cf_dichiarante: string | null;
  codice_carica: string | null;
  cf_intermediario: string | null;
  note: string | null;
}

export interface ImpostazioniIVASalvate extends ImpostazioniIVA {
  aggiornato_il: string;
}

const COLONNE =
  "periodicita,regime,iva_per_cassa,pro_rata_percentuale,pro_rata_definitivo_percentuale,attivita_separate,credito_anno_precedente,metodo_acconto,cf_contribuente,cf_dichiarante,codice_carica,cf_intermediario,note,aggiornato_il";

/** Cosa manca perché le impostazioni bastino alla liquidazione e alla LIPE. */
export function impostazioniMancanti(i: ImpostazioniIVA | null | undefined): string[] {
  if (!i) return ["Impostazioni IVA dell'anno non compilate"];
  const out: string[] = [];
  if (!i.cf_contribuente) out.push("Codice fiscale del contribuente (frontespizio LIPE)");
  if (i.cf_contribuente?.length === 11 && !i.cf_dichiarante) out.push("Codice fiscale di chi firma la comunicazione");
  if (i.cf_dichiarante && !i.codice_carica) out.push("Codice carica del dichiarante");
  return out;
}

export function useImpostazioniIVA(anno: number) {
  const company = useEffectiveCompanyId();
  const qc = useQueryClient();
  const permessi = usePermissions();
  // Titolare, super admin e studio con accesso operativo: la stessa regola del database.
  const autorizzato = useContabilitaPuoScrivere(company);
  const puoModificare = autorizzato && !permessi.solaLettura && !permessi.isLoading;
  const key = ["fiscal-impostazioni-iva", company, anno];

  const query = useQuery({
    queryKey: key,
    enabled: !!company,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("fiscalita_impostazioni_iva" as never)
        .select(COLONNE)
        .eq("company_id", company!)
        .eq("anno", anno)
        .abortSignal(signal)
        .maybeSingle();
      if (error) throw error;
      return (data as ImpostazioniIVASalvate | null) ?? null;
    },
  });

  // Anno senza impostazioni: si propongono quelle dell'ultimo anno compilato.
  const annoPrima = useQuery({
    queryKey: ["fiscal-impostazioni-iva-precedente", company, anno],
    enabled: !!company && query.data === null,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("fiscalita_impostazioni_iva" as never)
        .select(COLONNE)
        .eq("company_id", company!)
        .lt("anno", anno)
        .order("anno", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) return null;
      return (data as ImpostazioniIVASalvate | null) ?? null;
    },
  });

  const salva = useMutation({
    mutationFn: async (valori: ImpostazioniIVA) => {
      if (!company || !puoModificare) throw Error("Modifica non autorizzata");
      const { error } = await supabase
        .from("fiscalita_impostazioni_iva" as never)
        .upsert({ company_id: company, anno, ...valori } as never, {
          onConflict: "company_id,anno",
        });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(`Impostazioni IVA ${anno} salvate`);
      void qc.invalidateQueries({ queryKey: key });
      // Periodicità, pro-rata e credito iniziale cambiano i periodi e i loro calcoli.
      void qc.invalidateQueries({ queryKey: ["fiscal-impostazioni-iva-precedente", company] });
      void qc.invalidateQueries({ queryKey: ["liquidazioni-iva", company] });
      void qc.invalidateQueries({ queryKey: ["liquidazione-righi", company] });
      void qc.invalidateQueries({ queryKey: ["contabilita-generale", company, "controllo-iva"] });
    },
    onError: (e) =>
      toast.error(
        e instanceof Error && /check|violates/i.test(e.message)
          ? "Un valore non è valido: controlla codici fiscali e percentuali."
          : e instanceof Error && /riaprile/i.test(e.message)
            ? e.message
            : "Impostazioni non salvate. Riprova.",
      ),
  });

  return {
    impostazioni: query.data,
    impostazioniAnnoPrima: annoPrima.data ?? null,
    annoPrimaInArrivo: query.data === null && annoPrima.isPending,
    isLoading: query.isPending,
    isError: query.isError,
    refetch: query.refetch,
    salva: salva.mutateAsync,
    isSalvando: salva.isPending,
    puoModificare,
  };
}
