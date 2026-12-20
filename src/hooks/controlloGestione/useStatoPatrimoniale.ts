import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
/**
 * Hook React Query — Stato Patrimoniale Riclassificato + Rating bancario.
 * Le RPC sottostanti sono SECURITY DEFINER: passiamo solo l'anno, la company
 * è risolta lato DB tramite get_my_company_id().
 */

import { useQuery, useQueries } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { cgRpc } from "@/hooks/controlloGestione/cgRpc";

// ── Stato Patrimoniale ─────────────────────────────────────────────────────

export interface SPAttivo {
  imm_immateriali: number;
  imm_materiali: number;
  imm_finanziarie: number;
  attivo_fisso: number;
  rimanenze: number;
  /** Lavori in corso a fine anno (dalla migrazione 20290325160000), stessa regola della voce 02 del CE. */
  lavori_in_corso?: number;
  crediti_clienti: number;
  crediti_tributari: number;
  anticipi_fornitori: number;
  liquidita_differite: number;
  cassa: number;
  banche_positive: number;
  liquidita_immediate: number;
  attivo_circolante: number;
  totale: number;
}

export interface SPPassivo {
  capitale_sociale: number;
  riserve: number;
  utile_esercizio: number;
  /** Non più calcolata dal 22/10/2026 (niente voce di quadratura): resta per le stampe vecchie. */
  rettifica_patrimoniale?: number;
  mezzi_propri: number;
  fondo_tfr: number;
  fondi_rischi: number;
  mutui_mlt: number;
  pas_consolidato: number;
  banche_negative: number;
  /** Quota capitale dei mutui nei prossimi 12 mesi (dalla migrazione 20290330150000). */
  mutui_breve?: number;
  debiti_fornitori: number;
  debiti_tributari: number;
  debiti_personale: number;
  debiti_previdenziali: number;
  pas_corrente: number;
  totale: number;
}

export interface SPResult {
  meta: {
    company_id: string;
    anno: number;
    data_riferimento: string;
    generato_il: string;
  };
  attivo: SPAttivo;
  passivo: SPPassivo;
  quadratura: { differenza: number; quadrato: boolean };
}

function opzioniAnno(companyId: ReturnType<typeof useEffectiveCompanyId>, anno: number) {
  return {
    queryKey: [...queryKeys.controlloGestione.sp(anno), "reconciled-v1", companyId],
    enabled: !!companyId,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<SPResult> => {
      const { data, error } = await cgRpc<SPResult>("cg_get_sp_safe", { p_anno: anno }, signal);
      if (error) throw error;
      if (!data?.attivo || !data.passivo || !data.quadratura) throw new Error("Stato patrimoniale non disponibile.");
      if (data.meta?.company_id && data.meta.company_id !== companyId)
        throw new Error("Dati di un’altra azienda. Riprova.");
      if (data.meta?.anno != null && Number(data.meta.anno) !== anno)
        throw new Error("Esercizio non corrispondente. Riprova.");
      return data;
    },
    staleTime: 5 * 60_000,
  };
}

export function useStatoPatrimoniale(anno: number, attivo = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({ ...opzioniAnno(companyId, anno), enabled: !!companyId && attivo });
}

// ── Rating bancario ────────────────────────────────────────────────────────

export type RatingClasse = "AAA" | "AA" | "A" | "BBB" | "BB" | "B" | "CCC";
export type RatingLivello =
  | "molto_basso" | "basso" | "medio_basso" | "medio"
  | "medio_alto" | "alto" | "default";

export interface RatingIndicatore {
  codice: "liquidita" | "indipendenza" | "oneri_finanziari" | "cashflow";
  label: string;
  /** null = non calcolabile (o liquidità senza debiti a breve). */
  valore: number | null;
  /** Presente dalla migrazione 20281022104300. */
  calcolabile?: boolean;
  punteggio: number;
  soglia_top: number;
}

export interface RatingResult {
  attendibile?: boolean;
  motivi?: string[];
  anno: number;
  giorni_periodo?: number | null;
  classe: RatingClasse;
  livello: RatingLivello;
  score: number;
  indicatori: RatingIndicatore[];
}

export function useRating(anno: number, attivo = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: [...queryKeys.controlloGestione.rating(anno), "reconciled-v1", companyId],
    enabled: attivo && !!companyId,
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<RatingResult> => {
      const { data, error } = await cgRpc<RatingResult>("cg_get_rating_safe", { p_anno: anno }, signal);
      if (error) throw error;
      if (!data) throw new Error("Rating non disponibile.");
      return data;
    },
    staleTime: 5 * 60_000,
  });
}

/**
 * Confronto multi-anno SP: usato dalla vista "Confronto" del tab Stato Patrimoniale.
 */
export interface SPMultiAnnoRow {
  anno: number;
  data: SPResult | null;
}

export function useSPMultiAnno(anniDaConfrontare: number[]) {
  const companyId = useEffectiveCompanyId();
  // Stessa chiave del singolo esercizio, anche quando la lettura è ancora in corso.
  const anni = useQueries({ queries: anniDaConfrontare.map(anno => opzioniAnno(companyId, anno)) });
  return {
    isLoading: anni.some(q => q.isLoading),
    isFetching: anni.some(q => q.isFetching),
    isError: anni.length > 0 && anni.every(q => q.isError),
    refetch: () => Promise.all(anni.filter(q => q.isError).map(q => q.refetch())),
    data: anni.map((q, i): SPMultiAnnoRow => ({ anno: anniDaConfrontare[i], data: q.isError ? null : q.data ?? null })),
  };
}
