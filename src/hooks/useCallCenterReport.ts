import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePeriodoDate, type PeriodoVendor } from "@/hooks/useVendorReport";
import { giornoLocale } from "@/lib/kpi/definizioniComuni";
import { conChiamateAlGiorno } from "@/lib/reporting/callCenterNumeri";

/**
 * Il giorno di calendario locale, non quello UTC: `toISOString()` portava il primo
 * del mese (mezzanotte italiana) all'ultimo giorno del mese prima, e il periodo
 * del report cominciava un giorno indietro.
 */
function fmtDate(d: Date) {
  return giornoLocale(d);
}

/**
 * Una riga per operatore. I tassi e i tempi arrivano `null` dal database quando
 * il divisore è zero (nessun lead lavorato, nessun appuntamento fissato…): vuol
 * dire «nessun dato», e a schermo è «—», non 0.
 */
export interface CallCenterKPI {
  operatore_id: string;
  nome_operatore: string;
  email_operatore: string;
  lead_assegnati: number;
  lead_lavorati: number;
  /** Lavorati ogni 100 lead assegnati. */
  pct_lead_lavorati: number | null;
  lead_contattati: number;
  /** Contattati ogni 100 lead LAVORATI (non sui lead assegnati). */
  tasso_contatto: number | null;
  tentativi_totali: number;
  tentativi_per_contatto: number | null;
  avg_speed_to_lead_min: number | null;
  median_speed_to_lead_min: number | null;
  pct_entro_5min: number | null;
  pct_entro_1ora: number | null;
  pct_oltre_24ore: number | null;
  appuntamenti_fissati: number;
  tasso_app_su_contattati: number | null;
  /** Appuntamenti fissati ogni 100 lead assegnati: il tasso di fissaggio comune. */
  tasso_app_su_assegnati: number | null;
  show_up_count: number;
  /** Presentati ogni 100 appuntamenti fissati. */
  tasso_show_up: number | null;
  durata_media_min: number | null;
  chiamate_per_giorno: number;
  giorni_lavorati: number;
}

export interface SpeedBucket {
  bucket: string;
  bucket_ordine: number;
  nr_lead: number;
  pct: number;
}

export interface TrendGiornaliero {
  giorno: string;
  giorno_label: string;
  giorno_settimana: string;
  nr_chiamate: number;
  nr_contatti: number;
  nr_appuntamenti: number;
  /** Chiamate con risposta ogni 100 chiamate del giorno (sulle chiamate, non sui lead). */
  tasso_contatto: number | null;
  /** Appuntamenti creati nel giorno ogni 100 chiamate con risposta. */
  tasso_appuntamento: number | null;
}

export interface FonteLeadPerf {
  fonte: string;
  lead_totali: number;
  lead_contattati: number;
  appuntamenti: number;
  tasso_contatto: number;
  tasso_appuntamento: number;
  avg_speed_to_lead_min: number;
  qualita_fonte: "ottima" | "buona" | "scarsa";
}

export function useCallCenterKPI(periodo: PeriodoVendor, operatoreId?: string) {
  const companyId = useEffectiveCompanyId();
  const { inizio, fine } = usePeriodoDate(periodo);
  return useQuery({
    queryKey: ["callcenter-kpi", companyId, periodo, fmtDate(inizio), fmtDate(fine), operatoreId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_callcenter_kpi_per_operatore" as any, {
        p_company_id: companyId,
        p_data_inizio: fmtDate(inizio),
        p_data_fine: fmtDate(fine),
        p_operatore_id: operatoreId ?? null,
      });
      if (error) throw error;
      return conChiamateAlGiorno((data ?? []) as CallCenterKPI[], fmtDate(inizio), fmtDate(fine), giornoLocale());
    },
    enabled: !!companyId,
    staleTime: 3 * 60_000,
  });
}

/** Gli stessi KPI su date libere: serve per il periodo di confronto. */
export function useCallCenterKPIRange(inizio: Date, fine: Date, enabled = true) {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: ["callcenter-kpi-range", companyId, fmtDate(inizio), fmtDate(fine)],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_callcenter_kpi_per_operatore" as any, {
        p_company_id: companyId,
        p_data_inizio: fmtDate(inizio),
        p_data_fine: fmtDate(fine),
        p_operatore_id: null,
      });
      if (error) throw error;
      return conChiamateAlGiorno((data ?? []) as CallCenterKPI[], fmtDate(inizio), fmtDate(fine), giornoLocale());
    },
    enabled: !!companyId && enabled,
    staleTime: 3 * 60_000,
  });
}

