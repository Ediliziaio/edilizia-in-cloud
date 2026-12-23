/**
 * Dashboard Builder — React Query hooks
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { eDashboardStandard } from "@/lib/cruscotto/blocchi";
import {
  cloneTemplateToCo,
  deleteDashboard,
  fetchMetricCatalog,
  getDashboard,
  getMyCruscottoDashboard,
  listCompanyMembers,
  listCompanyRoleDashboards,
  listDashboardTemplates,
  listDashboards,
  resolveDashboard,
  saveDashboard,
  setCompanyRoleDashboard,
  setDashboardUserAccess,
  setDefaultDashboard,
  unsetCompanyRoleDashboard,
  unsetDashboardUserAccess,
  updateDashboardScope,
} from "./api";
import {
  minutoCorrente,
  opzioniRichiesta,
  perIlBatch,
  pianiDelLayout,
  richiesteInPiu,
  seminaDalBatch,
  STALE_DATI_DASHBOARD,
} from "./richiesteCondivise";
import type {
  Aggregation,
  AppRole,
  BreakdownDim,
  DashboardLayout,
  DashboardListItem,
  WidgetFilter,
} from "./types";

const KEYS = {
  all: ["dashboard-builder"] as const,
  catalog: ["dashboard-builder", "catalog"] as const,
  list: ["dashboard-builder", "list"] as const,
  one: (id: string) => ["dashboard-builder", "one", id] as const,
  resolve: (id: string, override?: WidgetFilter | null) =>
    ["dashboard-builder", "resolve", id, override ?? {}] as const,
} as const;

export function useMetricCatalog() {
  return useQuery({
    queryKey: KEYS.catalog,
    queryFn: fetchMetricCatalog,
    staleTime: 10 * 60 * 1000,
  });
}

/** Le disposizioni delle quattro schede del Cruscotto stanno nella stessa tabella: non sono dashboard da elencare. */
const soloCreate = (righe: DashboardListItem[]) => righe.filter((d) => !eDashboardStandard(d));

export function useDashboards(enabled = true) {
  return useQuery({
    queryKey: KEYS.list,
    queryFn: listDashboards,
    select: soloCreate,
    enabled,
    staleTime: 30 * 1000,
  });
}

export function useDashboard(dashboardId: string | null | undefined) {
  return useQuery({
    queryKey: dashboardId ? KEYS.one(dashboardId) : ["dashboard-builder", "one", "none"],
    queryFn: () => getDashboard(dashboardId as string),
    enabled: !!dashboardId,
    staleTime: 30 * 1000,
  });
}

/**
 * Il batch di una dashboard salvata: tutti i widget in una chiamata.
 *
 * Tappa 8: nella stessa chiamata viaggiano anche le letture che il valore dei widget non dà
 * (confronti, operandi delle formule, valori sul periodo bloccato). Per sapere quali sono
 * serve il layout, quindi il batch parte appena `get_dashboard` ha risposto (la stessa
 * lettura di `useDashboard`, condivisa: non è una richiesta in più). I risultati in più
 * finiscono nella cache delle richieste singole, dove `useWidgetArricchiti` li trova già.
 * Se il database non li restituisce (funzione di prima) le letture singole partono da sole.
 */
export function useResolveDashboard(
  dashboardId: string | null | undefined,
  overrideFilters?: WidgetFilter | null,
) {
  const qc = useQueryClient();
  const dash = useDashboard(dashboardId);
  const layout = dash.data?.version?.layout;
  return useQuery({
    queryKey: dashboardId
      ? KEYS.resolve(dashboardId, overrideFilters)
      : ["dashboard-builder", "resolve", "none"],
    queryFn: async () => {
      const inPiu = richiesteInPiu(pianiDelLayout(layout, overrideFilters));
      const adesso = minutoCorrente();
      const esito = await resolveDashboard({
        dashboardId: dashboardId as string,
        overrideFilters,
        richieste: perIlBatch(inPiu, adesso),
      });
      seminaDalBatch(qc, inPiu, esito.extra, adesso);
      return esito;
    },
    // Se il layout non si legge il batch parte lo stesso, senza letture in più.
    enabled: !!dashboardId && !dash.isPending,
    staleTime: STALE_DATI_DASHBOARD,
  });
}

/** Una metrica sola. Stessa chiave delle altre letture della dashboard: se è già a schermo non riparte. */
export function useMetric(args: {
  metricId: string | null;
  filters?: WidgetFilter;
  aggregation?: Aggregation | null;
  breakdown?: BreakdownDim;
  enabled?: boolean;
}) {
  const enabled = args.enabled !== false && !!args.metricId;
  return useQuery(opzioniRichiesta({
    metric: args.metricId ?? "",
    filters: args.filters ?? {},
    aggregation: args.aggregation ?? null,
    breakdown: args.breakdown ?? "none",
  }, enabled));
}

