import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useImpostazioniIVA } from "@/hooks/useImpostazioniIVA";
import {
  prospettoRettificheAnno,
  SOGLIA_COSTO_UNITARIO,
  type BeneSorvegliato,
  type NaturaBene,
  type StatoBene,
} from "@/lib/contabilita/rettificaDetrazione";

/**
 * Il registro dei beni sotto sorveglianza (art. 19-bis2 DPR 633/72; art. 59 del Testo unico
 * IVA dal 2027) e il prospetto delle rettifiche dell'anno.
 *
 * Il calcolo sta in `src/lib/contabilita/rettificaDetrazione.ts`, provato dai test: qui si
 * legge il registro, si prende la percentuale di detrazione dell'anno dalle impostazioni IVA
 * e si mette insieme il prospetto.
 */

const COLONNE =
  "id,fattura_ricevuta_id,documento_riferimento,descrizione,natura,data_acquisto," +
  "data_entrata_funzione,data_ultimazione,costo_unitario,imposta_acquisto,imposta_detratta," +
  "percentuale_detrazione_origine,coefficiente_ammortamento,pro_rata_applicabile," +
  "opzione_sotto_soglia,anno_inizio_sorveglianza,anni_sorveglianza,anno_fine_sorveglianza," +
  "stato,data_uscita,motivo_uscita,cessione_imponibile,imposta_cessione,note";

interface RigaDb {
  id: string;
  fattura_ricevuta_id: string | null;
  documento_riferimento: string | null;
  descrizione: string;
  natura: NaturaBene;
  data_acquisto: string;
  data_entrata_funzione: string | null;
  data_ultimazione: string | null;
  costo_unitario: number | string;
  imposta_acquisto: number | string;
  imposta_detratta: number | string;
  percentuale_detrazione_origine: number | string;
  coefficiente_ammortamento: number | string | null;
  pro_rata_applicabile: boolean;
  opzione_sotto_soglia: boolean;
  anno_inizio_sorveglianza: number | null;
  anni_sorveglianza: number;
  anno_fine_sorveglianza: number | null;
  stato: StatoBene;
  data_uscita: string | null;
  motivo_uscita: string | null;
  cessione_imponibile: boolean | null;
  imposta_cessione: number | string | null;
  note: string | null;
}

/** Postgres restituisce i `numeric` come stringa: qui diventano numeri una volta sola. */
function numero(v: number | string | null): number {
  if (v === null) return 0;
  return typeof v === "number" ? v : Number.parseFloat(v);
}

export interface BeneInRegistro extends BeneSorvegliato {
  fatturaRicevutaId: string | null;
  documentoRiferimento: string | null;
  motivoUscita: string | null;
  note: string | null;
}

function daDb(r: RigaDb): BeneInRegistro {
  return {
    id: r.id,
    descrizione: r.descrizione,
    natura: r.natura,
    dataAcquisto: r.data_acquisto,
    dataEntrataFunzione: r.data_entrata_funzione,
    dataUltimazione: r.data_ultimazione,
    costoUnitario: numero(r.costo_unitario),
    impostaAcquisto: numero(r.imposta_acquisto),
    impostaDetratta: numero(r.imposta_detratta),
    percentualeDetrazioneOrigine: numero(r.percentuale_detrazione_origine),
    coefficienteAmmortamento:
      r.coefficiente_ammortamento === null ? null : numero(r.coefficiente_ammortamento),
    proRataApplicabile: r.pro_rata_applicabile,
    opzioneSottoSoglia: r.opzione_sotto_soglia,
    stato: r.stato,
    dataUscita: r.data_uscita,
    cessioneImponibile: r.cessione_imponibile ?? null,
    impostaCessione: r.imposta_cessione === null || r.imposta_cessione === undefined ? null : numero(r.imposta_cessione),
    fatturaRicevutaId: r.fattura_ricevuta_id,
    documentoRiferimento: r.documento_riferimento,
    motivoUscita: r.motivo_uscita,
    note: r.note,
  };
}

export interface DatiBene {
  id?: string;
  descrizione: string;
  natura: NaturaBene;
  dataAcquisto: string;
  dataEntrataFunzione: string | null;
  dataUltimazione: string | null;
  costoUnitario: number;
  impostaAcquisto: number;
  impostaDetratta: number;
  percentualeDetrazioneOrigine: number;
  coefficienteAmmortamento: number | null;
  proRataApplicabile: boolean;
  opzioneSottoSoglia: boolean;
  fatturaRicevutaId: string | null;
  documentoRiferimento: string | null;
  note: string | null;
}

/** L'uscita di un bene dalla sorveglianza, come la registra `iva_bene_sorvegliato_esci`. */
export interface UscitaBene {
  id: string;
  stato: StatoBene;
  data: string;
  motivo: string;
  /** Solo per la vendita: è soggetta a IVA? */
  cessioneImponibile: boolean | null;
  /** Solo per la vendita: l'IVA in fattura, tetto dell'aumento di detrazione. */
  impostaCessione: number | null;
}

