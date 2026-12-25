import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
/**
 * Hook React Query per le RPC del modulo Controllo di Gestione.
 *
 * - useCEriclassificato — CE riclassificato (cascata 25 voci con codici 01..L)
 * - useBEP              — Break Even Point + giorno/data raggiunto
 * - useCEMensile        — andamento mensile cumulato (chart vendite/costi/BEP)
 *
 * Tutte le RPC sono SECURITY DEFINER e applicano internamente il filtro
 * `company_id = get_my_company_id()`. Lato client non passiamo `p_company_id`
 * (lasciamo che la RPC risolva da auth.uid()).
 */

import { useQuery, useQueries } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { cgRpc } from "@/hooks/controlloGestione/cgRpc";

// ── Types ────────────────────────────────────────────────────────────────────

export type VoceCEtipo = "voce" | "subtot" | "subtot_grasso";

export interface VoceCE {
  codice: string;
  label: string;
  tipo: VoceCEtipo;
  valore: number;
  pct_pil?: number;
}

export interface CEMeta {
  company_id: string;
  anno: number;
  mese_da: number;
  mese_a: number;
  modalita: string;
  has_cedolini: boolean;
  aliquota_imposte_pct: number;
  generato_il: string;
}

export interface CEriclassificato {
  meta: CEMeta;
  voci: VoceCE[];
}

export interface BEPResult {
  anno: number;
  ricavi_consuntivi: number;
  costi_fissi: number;
  costi_variabili: number;
  margine_contribuzione_pct: number;
  bep_fatturato_minimo: number | null;
  bep_pct_fatturato: number | null;
  bep_giorno_anno: number | null;
  bep_data: string | null;
  gia_raggiunto: boolean;
  giorni_residui: number | null;
}

export interface CEMensileRow {
  mese: number;
  ricavi: number;
  ricavi_cum: number;
  costi_var: number;
  costi_var_cum: number;
  costi_fissi: number;
  costi_fissi_cum: number;
  costi_totali_cum: number;
  bep_cum: number | null;
  raggiunto: boolean;
}

// ── Hooks ────────────────────────────────────────────────────────────────────

function opzioniAnno(companyId: ReturnType<typeof useEffectiveCompanyId>, anno: number, meseDa = 1, meseA = 12) {
  return {
    queryKey: [...queryKeys.controlloGestione.ce(anno, meseDa, meseA), "reconciled-v1", companyId],
    enabled: !!companyId,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<CEriclassificato> => {
      const { data, error } = await cgRpc<CEriclassificato>(
        "cg_get_ce_safe",
        { p_anno: anno, p_mese_da: meseDa, p_mese_a: meseA }, signal
      );
      if (error) throw error;
      if (!Array.isArray(data?.voci)) throw new Error("Conto economico non disponibile.");
      if (data.meta?.company_id && data.meta.company_id !== companyId)
        throw new Error("Dati di un’altra azienda. Riprova.");
      if (data.meta?.anno != null && Number(data.meta.anno) !== anno)
        throw new Error("Esercizio non corrispondente. Riprova.");
      return data;
    },
    staleTime: 5 * 60_000,
  };
}

export function useCEriclassificato(anno: number, meseDa = 1, meseA = 12, attivo = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({ ...opzioniAnno(companyId, anno, meseDa, meseA), enabled: !!companyId && attivo });
}

/**
 * Da dove vengono i ricavi del periodo.
 *
 * I ricavi del Controllo di Gestione sono le fatture emesse, e solo quelle.
 * Un'azienda che non fattura dentro EiC ha quindi un conto economico senza
 * ricavi: senza una riga che lo dica, sembra un guasto. Questa RPC dice quante
 * fatture ci sono nel periodo e, se sono zero, quanto vale il portafoglio
 * commesse inserito nello stesso periodo — che è un'altra cosa e va chiamata
 * col suo nome.
 */
