import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useState, useMemo, useCallback } from "react";
import { usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import { withClientTimeout, retryListQuery } from "@/lib/query-timeout";

const MARKETING_DASHBOARD_TIMEOUT_MS = 12_000;

export type DatePreset = "today" | "yesterday" | "last7" | "last30" | "month" | "custom";

export interface DashboardFiltersState {
  datePreset: DatePreset;
  dateFrom: Date;
  dateTo: Date;
  assignedUserIds: string[];
  sources: string[];
  pipelineId: string | null;
}

export interface KpiData {
  leads_total: number;
  leads_new: number;
  contacts_worked: number;
  appointments_set: number;
  appointments_done: number;
  /** appuntamenti del periodo confermati con la data passata: senza esito */
  appointments_pending?: number | null;
  appointments_no_show?: number | null;
  show_rate: number;
  /** vendite = preventivi firmati + opportunità vinte senza preventivo */
  contracts_won: number;
  quotes_signed?: number | null;
  revenue_quotes?: number | null;
  /** opportunità vinte: la base del tasso di chiusura */
  opps_won?: number | null;
  contracts_lost: number;
  revenue: number;
  revenue_lost: number;
  avg_ticket: number;
  close_rate: number;
  total_spend: number;
  cpl: number;
  cpa: number;
  calls_total: number;
  calls_answered: number;
  contact_rate: number;
  // Enterprise fields
  pipeline_active_value: number;
  open_opps_count?: number | null;
  avg_time_to_first_contact: number;
  avg_time_to_close: number;
  avg_lead_to_won_days: number;
  median_lead_to_won_days: number;
  sales_velocity: number;
  rpl: number;
  weighted_pipeline: number;
  lead_to_appointment_rate: number;
  appointment_to_contract_rate: number;
  lead_to_contract_rate: number;
  forecast_30d: number;
  forecast_min: number;
  forecast_max: number;
}

export interface FunnelStage {
  stage_id: string;
  name: string;
  position: number;
  count: number;
  total_value: number;
  avg_days_in_stage: number;
}

export interface SalesPerformance {
  /** null = la riga «Non assegnati o utenti rimossi» */
  user_id: string | null;
  name: string;
  appointments_set: number;
  appointments_done: number;
  contracts_won: number;
  contracts_lost?: number;
  revenue: number;
  show_rate: number;
  /** vinte ÷ (vinte + perse), calcolato nel database come il KPI */
  close_rate?: number;
}

export interface SourceAnalysis {
  source: string;
  leads: number;
  contracts_won: number;
  revenue: number;
  spend: number;
  roi_pct: number | null;
}

export interface CallCenterRow {
  user_id: string;
  name: string;
  calls_total: number;
  calls_answered: number;
  avg_duration_sec: number;
  appointments_set: number;
}

export interface AlertsData {
  stale_leads: number;
  stale_leads_2h: number;
  stale_opportunities: number;
  pending_appointments: number;
  show_rate_below_threshold: boolean;
  pipeline_declining: boolean;
}

export interface TrendPoint {
  day: string;
  leads: number;
  appointments: number;
  won: number;
}

/** Del periodo precedente: i campi senza un valore storico (pipeline pesata,
 * forecast, mediana…) arrivano null, e la pagina non mostra il confronto. */
export type KpiPrevData = { [K in keyof KpiData]: KpiData[K] | null };

export interface DashboardStats {
  kpi: KpiData;
  kpi_prev: KpiPrevData;
  funnel: FunnelStage[];
  sales_performance: SalesPerformance[];
  sources: SourceAnalysis[];
  call_center: CallCenterRow[];
  alerts: AlertsData;
  trend: TrendPoint[];
}

/** Quello che si sceglie nella pagina: il periodo è quello comune delle dashboard. */
export type ScelteMarketing = Pick<DashboardFiltersState, "assignedUserIds" | "sources" | "pipelineId">;

/** I contatti senza fonte arrivano sotto questo nome, che nel database non esiste: non si può filtrare. */
const FONTE_ASSENTE = "Non specificata";

/**
 * Chi non è amministratore, in un'azienda che ha dato i permessi commerciali risorsa per risorsa,
 * non può leggere i totali: il database risponde 42501. Non è un guasto e riprovare non serve.
 */
export const accessoNegato = (errore: unknown): boolean => (errore as { code?: string } | null)?.code === "42501";

export function useMarketingDashboard() {
  const { effectiveCompany, user, role, isImpersonating, viewAsRole, viewAsUserId } = useAuth();
  const permissions = usePermissions();
  const companyId = effectiveCompany?.id;
  const { da, a } = usePeriodoCruscotti();
  const [scelte, setScelte] = useState<ScelteMarketing>({ assignedUserIds: [], sources: [], pipelineId: null });
  const filters = useMemo<DashboardFiltersState>(() => ({ datePreset: "custom", dateFrom: da, dateTo: a, ...scelte }), [da, a, scelte]);

  // «Vista come»: i permessi sono quelli della persona simulata, quindi anche
  // «solo i propri» va ristretto a lei e non al super admin che guarda (prima
  // la dashboard filtrava sull'id del super admin e restava vuota).
  const viewAsActive = role === "super_admin" && isImpersonating && !!viewAsRole;
  const proprioId = viewAsActive && viewAsUserId ? viewAsUserId : user?.id;

  const effectiveAssignedIds = useMemo(() => {
    if (permissions.onlyAssigned && proprioId) {
      return [proprioId];
    }
    return filters.assignedUserIds.length > 0 ? filters.assignedUserIds : null;
  }, [permissions.onlyAssigned, proprioId, filters.assignedUserIds]);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: queryKeys.marketing.dashboard(companyId, da.toISOString().slice(0, 10), a.toISOString().slice(0, 10), effectiveAssignedIds, filters.sources, filters.pipelineId),
    queryFn: async () => {
      const { data, error } = await withClientTimeout(
        supabase.rpc("get_marketing_dashboard_stats", {
          p_company_id: companyId!,
          p_date_from: da.toISOString(),
          p_date_to: a.toISOString(),
          p_assigned_user_ids: effectiveAssignedIds,
          p_sources: filters.sources.length > 0 ? filters.sources : null,
          p_pipeline_id: filters.pipelineId,
        }),
        "Caricamento KPI commerciali",
        MARKETING_DASHBOARD_TIMEOUT_MS,
      );
      if (error) throw error;
      return data as unknown as DashboardStats;
    },
    enabled: !!companyId,
    staleTime: 3 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    // Era retry:false — la RPC è pesante e al primo load freddo un timeout
    // transitorio lasciava la dashboard in errore; un retry la salva quasi
    // sempre (il secondo colpo trova DB/plan caldi).
    retry: (volte, errore) => !accessoNegato(errore) && retryListQuery(volte, errore),
  });

  const updateFilters = useCallback((parziale: Partial<ScelteMarketing>) => setScelte((prima) => ({ ...prima, ...parziale })), []);

  // Le fonti da proporre sono quelle dell'ultima lettura senza quel filtro: a parte servirebbero tutti
  // i contatti dell'azienda, e il database ne dà mille per volta (l'elenco restava a metà).
  const intere = scelte.sources.length === 0 ? data?.sources : undefined;
  const [ultime, setUltime] = useState(intere);
  if (intere && intere !== ultime) setUltime(intere);
  const fonti = useMemo(
    () => [...new Set([...(intere ?? ultime ?? []).map((f) => f.source), ...scelte.sources])].filter((f) => f && f !== FONTE_ASSENTE).sort((x, y) => x.localeCompare(y)),
    [intere, ultime, scelte.sources],
  );

  return { data, isLoading, error, refetch, filters, updateFilters, fonti, permissions, effectiveAssignedIds };
}