export function useBeniSorvegliati(anno: number) {
  const company = useEffectiveCompanyId();
  const qc = useQueryClient();
  const impostazioni = useImpostazioniIVA(anno);
  const chiave = ["iva-beni-sorvegliati", company];

  const registro = useQuery({
    queryKey: chiave,
    enabled: !!company,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("iva_beni_sorvegliati" as never)
        .select(COLONNE)
        .eq("company_id", company!)
        .order("data_acquisto", { ascending: false })
        .abortSignal(signal);
      if (error) throw error;
      return ((data ?? []) as unknown as RigaDb[]).map(daDb);
    },
  });

  // I pro-rata definitivi degli altri anni: servono ai beni entrati in funzione dopo l'anno d'acquisto.
  const definitive = useQuery({
    queryKey: ["iva-pro-rata-definitivi", company],
    enabled: !!company,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("fiscalita_impostazioni_iva" as never)
        .select("anno,pro_rata_definitivo_percentuale")
        .eq("company_id", company!)
        .abortSignal(signal);
      if (error) throw error;
      return ((data ?? []) as unknown as { anno: number; pro_rata_definitivo_percentuale: number | string | null }[])
        .filter((r) => r.pro_rata_definitivo_percentuale !== null)
        .map((r) => [r.anno, numero(r.pro_rata_definitivo_percentuale)] as const);
    },
  });

  // La percentuale di detrazione dell'anno è il pro-rata DEFINITIVO, quello della dichiarazione. Finché non
  // c'è si usa il provvisorio, e lo si dice: è una stima. Se non c'è nemmeno quello il prospetto elenca i
  // beni e non calcola, invece di dare zero per buono.
  const definitiva = impostazioni.impostazioni?.pro_rata_definitivo_percentuale ?? null;
  const percentualeAnno = definitiva ?? impostazioni.impostazioni?.pro_rata_percentuale ?? null;

  const prospetto = useMemo(() => {
    const perAnno = new Map(definitive.data ?? []);
    return prospettoRettificheAnno(registro.data ?? [], anno, percentualeAnno, (a) => perAnno.get(a) ?? null);
  }, [registro.data, definitive.data, anno, percentualeAnno]);

  const salva = useMutation({
    mutationFn: async (d: DatiBene) => {
      const { data, error } = await supabase.rpc("iva_bene_sorvegliato_salva" as never, {
        p_company: company,
        p_descrizione: d.descrizione,
        p_natura: d.natura,
        p_data_acquisto: d.dataAcquisto,
        p_costo_unitario: d.costoUnitario,
        p_imposta_acquisto: d.impostaAcquisto,
        p_imposta_detratta: d.impostaDetratta,
        p_percentuale_origine: d.percentualeDetrazioneOrigine,
        p_id: d.id ?? null,
        p_fattura_ricevuta_id: d.fatturaRicevutaId,
        p_documento_riferimento: d.documentoRiferimento,
        p_data_entrata_funzione: d.dataEntrataFunzione,
        p_data_ultimazione: d.dataUltimazione,
        p_coefficiente: d.coefficienteAmmortamento,
        p_pro_rata_applicabile: d.proRataApplicabile,
        p_opzione_sotto_soglia: d.opzioneSottoSoglia,
        p_note: d.note,
      } as never);
      if (error) throw error;
      return data as unknown as string;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chiave });
      toast.success("Bene salvato nel registro");
    },
    onError: (e: Error) => toast.error(e.message || "Non è stato possibile salvare il bene"),
  });

  const esci = useMutation({
    mutationFn: async (v: UscitaBene) => {
      const { error } = await supabase.rpc("iva_bene_sorvegliato_esci" as never, {
        p_id: v.id,
        p_stato: v.stato,
        p_data_uscita: v.data,
        p_motivo: v.motivo,
        p_cessione_imponibile: v.stato === "ceduto" ? v.cessioneImponibile : null,
        p_imposta_cessione: v.stato === "ceduto" && v.cessioneImponibile ? v.impostaCessione : null,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chiave });
      toast.success("Uscita dalla sorveglianza registrata");
    },
    onError: (e: Error) => toast.error(e.message || "Non è stato possibile registrare l'uscita"),
  });

  const riapri = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("iva_bene_sorvegliato_riapri" as never, {
        p_id: id,
      } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: chiave });
      toast.success("Bene rimesso sotto sorveglianza");
    },
    onError: (e: Error) => toast.error(e.message || "Non è stato possibile riaprire il bene"),
  });

  return {
    beni: registro.data ?? [],
    prospetto,
    percentualeAnno,
    /** La percentuale dell'anno è ancora quella provvisoria: gli importi sono una stima. */
    provvisoria: percentualeAnno !== null && definitiva === null,
    isLoading: registro.isLoading || impostazioni.isLoading || definitive.isLoading,
    isError: registro.isError || definitive.isError,
    refetch: () => Promise.all([registro.refetch(), definitive.refetch()]),
    salva,
    esci,
    riapri,
  };
}

/**
 * Candidati da confermare: fatture d'acquisto che *potrebbero* portare un bene sorvegliato.
 *
 * È un suggerimento, non una regola. Nessuna di queste fatture entra nel registro da sola:
 * un bene messo in sorveglianza per sbaglio produce rettifiche sbagliate per cinque o dieci
 * anni, quindi la scelta resta di chi tiene la contabilità. Il filtro guarda la
 * classificazione automatica della fattura e l'importo, e nulla di più: non sa distinguere
 * l'acquisto di un bene strumentale dal suo noleggio.
 */
export function useCandidatiBeniSorvegliati(anno: number, giaNelRegistro: string[]) {
  const company = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["iva-beni-sorvegliati-candidati", company, anno],
    enabled: !!company,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("fatture_ricevute")
        .select(
          "id,numero_fattura,data_fattura,cedente_ragione_sociale,imponibile_totale,iva_totale,detraibilita_percentuale,categoria_ai",
        )
        .eq("company_id", company!)
        .gte("data_fattura", `${anno}-01-01`)
        .lte("data_fattura", `${anno}-12-31`)
        .gt("imponibile_totale", SOGLIA_COSTO_UNITARIO)
        .order("data_fattura", { ascending: false })
        .limit(200)
        .abortSignal(signal);
      if (error) throw error;
      const esclusi = new Set(giaNelRegistro);
      return (data ?? []).filter((f) => !esclusi.has(f.id));
    },
  });
}