export interface RicaviProvenienza {
  anno: number;
  mese_da: number;
  mese_a: number;
  fatture_righe: number;
  fatture_imponibile: number;
  commesse_righe: number;
  commesse_valore: number;
  /** Fatture ricevute del periodo non ancora registrate come costo (dal 15/11/2026). */
  costi_da_registrare_righe?: number;
  costi_da_registrare_imponibile?: number;
  /** Fatture emesse col solo totale (imponibile e IVA vuoti): il ricavo è IVA compresa. */
  fatture_senza_imponibile_righe?: number;
  fatture_senza_imponibile_totale?: number;
}

export function useRicaviProvenienza(anno: number, meseDa = 1, meseA = 12, attivo = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["cg", "ricavi-provenienza", anno, meseDa, meseA, companyId],
    enabled: !!companyId && attivo,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<RicaviProvenienza | null> => {
      const { data, error } = await cgRpc<RicaviProvenienza>("cg_ricavi_provenienza", {
        p_anno: anno, p_mese_da: meseDa, p_mese_a: meseA,
      }, signal);
      // Non è un dato che vale un errore in pagina: è una nota a margine.
      if (error) return null;
      return data ?? null;
    },
    staleTime: 5 * 60_000,
  });
}

export function useBEP(anno: number, attivo = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: [...queryKeys.controlloGestione.bep(anno), "reconciled-v1", companyId],
    enabled: !!companyId && attivo,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<BEPResult> => {
      const { data, error } = await cgRpc<BEPResult>("cg_get_bep_safe", { p_anno: anno }, signal);
      if (error) throw error;
      if (!data || Number(data.anno) !== anno) throw new Error("Pareggio non disponibile.");
      return data;
    },
    staleTime: 5 * 60_000,
  });
}

/** `attivo: false` per non leggere niente dove il grafico non si mostra (telefono). */
export function useCEMensile(anno: number, attivo = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: [...queryKeys.controlloGestione.mens(anno), "reconciled-v1", companyId],
    enabled: !!companyId && attivo,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<CEMensileRow[]> => {
      const { data, error } = await cgRpc<CEMensileRow[]>("cg_get_ce_mensile", { p_anno: anno }, signal);
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Vista CE Riclassificato mese per mese: 12 cascate complete (Gen..Dic).
 * Usata per la vista "Mensile" del tab CE.
 */
export interface CEMeseDettaglio {
  mese: number;
  voci: VoceCE[];
}
export interface CEMensileDettaglioResult {
  meta: { company_id: string; anno: number; generato_il: string };
  mesi: CEMeseDettaglio[];
}

export function useCEMensileDettaglio(anno: number, attivo = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["cg", "ce-mensile-dettaglio", anno, "reconciled-v1", companyId],
    enabled: !!companyId && attivo,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<CEMensileDettaglioResult> => {
      const { data, error } = await cgRpc<CEMensileDettaglioResult>(
        "cg_get_ce_mensile_dettaglio",
        { p_anno: anno }, signal
      );
      if (error) throw error;
      return data as CEMensileDettaglioResult;
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Confronto multi-anno: ritorna le voci del CE per N anni consecutivi.
 * Usata per la vista "Confronto" del tab CE/SP.
 */
type CEMultiAnnoRow =
  | { anno: number; stato: "letto"; voci: VoceCE[] }
  | { anno: number; stato: "errore" };

export function useCEMultiAnno(anniDaConfrontare: number[]) {
  const companyId = useEffectiveCompanyId();
  // Stessa chiave del singolo esercizio, anche quando la lettura è ancora in corso.
  const anni = useQueries({ queries: anniDaConfrontare.map(anno => opzioniAnno(companyId, anno)) });
  return {
    isLoading: anni.some(q => q.isLoading),
    isFetching: anni.some(q => q.isFetching),
    isError: anni.length > 0 && anni.every(q => q.isError),
    refetch: () => Promise.all(anni.filter(q => q.isError).map(q => q.refetch())),
    data: anni.map((q, i): CEMultiAnnoRow => q.data && !q.isError
      ? { anno: anniDaConfrontare[i], stato: "letto", voci: q.data.voci }
      : { anno: anniDaConfrontare[i], stato: "errore" }),
  };
}