export function useSaveDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      dashboardId?: string | null;
      name: string;
      description?: string | null;
      scope: "personal" | "company" | `role:${string}`;
      icon?: string | null;
      layout: DashboardLayout;
      note?: string | null;
    }) => saveDashboard(args),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: KEYS.list });
      qc.invalidateQueries({ queryKey: KEYS.one(result.dashboard_id) });
      qc.invalidateQueries({
        queryKey: ["dashboard-builder", "resolve", result.dashboard_id],
      });
    },
  });
}

export function useDeleteDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dashboardId: string) => deleteDashboard(dashboardId),
    onSuccess: (_result, dashboardId) => {
      qc.invalidateQueries({ queryKey: KEYS.list });
      qc.removeQueries({ queryKey: KEYS.one(dashboardId) });
      qc.removeQueries({ queryKey: ["dashboard-builder", "resolve", dashboardId] });
      qc.invalidateQueries({ queryKey: ROLE_KEYS.myCruscotto });
      qc.invalidateQueries({ queryKey: ROLE_KEYS.roleMap });
    },
  });
}

/** Imposta una dashboard come default per l'utente corrente. */
export function useSetDefaultDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (dashboardId: string) => setDefaultDashboard(dashboardId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.list });
      qc.invalidateQueries({ queryKey: ROLE_KEYS.myCruscotto });
    },
  });
}

// ═══════════════════════════════════════════════════════════════
// Role-based cruscotto hooks (Sprint 5)
// ═══════════════════════════════════════════════════════════════

const ROLE_KEYS = {
  myCruscotto: ["role-cruscotto", "mine"] as const,
  roleMap: ["role-cruscotto", "map"] as const,
  templates: (role?: AppRole | null) =>
    ["role-cruscotto", "templates", role ?? "all"] as const,
} as const;

/** Ritorna il dashboard_id da mostrare all'utente corrente (basato sul suo ruolo). */
export function useMyCruscottoDashboard() {
  return useQuery({
    queryKey: ROLE_KEYS.myCruscotto,
    queryFn: getMyCruscottoDashboard,
    staleTime: 60 * 1000,
  });
}

/** Lista la mappa ruolo→dashboard per la company (solo admin). */
export function useCompanyRoleDashboards() {
  return useQuery({
    queryKey: ROLE_KEYS.roleMap,
    queryFn: listCompanyRoleDashboards,
    staleTime: 30 * 1000,
  });
}

/** Lista i template disponibili, opzionalmente filtrati per ruolo. */
export function useDashboardTemplates(role?: AppRole | null) {
  return useQuery({
    queryKey: ROLE_KEYS.templates(role),
    queryFn: () => listDashboardTemplates(role),
    staleTime: 5 * 60 * 1000,
  });
}

/** Imposta la dashboard per un ruolo (upsert). Invalida la mappa. */
export function useSetCompanyRoleDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ role, dashboardId }: { role: AppRole; dashboardId: string }) =>
      setCompanyRoleDashboard(role, dashboardId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ROLE_KEYS.roleMap });
      qc.invalidateQueries({ queryKey: ROLE_KEYS.myCruscotto });
    },
  });
}

/** Rimuove la mappatura per un ruolo. */
export function useUnsetCompanyRoleDashboard() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (role: AppRole) => unsetCompanyRoleDashboard(role),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ROLE_KEYS.roleMap });
      qc.invalidateQueries({ queryKey: ROLE_KEYS.myCruscotto });
    },
  });
}

// ═══════════════════════════════════════════════════════════════
// User access + scope hooks (Sprint 5.6)
// ═══════════════════════════════════════════════════════════════

const MEMBER_KEYS = {
  members: ["company-members"] as const,
} as const;

/** Lista i membri della company dell'utente corrente. */
export function useCompanyMembers() {
  const companyId = useEffectiveCompanyId();
  return useQuery({
    queryKey: [...MEMBER_KEYS.members, companyId],
    enabled: !!companyId,
    queryFn: () => listCompanyMembers(companyId!),
    staleTime: 5 * 60 * 1000,
  });
}

/** Cambia la visibilità (scope) di una dashboard. */
export function useUpdateDashboardScope() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ dashboardId, scope }: { dashboardId: string; scope: "personal" | "company" }) =>
      updateDashboardScope(dashboardId, scope),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.list });
    },
  });
}

/** Concede accesso individuale ad un utente su una dashboard. */
export function useSetDashboardUserAccess() {
  return useMutation({
    mutationFn: ({ dashboardId, userId }: { dashboardId: string; userId: string }) =>
      setDashboardUserAccess(dashboardId, userId),
  });
}

/** Revoca l'accesso individuale di un utente ad una dashboard. */
export function useUnsetDashboardUserAccess() {
  return useMutation({
    mutationFn: ({ dashboardId, userId }: { dashboardId: string; userId: string }) =>
      unsetDashboardUserAccess(dashboardId, userId),
  });
}

/** Clona un template nella company e ritorna il nuovo dashboard_id. */
export function useCloneTemplateToCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: {
      templateId: string;
      scope?: "personal" | "company" | `role:${string}`;
      name?: string | null;
    }) => cloneTemplateToCo(args),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: KEYS.list });
      qc.invalidateQueries({ queryKey: ROLE_KEYS.roleMap });
    },
  });
}