export function useSpeedToLeadDistribuzione(periodo: PeriodoVendor, operatoreId?: string, enabled = true) {
  const companyId = useEffectiveCompanyId();
  const { inizio, fine } = usePeriodoDate(periodo);
  return useQuery({
    queryKey: ["speed-distribuzione", companyId, periodo, fmtDate(inizio), fmtDate(fine), operatoreId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_callcenter_speed_to_lead_distribuzione" as any, {
        p_company_id: companyId,
        p_data_inizio: fmtDate(inizio),
        p_data_fine: fmtDate(fine),
        p_operatore_id: operatoreId ?? null,
      });
      if (error) throw error;
      return (data ?? []) as SpeedBucket[];
    },
    enabled: !!companyId && enabled,
    staleTime: 5 * 60_000,
  });
}

export function useTrendGiornaliero(periodo: PeriodoVendor, operatoreId?: string, enabled = true) {
  const companyId = useEffectiveCompanyId();
  const { inizio, fine } = usePeriodoDate(periodo);
  return useQuery({
    queryKey: ["callcenter-trend-giornaliero", companyId, periodo, fmtDate(inizio), fmtDate(fine), operatoreId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_callcenter_trend_giornaliero" as any, {
        p_company_id: companyId,
        p_data_inizio: fmtDate(inizio),
        p_data_fine: fmtDate(fine),
        p_operatore_id: operatoreId ?? null,
      });
      if (error) throw error;
      return (data ?? []) as TrendGiornaliero[];
    },
    enabled: !!companyId && enabled,
    staleTime: 3 * 60_000,
  });
}

export function useFonteLeadPerformance(periodo: PeriodoVendor, enabled = true) {
  const companyId = useEffectiveCompanyId();
  const { inizio, fine } = usePeriodoDate(periodo);
  return useQuery({
    queryKey: ["fonte-lead-perf", companyId, periodo, fmtDate(inizio), fmtDate(fine)],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_callcenter_fonte_lead_performance" as any, {
        p_company_id: companyId,
        p_data_inizio: fmtDate(inizio),
        p_data_fine: fmtDate(fine),
      });
      if (error) throw error;
      return (data ?? []) as FonteLeadPerf[];
    },
    enabled: !!companyId && enabled,
    staleTime: 5 * 60_000,
  });
}

export interface LeadHandling {
  chiamate_totali: number;
  chiamate_nuovi: number;
  chiamate_vecchi: number;
  risposte_totali: number;
  tasso_risposta_totale: number | null;
  tasso_risposta_nuovi: number | null;
  tasso_risposta_vecchi: number | null;
  lead_nuovi_chiamati: number;
  lead_vecchi_chiamati: number;
  tempo_medio_primo_contatto_ore: number | null;
  chiamate_eta_0_7: number;
  chiamate_eta_8_30: number;
  chiamate_eta_31_60: number;
  chiamate_eta_oltre_60: number;
}

/** "Lavorazione lead": chiamate del periodo divise per età del lead (nuovi vs
 *  riattivazione), tassi di risposta, tempo al 1° contatto sui lead nuovi, aging. */
export function useCallCenterLeadHandling(periodo: PeriodoVendor, operatoreId?: string, enabled = true) {
  const companyId = useEffectiveCompanyId();
  const { inizio, fine } = usePeriodoDate(periodo);
  return useQuery({
    queryKey: ["callcenter-lead-handling", companyId, periodo, fmtDate(inizio), fmtDate(fine), operatoreId],
    queryFn: async (): Promise<LeadHandling | null> => {
      const { data, error } = await supabase.rpc("get_callcenter_lead_handling" as any, {
        p_company_id: companyId,
        p_data_inizio: fmtDate(inizio),
        p_data_fine: fmtDate(fine),
        p_operatore_id: operatoreId ?? null,
      });
      if (error) throw error;
      return (((data ?? []) as LeadHandling[])[0]) ?? null;
    },
    enabled: !!companyId && enabled,
    staleTime: 3 * 60_000,
  });
}
