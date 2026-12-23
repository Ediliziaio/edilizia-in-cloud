import { useAdminClientOwners } from "@/hooks/useAdminClientOwners";
import { ClientListViews, type ConteggiViste } from "@/components/admin/company/ClientListViews";
import { MenuColonne } from "@/components/admin/MenuColonne";
import { VisteSalvate } from "@/components/admin/company/VisteSalvate";
import { useAndamentoCanoni } from "@/hooks/superadmin/useAndamentoCanoni";
import { changeClientView, clientDetailHref, clientView } from "@/lib/admin/clientNavigation";
import { decodeCompanyOrders, decodeCompanyAccess, loadCompanyUserCounts } from "@/lib/admin/companySecondaryReads";
import { CompanyDeleteDialog } from "@/components/admin/company/CompanyDeleteDialog";
import { requestCompanyDeletion, refreshAfterCompanyDeletion } from "@/lib/admin/companyDeletion";
import { CompanyReadNotice } from "@/components/admin/company/CompanyReadNotice";
import { AdminReadPanel } from "@/components/admin/AdminReadPanel";
import { retryAuthorizedRead } from "@/lib/retryAuthorizedRead";
import { readCompanySegments, withCompanySegments, readSavedCompanyViews, indirizzoVista, type SavedCompanyView as SavedView } from "@/lib/admin/savedCompanyViews";
import { AssignCompanyGroup } from "@/components/admin/company/AssignCompanyGroup";
import { useCompanyGroups } from "@/hooks/superadmin/useCompanyGroups";
import React, { useState, useMemo, useCallback } from "react";
import { getSubdomainUrl } from "@/utils/subdomainNav";
import { safeRedirect } from "@/utils/safeRedirect";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowUpDown, Building2, Plus, Search, LogIn, Download, ChevronDown, RefreshCw, AlertCircle, LayoutList, Kanban, ChevronLeft, ChevronRight, Filter } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger, SheetFooter, SheetClose } from "@/components/ui/sheet";
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { escapeCsvCell } from "@/lib/csvExport";
import { useHealthScores } from "@/hooks/useHealthScores";
import { buildCompanyHealthMap } from "@/lib/companyHealthConsistency";
import { useIsMobile } from "@/hooks/use-mobile";
import { DropdownMenu, DropdownMenuContent, DropdownMenuCheckboxItem, DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { logger } from "@/utils/logger";
import { formatCurrency } from "@/lib/formatters";
import { useAuth, getCachedTokens } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { DIVIDI_PER, leggiDividiPer } from "@/components/admin/company/pipelineGroups";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { format, differenceInDays, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { sectorLabels, sectors } from "@/lib/companyUtils";
import type { CompanyStatus } from "@/types/auth";
import type { CompanyHealthData } from "@/types/adminRpc";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { useDebounce } from "@/hooks/useDebounce";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { CompanyPipelineView } from "@/components/admin/company/CompanyPipelineView";
import { COLONNE_CLIENTI, minimaTabella, useColonneClienti, type ColKey } from "@/components/admin/company/clientColumns";
import { CanoneCliente, DataCliente, LogoCliente, PianoCliente, SaluteCliente, StatoCliente, TitoloColonna } from "@/components/admin/company/ClientCells";
import { CompanyTagsCell } from "@/components/admin/company/CompanyTagsCell";
import { CompanyQuickActions } from "@/components/admin/company/CompanyQuickActions";
import { CompanyExpandedRow } from "@/components/admin/company/CompanyExpandedRow";
import { BulkActionsBar } from "@/components/admin/company/BulkActionsBar";
import { CompanyActiveFilters } from "@/components/admin/company/CompanyActiveFilters";
import { CompanySegmentFilters } from "@/components/admin/company/CompanySegmentFilters";
import { EMPTY_FILTERS, applyFiltersToQuery, countActiveFilters, type CompanyFilters } from "@/hooks/superadmin/useCompanyFilters";
import { getCompanyMonthlyRevenue, isRevenueEligibleCompany, getAdminRevenueState, applyPlanPriceOverride, ADMIN_REVENUE_COMPANY_SELECT, type AdminRevenueCompanyLike } from "@/lib/adminRevenue";
import { AdminHeroHeader } from "@/components/admin/AdminHeroHeader";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";

const LastAccessBadge = ({ lastAccess }: { lastAccess: string | null }) => {
  if (!lastAccess) return <span className="text-xs text-muted-foreground">Mai</span>;
  if (!isValid(new Date(lastAccess))) return <span className="text-xs text-muted-foreground">Data non disponibile</span>;
  const days = differenceInDays(new Date(), new Date(lastAccess));
  const color = days <= 7 ? "text-green-700 dark:text-green-400" : days <= 30 ? "text-yellow-700 dark:text-yellow-400" : "text-red-700 dark:text-red-400";
  const dotColor = days <= 7 ? "bg-green-500" : days <= 30 ? "bg-yellow-500" : "bg-red-500";
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap" title={format(new Date(lastAccess), "d MMMM yyyy, HH:mm", { locale: it })}>
      <span className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`} />
      <span className={`text-xs font-medium ${color}`}>
        {days <= 0 ? "Oggi" : `${days}gg fa`}
      </span>
    </div>
  );
};

type SortKey = "name" | "sector" | "plan" | "mrr" | "status" | "orders" | "trial" | "users" | "customers" | "lastAccess";
type SortDir = "asc" | "desc";

// "attenzione" = at_risk + critical insieme: è il filtro applicato dal preset
// e dal KPI "A rischio", che contano entrambe le fasce.
type HealthFilter = "all" | "healthy" | "at_risk" | "critical" | "attenzione";
/**
 * Filtro "Tipo Cliente" — segmenta le aziende per stato di revenue:
 * - all: tutte
 * - paying: pagano davvero (genera MRR)
 * - complimentary: regalate (piano a pagamento ma payment_method=comped)
 * - free_plan: piano gratuito (price_monthly=0)
 * - stripe_issue: payment_method=stripe ma sub non attiva (problema billing)
 * - nopay: complimentary + free_plan (alias retrocompat con vecchio noPayment=1)
 */
type RevenueFilter = "all" | "paying" | "complimentary" | "free_plan" | "stripe_issue" | "nopay";
const REVENUE_LABELS_MAP: Record<RevenueFilter, string> = {
  all: "Tutte",
  paying: "Paganti",
  complimentary: "Regalate",
  free_plan: "Gratuite",
  stripe_issue: "Stripe non attivo",
  nopay: "Non paganti",
};
type CompanyHealthMap = ReturnType<typeof buildCompanyHealthMap>;

// Valori che indicano "azienda attiva/trial SENZA metodo di pagamento reale"
// (segnale di billing da rivedere). NB: i metodi "regalo" (comped + sinonimi
// legacy, vedi GIFTED_EXEMPT_METHODS in src/lib/paymentStatus.ts) NON sono qui:
// sono gratuiti per policy, non un problema di incasso — quindi non vanno segnalati.
const NO_PAYMENT_METHODS = new Set(["", "none", "free", "trial"]);
const STATUS_LABELS_MAP: Record<string, string> = {
  trial: "In prova",
  active: "Attivo",
  suspended: "Sospeso",
  expired: "Scaduto",
};
const HEALTH_LABELS_MAP: Record<string, string> = {
  healthy: "In salute",
  at_risk: "A rischio",
  critical: "Critico",
  attenzione: "A rischio + critico",
};

function isNoPaymentAccessCompany(company: {
  status?: string | null;
  payment_method?: string | null;
  stripe_subscription_status?: string | null;
}) {
  if (company.status !== "active" && company.status !== "trial") return false;
  const method = String(company.payment_method ?? "").trim().toLowerCase();
  const stripeStatus = String(company.stripe_subscription_status ?? "").trim().toLowerCase();
  return NO_PAYMENT_METHODS.has(method) || (method === "stripe" && stripeStatus !== "active");
}

function sanitizeOrSearchTerm(value: string): string {
  return value.trim().replace(/[,%]/g, " ").replace(/\s+/g, " ");
}

// Override prezzo piano: `applyPlanPriceOverride` sta in @/lib/adminRevenue,
// condivisa con l'hub Fatturato perché i due MRR coincidano sempre.

function csvCell(value: unknown): string {
  return escapeCsvCell(value as string | number | null | undefined, ",");
}

const largo = (key: ColKey) => COLONNE_CLIENTI.find((c) => c.key === key)?.larghezza;

/** Ordini della vista a colonne, dove non ci sono titoli da cliccare. */
const ORDINI_COLONNE: { label: string; sort: SortKey | null; dir: SortDir }[] = [
  { label: "Clienti da più tempo", sort: null, dir: "asc" },
  { label: "Clienti più recenti", sort: null, dir: "desc" },
  { label: "Nome, dalla A alla Z", sort: "name", dir: "asc" },
  { label: "Canone più alto", sort: "mrr", dir: "desc" },
  { label: "Non entrano da più tempo", sort: "lastAccess", dir: "asc" },
  { label: "Prova che finisce prima", sort: "trial", dir: "asc" },
  { label: "Più commesse", sort: "orders", dir: "desc" },
];

export default function CompaniesList() {
  const { permissions } = useSuperAdminPermissions();
  const [searchParams, setSearchParams] = useSearchParams();
  const indirizzoLista = useLocation().search.slice(1);
  const { impersonateCompany, profile, role, company, user } = useAuth();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const confirm = useConfirm();
  const scopeIds = permissions.allowed_company_ids ?? null;
  const readEnabled = !!user?.id && permissions.can_manage_companies && scopeIds?.length !== 0;

  const { data: groups = [], isLoading: groupsLoading, error: groupsError, isFetching: groupsFetching, refetch: retryGroups } = useCompanyGroups();
  // URL-derived filter state
  const groupFilter = searchParams.get("group") || "all";
  const groupIds = groupFilter === "all" ? null : (groups.find(g => g.name === groupFilter)?.companyIds ?? []);
  const groupIdsKey = groupIds?.join(",") ?? "";
  const statusFilter = searchParams.get("status") || "all";
  const sectorFilter = searchParams.get("sector") || "all";
  const planFilter = searchParams.get("plan") || "all";
  const tipoFilter = searchParams.get("tipo") || "all"; // all | diretta | rivenditore
  const healthFilter = (searchParams.get("health") || "all") as HealthFilter;
  const sortKey = (searchParams.get("sort") || null) as SortKey | null;
  const sortDir = (searchParams.get("dir") || "asc") as SortDir;
  const noPaymentFilter = searchParams.get("noPayment") === "1";
  const revenueFilter = (searchParams.get("revenue") || "all") as RevenueFilter;
  const dividiPer = leggiDividiPer(searchParams.get("per"));
  const viewMode = (searchParams.get("view") || "list") as "list" | "pipeline";

  // URL is the single source of truth. Only the read is debounced: a timer
  // must never rewrite a history entry restored by Back/Forward.
  const inputSearch = searchParams.get("q") || "";
  const setInputSearch = useCallback((value: string) => {
    setSearchParams(previous => {
      const next = new URLSearchParams(previous);
      if (value) next.set("q", value); else next.delete("q");
      return next;
    }, { replace: true });
  }, [setSearchParams]);
  const debouncedSearch = useDebounce(inputSearch, 300);
  const searchPending = inputSearch !== debouncedSearch;

  // Segmentazione avanzata (Feature 6)
  const serializedSegments = searchParams.get("segments");
  const segmentFilters = useMemo(() => readCompanySegments(serializedSegments) ?? EMPTY_FILTERS, [serializedSegments]);
  const setSegmentFilters = useCallback((filters: CompanyFilters) => {
    setSearchParams(previous => withCompanySegments(previous, filters), { replace: true });
  }, [setSearchParams]);
  const segmentActiveCount = countActiveFilters(segmentFilters);

  // Local UI state
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deletionTarget, setDeletionTarget] = useState<{ id: string; name: string } | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [currentPage, setCurrentPage] = useState(1);

  const colonne = useColonneClienti();
  // Il responsabile lo vede solo il super admin completo.
  const visibleCols = colonne.visibili.filter((key) => key !== "owner" || permissions.super_admin);
  const col = (key: ColKey) => visibleCols.includes(key);

  // Saved views (localStorage)
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => {
    try { return readSavedCompanyViews(localStorage.getItem("companies_saved_views")); } catch { return []; }
  });

  const saveCurrentView = useCallback((name: string) => {
    const view: SavedView = { name, params: searchParams.toString(), segments: segmentFilters };
    setSavedViews((prev) => {
      const next = [...prev.filter((v) => v.name !== name), view];
      try { localStorage.setItem("companies_saved_views", JSON.stringify(next)); } catch { /* Safari Private Browsing */ }
      return next;
    });
  }, [searchParams, segmentFilters]);

  const loadView = useCallback((view: SavedView) => {
    setSearchParams(indirizzoVista(view), { replace: true });
    setCurrentPage(1);
  }, [setSearchParams, setCurrentPage]);

  const deleteView = useCallback((name: string) => {
    setSavedViews((prev) => {
      const next = prev.filter((v) => v.name !== name);
      try { localStorage.setItem("companies_saved_views", JSON.stringify(next)); } catch { /* Safari Private Browsing */ }
      return next;
    });
  }, []);

  // Update URL params helper
  const setFilter = useCallback((updates: Record<string, string | null>) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      Object.entries(updates).forEach(([k, v]) => {
        if (!v || v === "all") next.delete(k); else next.set(k, v);
      });
      return next;
    }, { replace: true });
  }, [setSearchParams]);

  const toggleSort = useCallback((key: SortKey) => {
    setFilter(sortKey === key
      ? { dir: sortDir === "asc" ? "desc" : "asc" }
      : { sort: key, dir: "asc" }
    );
  }, [sortKey, sortDir, setFilter]);

  const ordina = (campo: SortKey) => ({ campo, attivo: sortKey, verso: sortDir, onOrdina: toggleSort });

  // A colonne si vedono tutte insieme (fino al limite di una risposta): a pagine da
  // 50 ogni colonna mostrava solo un pezzo, e i totali valevano per quel pezzo.
  const SERVER_PAGE_SIZE = viewMode === "pipeline" ? 1000 : 50;

  // Derive server-side sort column and direction
  const serverSortColumn = useMemo((): string => {
    switch (sortKey) {
      case "name": return "name";
      case "sector": return "sector";
      case "status": return "status";
      case "trial": return "trial_ends_at";
      default: return "created_at";
    }
  }, [sortKey]);
  // Colonne ordinabili solo client-side (derivano da RPC aggregate): con una
  // di queste attive la query scarica TUTTO il set filtrato e la paginazione
  // avviene client-side, così l'ordinamento è sull'intero dataset.
  const isClientSort = !!sortKey && ["plan", "mrr", "orders", "users", "customers", "lastAccess"].includes(sortKey);

  // ⚠️ Lightweight all-companies summary loaded EARLY (used by KPI strip,
  // preset counts e revenue state filter). Spostato sopra alla main query così
  // possiamo precomputare `revenueFilterIds` prima del paged query.
  const { data: allCompaniesSummary = [], isLoading: summaryLoading, error: summaryError, isFetching: summaryFetching, refetch: retrySummary } = useQuery({
    queryKey: ["admin-companies-summary", scopeIds, user?.id],
    enabled: readEnabled, retry: retryAuthorizedRead,
    queryFn: async ({ signal }) => {
      let q = supabase
        .from("companies")
        .select(ADMIN_REVENUE_COMPANY_SELECT)
        .eq("is_platform_admin_company", false)
        // Le aziende cancellate restano nel database per 30 giorni ma non
        // devono comparire nell'operatività né nei conteggi.
        .is("deleted_at", null);
      if (permissions.allowed_company_ids?.length) {
        q = q.in("id", permissions.allowed_company_ids);
      }
      const { data, error } = await q.abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Riepilogo aziende non disponibile");
      // Prezzo custom al posto del listino dove c'è un override attivo.
      return applyPlanPriceOverride(data ?? []);
    },
    staleTime: 5 * 60 * 1000,
  });

  // La classifica del database conta come canone solo chi paga con Stripe, e non
  // conosce settore, tipo e segmenti. Finché le aziende entrano in una risposta
  // sola (1.000 righe) si ordina qui, sugli stessi valori che la tabella mostra.
  const ordineNelBrowser = isClientSort && allCompaniesSummary.length > 0 && allCompaniesSummary.length < 1000;

  /**
   * Calcolo degli ID che matchano il filtro revenue corrente, partendo dal
   * summary already-loaded. Restituisce:
   *   - null se filtro=all (skip — evita .in() inutile)
   *   - [] se nessuna company matcha (la query principale ritornerà subito)
   *   - array di id altrimenti
   * Memo: rigirato solo quando cambia revenueFilter o il summary.
   */
  const revenueFilterIds = useMemo<string[] | null>(() => {
    if (revenueFilter === "all") return null;
    return allCompaniesSummary
      .filter((c) => {
        const state = getAdminRevenueState(c as AdminRevenueCompanyLike);
        switch (revenueFilter) {
          case "paying":
            return state === "paying";
          case "complimentary":
            return state === "complimentary";
          case "free_plan":
            return state === "free_plan";
          case "stripe_issue":
            // payment_method=stripe ma stripe_subscription_status non attivo
            return (
              String(c.payment_method ?? "").toLowerCase() === "stripe" &&
              String(c.stripe_subscription_status ?? "").toLowerCase() !== "active"
            );
          case "nopay":
            return state === "complimentary" || state === "free_plan";
          default:
            return true;
        }
      })
      .map((c) => c.id);
  }, [revenueFilter, allCompaniesSummary]);

  const { data: rawHealthRows = [], isLoading: isRawHealthRowsLoading, error: rawHealthError, isFetching: rawHealthFetching, refetch: retryRawHealth } = useQuery({
    queryKey: [...queryKeys.admin.companiesHealth, user?.id, scopeIds],
    enabled: readEnabled, retry: retryAuthorizedRead,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("get_company_health_data").abortSignal(signal);
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("Attività aziende non disponibile");
      return data as CompanyHealthData[];
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: serverHealthRows = [], isLoading: isServerHealthLoading, isError: isServerHealthError, error: serverHealthError, isFetching: serverHealthFetching, refetch: retryServerHealth } = useHealthScores({ enabled: readEnabled, scopeKey: [user?.id, scopeIds] });
  const healthData: CompanyHealthMap = useMemo(
    () => buildCompanyHealthMap(rawHealthRows, serverHealthRows),
    [rawHealthRows, serverHealthRows],
  );


  const healthFilterIds = useMemo<string[] | null>(() => {
    if (healthFilter === "all") return null;
    return Object.entries(healthData)
      .filter(([, health]) =>
        healthFilter === "attenzione"
          ? health.health === "at_risk" || health.health === "critical"
          : health.health === healthFilter,
      )
      .map(([companyId]) => companyId);
  }, [healthFilter, healthData]);
  const healthFilterIdsKey = healthFilterIds?.join(",") ?? "all";

  // Last access per company. Dichiarata PRIMA della query paginata perché il
  // filtro "Inattive" (preset) si basa su questi dati.
  const { data: lastAccessData = {}, isLoading: isLastAccessLoading, error: accessError, isFetching: accessFetching, refetch: retryAccess } = useQuery({
    queryKey: [...queryKeys.admin.companiesLastAccess, user?.id, scopeIds],
    enabled: readEnabled, retry: retryAuthorizedRead,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("get_company_last_access").abortSignal(signal);
      if (error) throw error;
      return decodeCompanyAccess(data);
    },
    staleTime: 5 * 60 * 1000,
  });

  // Filtro "Inattive" (?inactive=1): attive senza accesso da 14+ giorni o mai
  // loggate. Stessa definizione del conteggio preset, così badge e righe
  // coincidono sempre.
  const inactiveFilter = searchParams.get("inactive") === "1";
  const inactiveIds = useMemo<string[] | null>(() => {
    if (!inactiveFilter) return null;
    return allCompaniesSummary
      .filter((c) => {
        if (c.status !== "active") return false;
        const la = lastAccessData[c.id];
        return !la || differenceInDays(new Date(), new Date(la)) > 14;
      })
      .map((c) => c.id);
  }, [inactiveFilter, allCompaniesSummary, lastAccessData]);
  const inactiveIdsKey = inactiveIds?.join(",") ?? "all";

  // Info rivenditori (parent_company_id non è nei tipi generati → client non tipizzato):
  // ID dei rivenditori + nome del produttore padre, per il badge e il filtro "Tipo".
  const { data: resellerInfo } = useQuery({
    queryKey: ["admin-companies-reseller-info", user?.id, scopeIds],
    enabled: readEnabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const { data: kids } = await sb.from("companies").select("id, parent_company_id").not("parent_company_id", "is", null);
      const kidsArr = (kids ?? []) as { id: string; parent_company_id: string }[];
      const parentIds = [...new Set(kidsArr.map((r) => r.parent_company_id))];
      const { data: parents } = parentIds.length
        ? await sb.from("companies").select("id, name").in("id", parentIds)
        : { data: [] };
      const nameById = new Map<string, string>(((parents ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));
      const parentNameByChild: Record<string, string> = {};
      kidsArr.forEach((r) => { parentNameByChild[r.id] = nameById.get(r.parent_company_id) ?? ""; });
      return { ids: kidsArr.map((r) => r.id), parentNameByChild };
    },
  });
  const resellerIds = useMemo(() => resellerInfo?.ids ?? [], [resellerInfo]);
  const resellerIdSet = useMemo(() => new Set(resellerIds), [resellerIds]);
  const parentNameByChild = resellerInfo?.parentNameByChild ?? {};
  const resellerIdsKey = resellerIds.join(",");

  // Info commercialisti: aziende gestite in delega attiva da uno studio (per il badge "Studio").
  const { data: accountantInfo } = useQuery({
    queryKey: ["admin-companies-accountant-info", user?.id, scopeIds],
    enabled: readEnabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const { data } = await sb
        .from("accountant_company_access")
        .select("company_id, accountant_firms!inner(name)")
        .eq("status", "active");
      const firmByCompany: Record<string, string> = {};
      ((data ?? []) as { company_id: string; accountant_firms?: { name?: string } }[]).forEach((r) => {
        if (r.company_id && !firmByCompany[r.company_id]) firmByCompany[r.company_id] = r.accountant_firms?.name ?? "";
      });
      return { firmByCompany };
    },
  });
  const accountantFirmByCompany = useMemo(() => accountantInfo?.firmByCompany ?? {}, [accountantInfo]);
  const accountantIdSet = useMemo(() => new Set(Object.keys(accountantFirmByCompany)), [accountantFirmByCompany]);

  // Info produttori: le aziende con branding white-label "agency" sono FABBRICHE
  // (accessi da produttore, niente piano/gestionale proprio) — badge "Produttore",
  // NON anomalia "senza piano".
  const { data: producerIds } = useQuery({
    queryKey: ["admin-companies-producer-info", user?.id, scopeIds],
    enabled: readEnabled,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<string[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const { data } = await sb.from("company_branding").select("company_id").eq("whitelabel_tier", "agency");
      return ((data ?? []) as { company_id: string }[]).map((r) => r.company_id);
    },
  });
  const producerIdSet = useMemo(() => new Set(producerIds ?? []), [producerIds]);

  const { data: orderStats = {}, isLoading: ordersLoading, error: ordersError, isFetching: ordersFetching, refetch: retryOrders } = useQuery({
    queryKey: [...queryKeys.admin.companiesOrderStats, user?.id, scopeIds],
    enabled: readEnabled, retry: retryAuthorizedRead,
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase.rpc("get_company_order_stats").abortSignal(signal);
      if (error) throw error;
      return decodeCompanyOrders(data);
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: userCountsData = { staff: {}, customers: {}, total: {}, mode: "split" as const }, isLoading: usersLoading, error: usersError, isFetching: usersFetching, refetch: retryUsers } = useQuery({
    queryKey: [...queryKeys.admin.companiesUserCounts, "split-v3", user?.id, scopeIds],
    enabled: readEnabled, retry: retryAuthorizedRead,
    queryFn: ({ signal }) => loadCompanyUserCounts(name => supabase.rpc(name).abortSignal(signal)),
    staleTime: 5 * 60 * 1000,
  });
  const splitCountsAvailable = readEnabled && !usersLoading && !usersError && userCountsData.mode !== "total-only";
  const ordersAvailable = readEnabled && !ordersLoading && !ordersError;
  const accessAvailable = readEnabled && !isLastAccessLoading && !accessError;
  const activityAvailable = readEnabled && !isRawHealthRowsLoading && !rawHealthError;

  const userCounts = useMemo(() => (userCountsData && typeof userCountsData === "object" && "staff" in userCountsData)
    ? userCountsData.staff
    : {}, [userCountsData]);
  const customerCounts = useMemo(() => (userCountsData && typeof userCountsData === "object" && "customers" in userCountsData)
    ? userCountsData.customers
    : {}, [userCountsData]);

  const requiredSources = [
    ...(revenueFilter !== "all" || inactiveFilter ? [{ error: summaryError, loading: summaryLoading }] : []),
    ...(inactiveFilter || sortKey === "lastAccess" ? [{ error: accessError, loading: isLastAccessLoading }] : []),
    ...(healthFilter !== "all" ? [{ error: serverHealthError, loading: isServerHealthLoading }] : []),
    ...(groupFilter !== "all" ? [{ error: groupsError, loading: groupsLoading }] : []),
    ...(sortKey === "users" || sortKey === "customers" ? [{ error: usersError || (userCountsData.mode === "total-only" ? new Error("Conteggi separati non disponibili") : null), loading: usersLoading }] : []),
    ...(sortKey === "orders" ? [{ error: ordersError, loading: ordersLoading }] : []),
  ];
  const filtersError = requiredSources.some(source => source.error);
  const filtersLoading = requiredSources.some(source => source.loading);
  const listBlocked = !readEnabled || searchPending || filtersError || filtersLoading;
  const secondarySources = [
    { id: "summary", label: "riepilogo", error: summaryError, fetching: summaryFetching, retry: retrySummary },
    { id: "users", label: "staff e clienti", error: usersError, fetching: usersFetching, retry: retryUsers },
    { id: "orders", label: "ordini", error: ordersError, fetching: ordersFetching, retry: retryOrders },
    { id: "access", label: "ultimo accesso", error: accessError, fetching: accessFetching, retry: retryAccess },
    { id: "scores", label: "valutazioni", error: serverHealthError, fetching: serverHealthFetching, retry: retryServerHealth },
    { id: "activity", label: "attività", error: rawHealthError, fetching: rawHealthFetching, retry: retryRawHealth },
    { id: "groups", label: "gruppi", error: groupsError, fetching: groupsFetching, retry: retryGroups },
  ];
  const retrySecondary = () => secondarySources.filter(source => source.error || (source.id === "users" && userCountsData.mode === "total-only")).forEach(source => { void source.retry(); });

  const { data: pagedResult, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: [
      ...queryKeys.admin.companiesFull,
      currentPage,
      SERVER_PAGE_SIZE,
      debouncedSearch,
      groupFilter, groupIdsKey,
      statusFilter,
      sectorFilter,
      planFilter,
      tipoFilter,
      tipoFilter !== "all" ? resellerIdsKey : "",
      healthFilter,
      healthFilterIdsKey,
      noPaymentFilter,
      inactiveFilter,
      inactiveIdsKey,
      revenueFilter,
      revenueFilterIds?.length ?? -1,
      serverSortColumn,
      sortDir,
      isClientSort,
      ordineNelBrowser,
      permissions.allowed_company_ids,
      segmentFilters,
      user?.id,
    ],
    queryFn: async ({ signal }) => {
      if (groupFilter !== "all" && groupsError) throw new Error("Impossibile caricare i gruppi aziendali.");
      const allowedGroupIds = groupIds?.filter(id => !permissions.allowed_company_ids?.length || permissions.allowed_company_ids.includes(id));
      if (allowedGroupIds && allowedGroupIds.length === 0) return { data: [] as never[], totalCount: 0 };
      const from = (currentPage - 1) * SERVER_PAGE_SIZE;
      const to = from + SERVER_PAGE_SIZE - 1;

      let query = supabase
        .from("companies")
        .select(
          "id, name, email, status, sector, logo_url, payment_method, trial_ends_at, created_at, stripe_customer_id, stripe_subscription_status, is_platform_admin_company, subscription_plan_id, subscription_plans:subscription_plan_id(id, name, price_monthly, price_yearly, max_orders, max_users), company_subscriptions(status, stripe_subscription_id, billing_period), company_billing_overrides(service, custom_plan_price_eur, override_expires_at, is_enabled)",
          { count: "exact" }
        ).abortSignal(signal)
        .eq("is_platform_admin_company", false)
        // Cancellate = invisibili qui, ma ancora ripristinabili per 30 giorni.
        .is("deleted_at", null);

      if (groupIds) query = query.in("id", groupIds);

      // Server-side text search. `.or()` is comma-separated in PostgREST:
      // sanitize pasted commas/percent signs so search cannot break the filter.
      const searchTerm = sanitizeOrSearchTerm(debouncedSearch);
      if (searchTerm) {
        query = query.or(
          `name.ilike.%${searchTerm}%,email.ilike.%${searchTerm}%`
        );
      }

      // Server-side filters
      if (statusFilter !== "all") query = query.eq("status", statusFilter);
      const selectedSector = sectors.find((sector) => sector.value === sectorFilter);
      if (selectedSector) query = query.eq("sector", selectedSector.value);
      if (planFilter !== "all") query = query.eq("subscription_plan_id", planFilter);
      // Filtro Tipo: "rivenditore" (ha un produttore padre) | "diretta" (nessun padre).
      // Usa gli ID rivenditori precalcolati (parent_company_id non è nei tipi generati).
      if (tipoFilter === "rivenditore") {
        if (resellerIds.length === 0) return { data: [] as never[], totalCount: 0, ordinatoDalServer: true };
        query = query.in("id", resellerIds);
      } else if (tipoFilter === "diretta" && resellerIds.length > 0) {
        query = query.not("id", "in", `(${resellerIds.join(",")})`);
      }
      if (noPaymentFilter) {
        // Stessa semantica di isNoPaymentAccessCompany (conteggio preset):
        // i metodi "regalo" (comped e sinonimi) sono ESCLUSI — gratuiti per
        // policy, non un problema di incasso. Prima il filtro li includeva e
        // il badge del preset mostrava un numero diverso dalle righe.
        query = query
          .in("status", ["active", "trial"])
          .or("payment_method.is.null,payment_method.eq.,payment_method.eq.none,payment_method.eq.free,payment_method.eq.trial,and(payment_method.eq.stripe,stripe_subscription_status.is.null),and(payment_method.eq.stripe,stripe_subscription_status.neq.active)");
      }

      // Revenue-state filter: precomputiamo gli ID dal summary già in cache
      // (allCompaniesSummary) classificandoli con la fonte di verità
      // `getAdminRevenueState`. Il filtro lavora server-side via .in("id", …).
      if (revenueFilter !== "all" && revenueFilterIds !== null) {
        if (revenueFilterIds.length === 0) return { data: [] as never[], totalCount: 0 };
        query = query.in("id", revenueFilterIds);
      }

      if (healthFilter !== "all") {
        if (isServerHealthError) throw new Error("Impossibile leggere la salute delle aziende.");
        if (healthFilterIds === null || healthFilterIds.length === 0) return { data: [] as never[], totalCount: 0 };
        query = query.in("id", healthFilterIds);
      }

      // Filtro "Inattive" (preset): ID precalcolati da summary + last access.
      if (inactiveFilter) {
        if (inactiveIds === null || inactiveIds.length === 0) return { data: [] as never[], totalCount: 0 };
        query = query.in("id", inactiveIds);
      }

      // Segment filters (Feature 6)
      query = applyFiltersToQuery(query, segmentFilters);

      // Restrict to allowed company IDs for scoped super-admins
      if (permissions.allowed_company_ids?.length) {
        query = query.in("id", permissions.allowed_company_ids);
      }

      // Server-side sort (name, sector, status, trial_ends_at supported; others fall back to created_at)
      const ascending = sortDir === "asc";
      if (sortKey === "trial") {
        // Sort nulls last for trial_ends_at
        query = query.order("trial_ends_at", { ascending, nullsFirst: false });
      } else {
        query = query.order(serverSortColumn, { ascending });
      }

      // Colonne calcolate (MRR, utenti, clienti, ordini, ultimo accesso, piano).
      //
      // Prima si scaricavano fino a 5.000 righe e si ordinava lato client:
      // oltre quella soglia la classifica era sbagliata e nulla lo segnalava —
      // il difetto di scala più insidioso, perché non rallenta, mente.
      //
      // Ora l'ordinamento avviene sul database (mv_company_metrics, aggiornata
      // ogni 15 minuti) e torna solo la pagina richiesta: 50 id invece di 5.000
      // righe, corretti a qualunque numero di aziende.
      if (ordineNelBrowser) {
        const { data: tutte, error: errTutte, count: quante } = await query.limit(1000);
        if (errTutte) throw errTutte;
        return { data: applyPlanPriceOverride(tutte ?? []), totalCount: quante ?? 0, ordinatoDalServer: false };
      }
      if (isClientSort) {
        const { data: ordinati, error: errOrd } = await supabase.rpc(
          "admin_order_companies" as never,
          {
            p_sort: sortKey,
            p_desc: sortDir === "desc",
            p_search: sanitizeOrSearchTerm(debouncedSearch) || null,
            p_status: statusFilter !== "all" ? statusFilter : null,
            p_plan_id: planFilter !== "all" ? planFilter : null,
            p_allowed_ids: allowedGroupIds ?? permissions.allowed_company_ids ?? null,
            p_limit: SERVER_PAGE_SIZE,
            p_offset: from,
          } as never,
        ).abortSignal(signal);
        // Se la migrazione che crea admin_order_companies non è ancora stata
        // applicata, non si rompe la lista: si torna al comportamento
        // precedente (meno corretto oltre le 5.000 aziende, ma funzionante).
        // Così il codice può essere rilasciato prima della migrazione.
        if (errOrd) {
          logger.warn(
            "[CompaniesList] admin_order_companies non disponibile, ordinamento client-side di ripiego",
            errOrd,
          );
          const { data: ripiego, error: errRip, count: countRip } = await query.limit(5000);
          if (errRip) throw errRip;
          return {
            data: applyPlanPriceOverride(ripiego ?? []),
            totalCount: countRip ?? 0,
            ordinatoDalServer: false,
          };
        }

        const righe = (ordinati ?? []) as unknown as Array<{
          company_id: string; posizione: number; totale: number;
        }>;
        if (righe.length === 0) {
          return { data: [] as never[], totalCount: 0, ordinatoDalServer: true };
        }

        const idsPagina = righe.map((r) => r.company_id);
        const { data: complete, error: errComp } = await query.in("id", idsPagina);
        if (errComp) throw errComp;

        // PostgREST non garantisce l'ordine di `.in()`: lo ristabiliamo noi
        // seguendo la sequenza decisa dal database.
        const perId = new Map((complete ?? []).map((c) => [c.id, c]));
        const ordinate = idsPagina
          .map((id) => perId.get(id))
          .filter(Boolean) as NonNullable<ReturnType<typeof perId.get>>[];

        return {
          data: applyPlanPriceOverride(ordinate),
          totalCount: Number(righe[0]?.totale ?? 0),
          ordinatoDalServer: true,
        };
      }

      query = query.range(from, to);

      const { data, error, count } = await query;
      if (error) throw error;
      // Prezzo custom al posto del listino dove c'è un override attivo:
      // MRR di riga/CSV/pipeline riflettono il prezzo reale del deal.
      return {
        data: applyPlanPriceOverride(data ?? []),
        totalCount: count ?? 0,
        ordinatoDalServer: true,
      };
    },
    staleTime: 5 * 60 * 1000,
    // Filter changes must not expose actionable rows from the previous result.
    enabled: !listBlocked,
  });

  const allCompanies = pagedResult?.data ?? [];
  const serverTotalCount = pagedResult?.totalCount ?? 0;

  // companies = current page data (allowed_company_ids already applied server-side).
  // NB: con isClientSort contiene l'INTERO set filtrato; la finestra di pagina
  // è estratta più sotto in pagedCompanies (pageCompanyIds deriva da quella).
  const companies = allCompanies;

  // Fetch available subscription plans for the filter dropdown (lightweight, independent of page)
  const { data: uniquePlans = [] } = useQuery({
    queryKey: ["admin-subscription-plans-list", user?.id],
    enabled: readEnabled,
    queryFn: async () => {
      // Solo piani globali nel filtro (no piani ad hoc dei produttori). produttore_id non nei tipi → cast.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("subscription_plans")
        .select("id, name")
        .eq("is_active", true)
        .is("produttore_id", null)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
    staleTime: 10 * 60 * 1000,
  });

  // Adjust before committing children: an effect briefly exposed a new filter
  // with the previous page. Setters stay stable for existing event callbacks.
  const pageScope = JSON.stringify([viewMode, debouncedSearch, groupFilter, statusFilter, sectorFilter, planFilter, tipoFilter, healthFilter, noPaymentFilter, inactiveFilter, revenueFilter, sortKey, sortDir, segmentFilters]);
  const [previousPageScope, setPreviousPageScope] = useState(pageScope);
  if (previousPageScope !== pageScope) {
    setPreviousPageScope(pageScope);
    setCurrentPage(1);
  }

  // Health/no-payment filters are pushed into the server query so pagination
  // and counts stay coherent across the whole dataset.
  const filteredCompanies = useMemo(() => {
    return companies;
  }, [companies]);

  // L'ordinamento avviene ora sul database anche per le colonne calcolate
  // (MRR, utenti, clienti, ordini, ultimo accesso, piano): la query restituisce
  // già la pagina corretta, ordinata sull'intero insieme, e qui non va toccata.
  //
  // Resta un solo caso in cui bisogna ordinare e affettare qui: quando la
  // funzione admin_order_companies non è ancora stata applicata al database e
  // la query è ricaduta sul vecchio comportamento. In quel caso `data` contiene
  // fino a 5.000 righe grezze.
  const ordinatoDalServer = pagedResult?.ordinatoDalServer !== false;

  const pagedCompanies = useMemo(() => {
    if (ordinatoDalServer) return filteredCompanies;

    const dir = sortDir === "asc" ? 1 : -1;
    const sorted = [...filteredCompanies].sort((a, b) => {
      const planA = a.subscription_plans as { name: string } | null;
      const planB = b.subscription_plans as { name: string } | null;
      switch (sortKey) {
        case "plan": return dir * (planA?.name || "").localeCompare(planB?.name || "");
        case "mrr":
          return dir * (
            (isRevenueEligibleCompany(a) ? getCompanyMonthlyRevenue(a) : 0) -
            (isRevenueEligibleCompany(b) ? getCompanyMonthlyRevenue(b) : 0)
          );
        case "orders": return dir * ((orderStats[a.id]?.count || 0) - (orderStats[b.id]?.count || 0));
        case "users": return dir * ((userCounts[a.id] || 0) - (userCounts[b.id] || 0));
        case "customers": return dir * ((customerCounts[a.id] || 0) - (customerCounts[b.id] || 0));
        case "lastAccess": {
          const la = lastAccessData[a.id] ? new Date(lastAccessData[a.id]!).getTime() : 0;
          const lb = lastAccessData[b.id] ? new Date(lastAccessData[b.id]!).getTime() : 0;
          return dir * (la - lb);
        }
        default: return 0;
      }
    });
    const from = (currentPage - 1) * SERVER_PAGE_SIZE;
    return sorted.slice(from, from + SERVER_PAGE_SIZE);
  }, [ordinatoDalServer, filteredCompanies, sortKey, sortDir, orderStats,
      userCounts, customerCounts, lastAccessData, currentPage, SERVER_PAGE_SIZE]);
  const clientOwnerLabel = useAdminClientOwners(viewMode === "pipeline" ? [] : pagedCompanies.map(company => company.id), permissions.super_admin);

  // ID della PAGINA visibile (dopo sort/paginazione client): tags e note
  // vengono caricate solo per queste righe.
  const pageCompanyIds = viewMode === "pipeline" ? [] : pagedCompanies.map((c) => c.id);
  const pageCompanyIdsKey = pageCompanyIds.join(",");

  // Company tags
  const { data: companyTags = {} } = useQuery({
    queryKey: [...queryKeys.admin.companyTags, pageCompanyIdsKey],
    queryFn: async () => {
      if (pageCompanyIds.length === 0) return {};
      const { data, error } = await supabase
        .from("company_tags")
        .select("id, company_id, tag, color, created_at")
        .in("company_id", pageCompanyIds)
        .order("created_at");
      if (error) throw error;
      const map: Record<string, Array<{ id: string; tag: string; color: string }>> = {};
      (data || []).forEach((row) => {
        if (!map[row.company_id]) map[row.company_id] = [];
        map[row.company_id].push({ id: row.id, tag: row.tag, color: row.color });
      });
      return map;
    },
    enabled: pageCompanyIds.length > 0,
    staleTime: 2 * 60 * 1000,
  });

  // Latest CRM notes per company
  const { data: latestNotes = {} } = useQuery({
    queryKey: [...queryKeys.admin.companiesLatestNotes, pageCompanyIdsKey],
    queryFn: async () => {
      if (pageCompanyIds.length === 0) return {};
      const { data, error } = await supabase
        .from("company_notes")
        .select("company_id, content, created_at, author_id")
        .in("company_id", pageCompanyIds)
        .order("created_at", { ascending: false })
        .limit(500);
      if (error) throw error;
      // Shape delle righe letto dalla select() qui sopra — manteniamo
      // i tipi locali per evitare `any` sui callback e perché non vogliamo
      // trascinarci in giro tutto il tipo generato della tabella.
      interface CompanyNoteRow {
        company_id: string;
        content: string;
        created_at: string;
        author_id: string;
      }
      interface AuthorRow {
        id: string;
        first_name: string | null;
        last_name: string | null;
      }
      const rows = (data ?? []) as CompanyNoteRow[];
      const map: Record<string, { content: string; created_at: string; authorName: string }> = {};
      const authorIds = [...new Set(rows.map((n) => n.author_id))];
      const authorMap: Record<string, string> = {};
      if (authorIds.length > 0) {
        const { data: profiles } = await supabase
          .from("profiles")
          .select("id, first_name, last_name")
          .in("id", authorIds);
        ((profiles ?? []) as AuthorRow[]).forEach((p) => {
          authorMap[p.id] = `${p.first_name || ""} ${p.last_name || ""}`.trim() || "Admin";
        });
      }
      rows.forEach((n) => {
        if (!map[n.company_id]) {
          map[n.company_id] = {
            content: n.content,
            created_at: n.created_at,
            authorName: authorMap[n.author_id] || "Admin",
          };
        }
      });
      return map;
    },
    enabled: pageCompanyIds.length > 0,
    staleTime: 2 * 60 * 1000,
  });

  const totalPages = Math.max(1, Math.ceil(serverTotalCount / SERVER_PAGE_SIZE));

  const hasActiveFilters = groupFilter !== "all" || inputSearch || statusFilter !== "all" || sectorFilter !== "all" || planFilter !== "all" || tipoFilter !== "all" || healthFilter !== "all" || noPaymentFilter || inactiveFilter || revenueFilter !== "all" || segmentActiveCount > 0;

  const selectionScope = JSON.stringify([pageScope, currentPage, groupIdsKey, inputSearch]);
  const [previousSelectionScope, setPreviousSelectionScope] = useState(selectionScope);
  if (previousSelectionScope !== selectionScope) {
    setPreviousSelectionScope(selectionScope);
    setSelectedIds(new Set());
  }

  // Numeri delle viste pronte: sull'insieme intero, non sulla pagina. Un dato non
  // ancora letto resta senza numero, mai uno zero inventato.
  const conteggiViste = useMemo((): ConteggiViste => {
    if (summaryError || summaryLoading) return {};
    const oggi = new Date();
    const conta = (vale: (company: (typeof allCompaniesSummary)[number]) => boolean) => allCompaniesSummary.filter(vale).length;
    return {
      all: allCompaniesSummary.length,
      trial: conta(c => c.status === "trial"),
      trial_expiring: conta(c => {
        if (c.status !== "trial" || !c.trial_ends_at) return false;
        const giorni = differenceInDays(new Date(c.trial_ends_at), oggi);
        return giorni >= 0 && giorni <= 7;
      }),
      no_payment: conta(isNoPaymentAccessCompany),
      paying: conta(c => getAdminRevenueState(c as AdminRevenueCompanyLike) === "paying"),
      complimentary: conta(c => getAdminRevenueState(c as AdminRevenueCompanyLike) === "complimentary"),
      free_plan: conta(c => getAdminRevenueState(c as AdminRevenueCompanyLike) === "free_plan"),
      suspended: conta(c => c.status === "suspended"),
      expired: conta(c => c.status === "expired"),
      stripe_issue: conta(c => String(c.payment_method ?? "").toLowerCase() === "stripe" && String(c.stripe_subscription_status ?? "").toLowerCase() !== "active"),
      ...(isServerHealthError || isServerHealthLoading ? {} : {
        follow: conta(c => ["at_risk", "critical"].includes(healthData[c.id]?.health ?? "")),
      }),
      ...(accessAvailable ? {
        inactive: conta(c => c.status === "active" && (!lastAccessData[c.id] || differenceInDays(oggi, new Date(lastAccessData[c.id]!)) > 14)),
      } : {}),
    };
  }, [allCompaniesSummary, healthData, lastAccessData, summaryError, summaryLoading, accessAvailable, isServerHealthError, isServerHealthLoading]);

  // Lo storico è di tutta la piattaforma: chi vede solo alcune aziende non lo confronta.
  const { data: andamento } = useAndamentoCanoni(readEnabled && !scopeIds);

  /** Numeri di tutte le aziende per la testata: ognuno compare solo quando è certo. */
  const numeriTestata = useMemo(() => {
    if (summaryError || summaryLoading) return [];
    const paganti = allCompaniesSummary.filter(c => isRevenueEligibleCompany(c as AdminRevenueCompanyLike));
    const canone = paganti.reduce((s, c) => s + getCompanyMonthlyRevenue(c as AdminRevenueCompanyLike), 0);
    const somma = (valori: number[]) => valori.reduce((a, b) => a + b, 0).toLocaleString("it-IT");
    const variazione = (quanto: number | undefined, testo: (n: number) => string) =>
      quanto ? { variazione: { testo: `${quanto > 0 ? "+" : "−"}${testo(Math.abs(quanto))}`, su: quanto > 0 } } : {};
    const confronto = scopeIds ? "" : andamento?.dal
      ? ` Variazione dal ${format(new Date(`${andamento.dal}T00:00:00`), "dd/MM/yyyy")}, a prezzi di listino.`
      : " Il confronto col mese scorso compare quando ci sono 30 giorni di storico.";
    return [
      { nome: "Canone al mese", valore: formatCurrency(canone), spiega: `Quello che entra davvero, senza regalati e piani gratuiti.${confronto}`, ...variazione(andamento?.canone, formatCurrency) },
      { nome: "Pagano", valore: `${paganti.length} su ${allCompaniesSummary.length}`, spiega: `Aziende che pagano davvero.${confronto}`, ...variazione(andamento?.paganti, String) },
      { nome: "Canone medio", valore: paganti.length ? formatCurrency(canone / paganti.length) : "—", spiega: "Per ogni azienda che paga" },
      ...(splitCountsAvailable ? [{ nome: "Staff", valore: somma(allCompaniesSummary.map(c => userCounts[c.id] ?? 0)) }] : []),
      ...(ordersAvailable ? [{ nome: "Commesse", valore: somma(allCompaniesSummary.map(c => orderStats[c.id]?.count ?? 0)) }] : []),
    ];
  }, [allCompaniesSummary, summaryError, summaryLoading, splitCountsAvailable, ordersAvailable, userCounts, orderStats, andamento, scopeIds]);

  const clearAllFilters = useCallback(() => {
    setSearchParams(new URLSearchParams(), { replace: true });
  }, [setSearchParams]);

  const activeFiltersList = [
    { key: "group", label: "Gruppo", value: groupFilter, onClear: () => setFilter({ group: null }) },
    { key: "search", label: "Cerca", value: inputSearch, onClear: () => setInputSearch("") },
    { key: "status", label: "Stato", value: statusFilter === "all" ? "all" : (STATUS_LABELS_MAP[statusFilter] || statusFilter), onClear: () => setFilter({ status: null }) },
    { key: "sector", label: "Settore", value: sectorFilter === "all" ? "all" : (sectorLabels[sectorFilter] || sectorFilter), onClear: () => setFilter({ sector: null }) },
    { key: "plan", label: "Piano", value: planFilter === "all" ? "all" : (uniquePlans.find((p) => p.id === planFilter)?.name || planFilter), onClear: () => setFilter({ plan: null }) },
    { key: "tipo", label: "Tipo", value: tipoFilter === "all" ? "all" : (tipoFilter === "rivenditore" ? "Rivenditori" : "Dirette"), onClear: () => setFilter({ tipo: null }) },
    { key: "health", label: "Attività", value: healthFilter === "all" ? "all" : (HEALTH_LABELS_MAP[healthFilter] || healthFilter), onClear: () => setFilter({ health: null }) },
    { key: "noPayment", label: "Senza pagamento", value: noPaymentFilter ? "attivo" : "all", onClear: () => setFilter({ noPayment: null }) },
    { key: "inactive", label: "Inattive", value: inactiveFilter ? "14+ giorni senza accesso" : "all", onClear: () => setFilter({ inactive: null }) },
    { key: "revenue", label: "Tipo cliente", value: revenueFilter === "all" ? "all" : REVENUE_LABELS_MAP[revenueFilter], onClear: () => setFilter({ revenue: null }) },
    { key: "segments", label: "Segmenti", value: segmentActiveCount > 0 ? `${segmentActiveCount} attivi` : "all", onClear: () => setSegmentFilters(EMPTY_FILTERS) },
  ];
  // La vista scelta e il testo cercato si vedono già: qui restano solo gli altri filtri.
  const vista = clientView(searchParams);
  const giaVisibili = new Set(["search", ...({
    follow: ["health"], trial: ["status"], trial_expiring: segmentActiveCount === 1 ? ["status", "segments"] : ["status"],
    no_payment: ["noPayment"], stripe_issue: ["revenue"], paying: ["revenue"], complimentary: ["revenue"], free_plan: ["revenue"],
    suspended: ["status"], expired: ["status"], inactive: ["inactive"], all: [],
  }[vista ?? "all"])]);
  const altriFiltri = activeFiltersList.filter(({ key, value }) => value !== "all" && value !== "" && !giaVisibili.has(key));

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, [setSelectedIds]);

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      const pageIds = pagedCompanies.map((c) => c.id);
      const allPageSelected = pageIds.length > 0 && pageIds.every((id) => prev.has(id));
      const next = new Set(prev);
      if (allPageSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  }, [pagedCompanies, setSelectedIds]);

  const handleExportCSV = () => {
    if (listBlocked || isFetching) return;
    if (!permissions.data_export) {
      toast.error("Permesso negato", {
        description: "Non puoi esportare dati aziende.",
      });
      return;
    }
    const headers = ["Nome", "Email", "Settore", "Piano", "Stato", "Ordini", "Staff", "Clienti", "MRR", "Stripe Customer ID", "Data Creazione", "Fine prova"];
    const exportList = selectedIds.size > 0
      ? pagedCompanies.filter((c) => selectedIds.has(c.id))
      : pagedCompanies;
    const rows = exportList.map((c) => {
      const plan = c.subscription_plans as { id: string; name: string; price_monthly: number } | null;
      return [
        csvCell(c.name),
        csvCell(c.email),
        csvCell(sectorLabels[c.sector] || c.sector),
        csvCell(plan?.name || "—"),
        csvCell(c.status),
        csvCell(ordersAvailable ? orderStats[c.id]?.count ?? 0 : "N/D"),
        csvCell(splitCountsAvailable ? userCounts[c.id] ?? 0 : "N/D"),
        csvCell(splitCountsAvailable ? customerCounts[c.id] ?? 0 : "N/D"),
        // Stessa logica della colonna "MRR pagante" in tabella: le aziende
        // regalate/gratuite esportano 0, non il prezzo di listino.
        csvCell(isRevenueEligibleCompany(c) ? getCompanyMonthlyRevenue(c) : 0),
        csvCell(c.stripe_customer_id || ""),
        csvCell(isValid(new Date(c.created_at)) ? format(new Date(c.created_at), "dd/MM/yyyy") : "N/D"),
        csvCell(c.trial_ends_at && isValid(new Date(c.trial_ends_at)) ? format(new Date(c.trial_ends_at), "dd/MM/yyyy") : ""),
      ].join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `aziende_${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImpersonate = async (e: React.MouseEvent, companyId: string, companyName = "questa azienda") => {
    e.stopPropagation();
    if (!permissions.impersonation) {
      toast.error("Permesso negato", {
        description: "Non puoi impersonare aziende.",
      });
      return;
    }
    if (permissions.allowed_company_ids?.length && !permissions.allowed_company_ids.includes(companyId)) {
      toast.error("Permesso negato", {
        description: "Questa azienda non rientra nel tuo perimetro amministrativo.",
      });
      return;
    }
    const confirmed = await confirm({
      title: `Stai per accedere come ${companyName}`,
      description: "Continua solo se devi fare assistenza o verifica operativa.",
      confirmLabel: "Accedi",
    });
    if (!confirmed) return;
    const impToken = await impersonateCompany(companyId, permissions);
    if (!impToken) return;
    if (impToken) {
      // Use the module-level cached tokens — they are kept up-to-date by
      // onAuthStateChange and never require acquiring the Supabase storage lock.
      const { accessToken, refreshToken } = getCachedTokens();
      if (accessToken && refreshToken) {
        // Build _pr (profile relay): the SA profile/role/company serialised as
        // base64url JSON.  On app.*, AuthContext reads this to pre-populate its
        // sessionStorage profile cache BEFORE setSession() fires SIGNED_IN.
        // This lets the page render instantly instead of waiting for DB queries
        // (which can take 10-15s on a cold Supabase free-tier project).
        //
        // Security: the hash is never sent to any server and is cleared from
        // browser history immediately by window.history.replaceState().
        // The data is limited to non-secret profile fields the user already owns.
        let pr: string | undefined;
        if (profile && role) {
          try {
            const relay = JSON.stringify({ profile, role, company: company ?? null });
            // Convert to base64url (URL-safe, no padding issues in URLSearchParams)
            pr = btoa(relay).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
          } catch {
            // If serialisation fails, proceed without relay (graceful degradation)
          }
        }

        const params = new URLSearchParams({
          _at: accessToken,
          _rt: refreshToken,
          _it: impToken,
          _ic: companyId,
          ...(pr ? { _pr: pr } : {}),
        });
        // Regola fissa: OGNI accesso all'app azienda atterra su Attività.
        const url = getSubdomainUrl(`/azienda/attivita#${params.toString()}`, "app");
        safeRedirect(url);
        return;
      }
    }
    toast.error("Sessione non disponibile", { description: "Aggiorna la pagina e riprova. Non sei entrato nell’azienda." });
  };

  const queryClient = useQueryClient();
  const deleteSelectedCompany = async () => {
    const target = deletionTarget;
    if (!target || !user?.id || !permissions.super_admin || !permissions.can_manage_companies || (scopeIds !== null && !scopeIds.includes(target.id))) throw new Error("Azienda non autorizzata alla cancellazione.");
    await requestCompanyDeletion(target.id, () => supabase.functions.invoke("manage-super-admins", { body: { action: "delete-company", companyId: target.id } }));
    await refreshAfterCompanyDeletion(queryClient, target.id);
    setSelectedIds(previous => { const next = new Set(previous); next.delete(target.id); return next; });
    toast.success("Azienda spostata nel cestino");
  };

  const updateStatusMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      if (!permissions.bulk_actions) {
        throw new Error("Permesso negato: non puoi modificare lo stato aziende");
      }
      if (permissions.allowed_company_ids?.length && !permissions.allowed_company_ids.includes(id)) {
        throw new Error("Permesso negato: azienda non autorizzata");
      }
      const { error } = await supabase
        .from("companies")
        .update({ status, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw error;
      if (user?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: user.id,
          action: "company_status_change",
          target_type: "company",
          target_id: id,
          details: { new_status: status, source: "admin_companies_list" },
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.companiesFull });
      queryClient.invalidateQueries({ queryKey: ["admin-companies-summary"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.revenueIntelligence() });
      // Lo stato cambia MRR e conteggi: anche Fatturato e la home admin.
      queryClient.invalidateQueries({ queryKey: ["admin-fatturato-snapshot"] });
      queryClient.invalidateQueries({ queryKey: ["admin-revenue-dashboard"] });
      queryClient.invalidateQueries({ queryKey: ["admin-home-soldi"] });
      queryClient.invalidateQueries({ queryKey: ["admin-home-aziende"] });
      toast.success("Stato azienda aggiornato");
    },
    onError: (error) => {
      toast.error(error.message || "Impossibile aggiornare lo stato azienda");
    },
  });

  if (!permissions.can_manage_companies) return <AccessDenied />;
  if (scopeIds?.length === 0) return <Card><CardContent className="p-8 text-sm text-muted-foreground">Il tuo accesso non include aziende.</CardContent></Card>;

  if (isError && !filtersError && !filtersLoading && !searchPending) {
    return (
      <div className="space-y-4 md:space-y-6">
        <div>
          <h1 className="text-xl font-bold md:text-2xl">Clienti</h1>
          <p className="text-muted-foreground">Gestisci le aziende registrate</p>
        </div>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>Errore di caricamento</AlertTitle>
          <AlertDescription className="flex items-center justify-between">
            <span>Impossibile caricare la lista aziende.</span>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-4 w-4 mr-1" />
              Riprova
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* ─── Hero header in stile Commesse (icona arancio + actions a destra) ─ */}
      <AdminHeroHeader
        icon={Building2}
        title="Clienti"
        compact
        numeri={numeriTestata}
        inlineBadge={
          <Badge variant="outline" className="border-blue-200 bg-blue-50 text-blue-700">
            {summaryError ? "Riepilogo non disponibile" : summaryLoading ? "Caricamento…" : `${allCompaniesSummary.length} ${allCompaniesSummary.length === 1 ? "azienda" : "aziende"}`}
          </Badge>
        }
        actions={
          permissions.super_admin && <Button asChild className="gap-2 bg-orange-500 hover:bg-orange-600 text-white">
            <Link to="/admin/aziende/nuova">
              <Plus className="h-4 w-4" />
              Nuova Azienda
            </Link>
          </Button>
        }
      />

      {/* Ricerca sempre visibile; i filtri aggiuntivi si aprono senza spostare l'elenco. */}
      {(() => {
        const activeFilterCount = altriFiltri.length;

        // I 5 Select renderizzati identici sia in toolbar desktop che dentro lo Sheet mobile.
        const filterSelects = (
          <>
            <Select value={groupFilter} onValueChange={v => { setFilter({ group: v }); }}>
              <SelectTrigger aria-label="Gruppo aziendale" className="w-full sm:w-[200px]"><SelectValue placeholder="Gruppo aziendale" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutti i gruppi</SelectItem>
                {groups.map(g => <SelectItem key={g.name} value={g.name}>{g.name} · {g.companyIds.length} aziende</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={(v) => { setFilter({ status: v }); }}>
              <SelectTrigger className="w-full sm:w-[140px]"><SelectValue placeholder="Stato" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutti gli stati</SelectItem>
                <SelectItem value="trial">In prova</SelectItem>
                <SelectItem value="active">Attivo</SelectItem>
                <SelectItem value="suspended">Sospeso</SelectItem>
                <SelectItem value="expired">Scaduto</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sectorFilter} onValueChange={(v) => { setFilter({ sector: v }); }}>
              <SelectTrigger className="w-full sm:w-[150px]"><SelectValue placeholder="Settore" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutti i settori</SelectItem>
                {sectors.map((s) => (
                  <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={planFilter} onValueChange={(v) => { setFilter({ plan: v }); }}>
              <SelectTrigger className="w-full sm:w-[140px]"><SelectValue placeholder="Piano" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutti i piani</SelectItem>
                {uniquePlans.map((p) => (
                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={tipoFilter} onValueChange={(v) => { setFilter({ tipo: v }); }}>
              <SelectTrigger className="w-full sm:w-[150px]"><SelectValue placeholder="Tipo" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutte le aziende</SelectItem>
                <SelectItem value="diretta">Solo dirette</SelectItem>
                <SelectItem value="rivenditore">Solo rivenditori</SelectItem>
              </SelectContent>
            </Select>
            <Select value={healthFilter} onValueChange={(v) => { setFilter({ health: v }); }}>
              <SelectTrigger className="w-full sm:w-[130px]"><SelectValue placeholder="Attività" /></SelectTrigger>
              <SelectContent>
                {/* "Tutti" da solo era ambiguo nel trigger chiuso (5 select in fila) */}
                <SelectItem value="all">Attività: tutte</SelectItem>
                <SelectItem value="healthy">In salute</SelectItem>
                <SelectItem value="at_risk">A rischio</SelectItem>
                <SelectItem value="critical">Critico</SelectItem>
                <SelectItem value="attenzione">A rischio + critico</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={revenueFilter}
              onValueChange={(v) => {
                setFilter({ revenue: v === "all" ? null : v, noPayment: null });
                          }}
            >
              <SelectTrigger className="w-full sm:w-[160px]" title="Filtra per tipo di rapporto economico"><SelectValue placeholder="Tipo cliente" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutti i tipi</SelectItem>
                <SelectItem value="paying">💰 Paganti</SelectItem>
                <SelectItem value="complimentary">🎁 Regalate</SelectItem>
                <SelectItem value="free_plan">🆓 Piano gratuito</SelectItem>
                <SelectItem value="nopay">⚪ Non paganti (tutti)</SelectItem>
                <SelectItem value="stripe_issue">⚠️ Stripe non attivo</SelectItem>
              </SelectContent>
            </Select>
            <CompanySegmentFilters
              filters={segmentFilters}
              onFiltersChange={(f) => { setSegmentFilters(f); setCurrentPage(1); }}
              activeCount={segmentActiveCount}
            />
          </>
        );

        const exportBtn = (
          // Regola: niente export/download su mobile (feedback_no_mobile_export).
          <Button variant="outline" className="hidden h-9 gap-1.5 px-2.5 sm:inline-flex" onClick={handleExportCSV} disabled={listBlocked || isFetching}
            title={selectedIds.size > 0 ? `Esporta le ${selectedIds.size} selezionate` : "Esporta pagina"} aria-label={selectedIds.size > 0 ? `Esporta ${selectedIds.size}` : "Esporta pagina"}>
            <Download className="h-4 w-4" />
            {selectedIds.size > 0 && <span>{selectedIds.size}</span>}
          </Button>
        );

        const columnsBtn = (
          <MenuColonne colonne={COLONNE_CLIENTI.filter(({ key }) => key !== "owner" || permissions.super_admin)} scelta={colonne} />
        );

        const ordineAttuale = ORDINI_COLONNE.find(o => o.sort === sortKey && o.dir === sortDir) ?? ORDINI_COLONNE[0];
        const nomeDivisione = DIVIDI_PER.find(d => d.id === dividiPer)!.label.toLowerCase();
        const orderBtn = (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="h-9 gap-1.5 px-2.5" title="Scegli le colonne e l’ordine delle schede" aria-label={`Colonne per ${nomeDivisione}, ordine: ${ordineAttuale.label}`}>
                <ArrowUpDown className="h-4 w-4" /><span className="max-sm:hidden">Per {nomeDivisione}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Colonne per</DropdownMenuLabel>
              {DIVIDI_PER.map(d => (
                <DropdownMenuCheckboxItem key={d.id} checked={d.id === dividiPer} onCheckedChange={() => setFilter({ per: d.id === "stato" ? null : d.id })}>{d.label}</DropdownMenuCheckboxItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Ordina le schede</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {ORDINI_COLONNE.map(o => (
                <DropdownMenuCheckboxItem key={o.label} checked={o === ordineAttuale} onCheckedChange={() => setFilter({ sort: o.sort, dir: o.dir })}>{o.label}</DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        );

        const viewToggle = (
          <div className="flex border rounded-md shrink-0">
            <Button variant="ghost" size="icon" className={cn("h-[34px] w-9", viewMode === "list" && "bg-blue-100 text-blue-900 hover:bg-blue-100 hover:text-blue-900 dark:bg-blue-950 dark:text-blue-100")} onClick={() => setFilter({ view: null })} title="Vista a elenco" aria-label="Vista a elenco" aria-pressed={viewMode === "list"}>
              <LayoutList className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" className={cn("h-[34px] w-9", viewMode === "pipeline" && "bg-blue-100 text-blue-900 hover:bg-blue-100 hover:text-blue-900 dark:bg-blue-950 dark:text-blue-100")} onClick={() => setFilter({ view: "pipeline" })} title="Vista a colonne" aria-label="Vista a colonne" aria-pressed={viewMode === "pipeline"}>
              <Kanban className="h-4 w-4" />
            </Button>
          </div>
        );

        return (
          <div className="flex flex-wrap items-center gap-2">
            <ClientListViews params={searchParams} conteggi={conteggiViste} onChange={view => { setSearchParams(previous => changeClientView(previous, view)); setCurrentPage(1); }}>
              <VisteSalvate viste={savedViews} params={searchParams} onApri={loadView} onSalva={saveCurrentView} onElimina={deleteView} />
            </ClientListViews>
            <div className="flex min-w-full flex-1 gap-2 sm:min-w-[400px]">
              <div className="relative flex-1 min-w-0">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Cerca azienda per nome o email"
                  placeholder={viewMode === "pipeline" ? "Cerca…" : "Cerca per nome o email..."}
                  value={inputSearch}
                  onChange={(e) => { setInputSearch(e.target.value); }}
                  className="h-9 pl-10"
                />
              </div>

              {/* MOBILE: bottone "Filtri" che apre Sheet, sostituisce gli 8 Select inline */}
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" className="h-9 sm:hidden gap-1 shrink-0" title="Filtri">
                    <Filter className="h-4 w-4" />
                    Filtri
                    {activeFilterCount > 0 && (
                      <Badge className="ml-0.5 h-5 min-w-[20px] px-1.5 text-[10px]" variant="default">
                        {activeFilterCount}
                      </Badge>
                    )}
                  </Button>
                </SheetTrigger>
                <SheetContent side="bottom" className="h-[85vh] flex flex-col">
                  <SheetHeader>
                    <SheetTitle>Filtri aziende</SheetTitle>
                  </SheetHeader>
                  <div className="flex-1 overflow-y-auto py-4 space-y-3">
                    {filterSelects}
                  </div>
                  <SheetFooter className="flex-row gap-2">
                    <Button
                      variant="outline"
                      className="flex-1"
                      onClick={() => {
                        clearAllFilters();
                      }}
                    >
                      Reset filtri
                    </Button>
                    <SheetClose asChild>
                      <Button className="flex-1">Applica</Button>
                    </SheetClose>
                  </SheetFooter>
                </SheetContent>
              </Sheet>

              <div className="hidden sm:flex items-center gap-2">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="outline" className="h-9 gap-2 px-3" aria-label={`Filtri aziende${activeFilterCount > 0 ? `, ${activeFilterCount} attivi` : ""}`}>
                      <Filter className="h-4 w-4" />Filtri
                      {activeFilterCount > 0 && <Badge variant="secondary" className="ml-1">{activeFilterCount}</Badge>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-[720px] max-w-[calc(100vw-2rem)] space-y-4">
                    <div className="text-sm font-semibold">Filtra le aziende</div>
                    <div className="flex max-h-[60vh] flex-wrap gap-3 overflow-y-auto">{filterSelects}</div>
                    <div className="flex items-center justify-between border-t pt-3">
                      <Button type="button" variant="ghost" size="sm" onClick={clearAllFilters} disabled={!hasActiveFilters}>Azzera ricerca e filtri</Button>
                      <PopoverClose asChild><Button type="button" size="sm">Mostra risultati</Button></PopoverClose>
                    </div>
                  </PopoverContent>
                </Popover>
                {viewMode === "pipeline" ? null : <>{columnsBtn}{exportBtn}</>}
              </div>
              {viewMode === "pipeline" && orderBtn}
              {viewToggle}
            </div>
          </div>
        );
      })()}

      <CompanyReadNotice sources={secondarySources} legacyUsers={!usersError && !usersLoading && userCountsData.mode === "total-only"} />
      {/* Bulk Actions Bar */}
      <BulkActionsBar
        selectedIds={listBlocked ? new Set<string>() : selectedIds}
        companies={pagedCompanies}
        onClearSelection={() => setSelectedIds(new Set())}
      />

      {permissions.bulk_actions && <AssignCompanyGroup companyIds={[...selectedIds]} />}

      {(altriFiltri.length > 0 || inputSearch) && (
        <CompanyActiveFilters
          filters={altriFiltri}
          totalCount={summaryError || summaryLoading ? null : allCompaniesSummary.length}
          filteredCount={listBlocked || isLoading ? null : serverTotalCount}
          onClearAll={clearAllFilters}
        />
      )}

      <p role="status" className="sr-only">
        {filtersError ? "Risultati non disponibili per i filtri selezionati" : isLoading || filtersLoading || searchPending
          ? "Caricamento aziende..."
          : `${serverTotalCount} aziende nell'elenco`}
      </p>

      {filtersError ? (
        <div className="space-y-3"><AdminReadPanel title="Dati necessari ai filtri" error={true} fetching={secondarySources.some(source => source.fetching)} onRetry={retrySecondary} /><Button type="button" variant="outline" onClick={clearAllFilters}>Rimuovi filtri e mostra le aziende</Button></div>
      ) : isLoading || filtersLoading || searchPending ? (
        <Card>
          <CardContent className="p-0">
            <div className="p-4 space-y-3">
              {[1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                <div key={i} className="flex items-center gap-3">
                  <Skeleton className="h-4 w-4" />
                  <Skeleton className="h-8 w-8 rounded-lg shrink-0" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-28" />
                  </div>
                  <Skeleton className="h-5 w-16 rounded-full" />
                  <Skeleton className="h-5 w-20 rounded-full" />
                  <Skeleton className="h-4 w-14" />
                  <Skeleton className="h-5 w-16 rounded-full" />
                  <Skeleton className="h-4 w-8" />
                  <Skeleton className="h-4 w-8" />
                  <Skeleton className="h-4 w-12" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : !isFetching && currentPage > totalPages ? (
        <Card><CardContent className="py-10 text-center space-y-3">
          <h2 className="text-lg font-medium">Pagina non più disponibile</h2>
          <p className="text-sm text-muted-foreground">L’elenco aziende è cambiato. Torna a una pagina disponibile mantenendo i filtri.</p>
          <Button type="button" variant="outline" onClick={() => setCurrentPage(totalPages)}>Vai alla pagina {totalPages}</Button>
        </CardContent></Card>
      ) : serverTotalCount === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Building2 className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">Nessuna azienda trovata</h3>
            <p className="text-muted-foreground text-center mt-2">
              {hasActiveFilters ? "Nessun risultato per i filtri applicati" : "Inizia creando la prima azienda"}
            </p>
            {hasActiveFilters ? (
              <Button variant="outline" className="mt-4" onClick={clearAllFilters}>Rimuovi filtri</Button>
            ) : permissions.super_admin ? (
              <Button asChild className="mt-4">
                <Link to="/admin/aziende/nuova"><Plus className="mr-2 h-4 w-4" />Crea Azienda</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : viewMode === "pipeline" ? (
        <CompanyPipelineView
          companies={pagedCompanies.map((c) => ({
            ...c,
            subscription_plans: c.subscription_plans as { id: string; name: string; price_monthly: number; price_yearly?: number | null } | null,
          }))}
          totale={serverTotalCount}
          per={dividiPer}
          accessi={accessAvailable ? lastAccessData : null}
          healthScores={isServerHealthError ? {} : healthData}
          staff={id => (splitCountsAvailable ? userCounts[id] ?? 0 : null)}
          commesse={id => (ordersAvailable ? orderStats[id]?.count ?? 0 : null)}
          accesso={id => (accessAvailable ? <LastAccessBadge lastAccess={lastAccessData[id] ?? null} /> : <span className="text-muted-foreground">{isLastAccessLoading ? "…" : "N/D"}</span>)}
          indirizzo={id => clientDetailHref(id, indirizzoLista)}
          azioni={company => (
            <>
              <CompanyQuickActions company={company} permissions={permissions} onDelete={permissions.super_admin ? () => setDeletionTarget({ id: company.id, name: company.name }) : undefined} />
              <Button variant="ghost" size="icon" className="h-7 w-7 text-primary dark:text-blue-300" aria-label={`Accedi come ${company.name}`}
                onClick={(e) => handleImpersonate(e, company.id, company.name)} disabled={!permissions.impersonation} title="Accedi come questa azienda">
                <LogIn className="h-4 w-4" />
              </Button>
            </>
          )}
        />
      ) : isMobile ? (
        /* ─── Mobile Card View ─── */
        <div className="space-y-1.5">
          {pagedCompanies.map((company) => {
            const plan = company.subscription_plans as { id: string; name: string; price_monthly: number } | null;
            return (
              <Link
                key={company.id}
                to={clientDetailHref(company.id, indirizzoLista)}
                className="flex items-center gap-2.5 rounded-lg border bg-card px-2.5 py-2 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <LogoCliente azienda={company} grande />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-semibold">{company.name}</span>
                    <StatoCliente stato={company.status || "trial"} />
                  </span>
                  <span className="mt-1 flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2">
                      <PianoCliente piano={plan} />
                      <span className="shrink-0"><CanoneCliente azienda={company} importo={getCompanyMonthlyRevenue(company)} conta={isRevenueEligibleCompany(company)} /></span>
                    </span>
                    {accessAvailable ? <LastAccessBadge lastAccess={lastAccessData[company.id] ?? null} /> : <span className="text-muted-foreground">{isLastAccessLoading ? "…" : "N/D"}</span>}
                  </span>
                </span>
              </Link>
            );
          })}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-2 py-3 text-sm text-muted-foreground">
              <span className="text-xs">
                {(currentPage - 1) * SERVER_PAGE_SIZE + 1}–{Math.min(currentPage * SERVER_PAGE_SIZE, serverTotalCount)} di {serverTotalCount}
              </span>
              <div className="flex items-center gap-1">
                {/* Touch target ≥ 44×44 per Apple HIG / Material guidelines */}
                <Button variant="outline" size="icon" className="h-11 w-11" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1} aria-label="Pagina precedente">
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="px-3 tabular-nums text-sm font-medium">{currentPage}/{totalPages}</span>
                <Button variant="outline" size="icon" className="h-11 w-11" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} aria-label="Pagina successiva">
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Da 768 px: ogni cliente su una riga sola. Scorre di lato solo se la persona aggiunge colonne che non entrano. */}
          <Card>
          <CardContent className="p-0 overflow-x-auto">
            <Table aria-label="Elenco aziende" wrapperClassName="[container-type:inline-size]" style={{ minWidth: minimaTabella(visibleCols) }} className="table-fixed [&_tr[data-cliente]>td]:whitespace-nowrap [&_tr[data-cliente]>td]:px-2 [&_tr[data-cliente]>td]:py-1 [&_th]:h-9 [&_th]:whitespace-nowrap [&_th]:px-2">
              <TableHeader className="sticky top-0 z-10 bg-slate-50/95 backdrop-blur supports-[backdrop-filter]:bg-slate-50/80 dark:bg-slate-900/70 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-slate-600 dark:[&_th]:text-slate-400">
                <TableRow className="border-b-2 border-slate-200 hover:bg-transparent dark:border-slate-700">
                  <TableHead className="w-9">
                    <Checkbox
                      checked={pagedCompanies.length > 0 && pagedCompanies.every((c) => selectedIds.has(c.id))}
                      onCheckedChange={toggleSelectAll}
                      title={`Seleziona tutte le ${pagedCompanies.length} aziende in questa pagina`}
                    />
                  </TableHead>
                  <TableHead className="w-8"><span className="sr-only">Espandi dettagli</span></TableHead>
                  <TitoloColonna {...ordina("name")} className="sticky left-0 z-[2] bg-slate-50 dark:bg-slate-900">Azienda</TitoloColonna>
                  {col("plan") && <TitoloColonna {...ordina("plan")} larghezza={largo("plan")}>Piano</TitoloColonna>}
                  {col("mrr") && <TitoloColonna {...ordina("mrr")} larghezza={largo("mrr")} title="Quanto paga al mese (MRR)">Canone</TitoloColonna>}
                  <TitoloColonna {...ordina("status")} larghezza={104}>Stato</TitoloColonna>
                  {col("users") && <TitoloColonna {...ordina("users")} larghezza={largo("users")} centro title="Persone dell'azienda: amministratori, dipendenti, operai, venditori, subappaltatori">Staff</TitoloColonna>}
                  {col("customers") && <TitoloColonna {...ordina("customers")} larghezza={largo("customers")} centro title="Clienti finali registrati nel portale dell'azienda">Clienti</TitoloColonna>}
                  {col("orders") && <TitoloColonna {...ordina("orders")} larghezza={largo("orders")} centro title="Commesse create dall'azienda">Commesse</TitoloColonna>}
                  {col("lastAccess") && <TitoloColonna {...ordina("lastAccess")} larghezza={largo("lastAccess")} title="Ultimo accesso di una persona dell'azienda">Accesso</TitoloColonna>}
                  {col("trial") && <TitoloColonna {...ordina("trial")} larghezza={largo("trial")} title="Cliente dal, oppure giorni di prova rimasti. L'ordine segue la scadenza della prova">Dal / prova</TitoloColonna>}
                  {col("health") && <TitoloColonna larghezza={largo("health")} title="Punteggio di utilizzo dell'azienda">Attività</TitoloColonna>}
                  {col("owner") && <TitoloColonna larghezza={largo("owner")}>Responsabile</TitoloColonna>}
                  {col("email") && <TitoloColonna larghezza={largo("email")}>Email</TitoloColonna>}
                  {col("sector") && <TitoloColonna {...ordina("sector")} larghezza={largo("sector")}>Settore</TitoloColonna>}
                  {col("tags") && <TitoloColonna larghezza={largo("tags")}>Etichette</TitoloColonna>}
                  <TableHead style={{ width: 76 }}><span className="sr-only">Azioni</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedCompanies.map((company) => {
                  const status = (company.status || "trial") as CompanyStatus;
                  const plan = company.subscription_plans as { id: string; name: string; price_monthly: number; price_yearly?: number | null } | null;
                  const monthlyRevenue = getCompanyMonthlyRevenue(company);
                  const countsAsRevenue = isRevenueEligibleCompany(company);
                  const isExpanded = expandedId === company.id;
                  

                  return (
                    <React.Fragment key={company.id}>
                       <TableRow data-cliente={company.id} className={`group cursor-pointer ${selectedIds.has(company.id) ? "bg-primary/5" : ""}`} onClick={() => navigate(clientDetailHref(company.id, indirizzoLista))}>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Checkbox
                            checked={selectedIds.has(company.id)}
                            aria-label={`Seleziona ${company.name}`}
                            onCheckedChange={() => toggleSelect(company.id)}
                          />
                        </TableCell>
                        <TableCell className="!px-0">
                          <Button variant="ghost" size="icon" aria-label={`${isExpanded ? "Comprimi" : "Espandi"} dettagli ${company.name}`} aria-expanded={isExpanded} className="h-7 w-7" onClick={(e) => { e.stopPropagation(); setExpandedId(isExpanded ? null : company.id); }}>
                            <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isExpanded ? "rotate-180" : ""}`} />
                          </Button>
                        </TableCell>
                        {/* Il nome resta fermo quando si scorre di lato: serve un fondo pieno, senza trasparenze. */}
                        <TableCell className={cn("sticky left-0 z-[1] bg-card group-hover:[background-image:linear-gradient(hsl(var(--muted)/0.5),hsl(var(--muted)/0.5))]", selectedIds.has(company.id) && "[background-image:linear-gradient(hsl(var(--primary)/0.05),hsl(var(--primary)/0.05))]")}>
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="shrink-0 max-[899px]:hidden"><LogoCliente azienda={company} /></span>
                            <Link to={clientDetailHref(company.id, indirizzoLista)} onClick={(e) => e.stopPropagation()} title={[company.name, company.email, ...groups.filter(g => g.companyIds.includes(company.id)).map(g => `Gruppo ${g.name}`)].filter(Boolean).join(" · ")}
                              className="truncate rounded font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{company.name}</Link>
                            {groups.filter(g => g.companyIds.includes(company.id)).map(g => <button key={g.name} type="button" className="hidden max-w-24 min-[1600px]:block shrink-0 truncate rounded bg-slate-200 px-1 text-[10px] font-medium leading-4 text-slate-800 dark:bg-slate-700 dark:text-slate-100" onClick={e => { e.stopPropagation(); setFilter({ group: g.name }); }} title={`Mostra le aziende del gruppo ${g.name}`}>{g.name}</button>)}
                            {resellerIdSet.has(company.id) && <Badge variant="outline" className="h-4 shrink-0 px-1 text-[10px] border-violet-300 bg-violet-50 text-violet-700" title={`Rivenditore di ${parentNameByChild[company.id] || "—"}`}>Riv.</Badge>}
                            {accountantIdSet.has(company.id) && <Badge variant="outline" className="h-4 shrink-0 px-1 text-[10px] border-teal-300 bg-teal-50 text-teal-700" title={`Studio: ${accountantFirmByCompany[company.id] || "—"}`}>Studio</Badge>}
                            {producerIdSet.has(company.id) && <Badge variant="outline" className="h-4 shrink-0 px-1 text-[10px] border-violet-300 bg-violet-50 text-violet-700" title="Fabbrica white-label (accessi da produttore)">Prod.</Badge>}
                          </div>
                        </TableCell>
                        {col("plan") && <TableCell><PianoCliente piano={plan} /></TableCell>}
                        {col("mrr") && <TableCell><CanoneCliente azienda={company} importo={monthlyRevenue} conta={countsAsRevenue} /></TableCell>}
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <Select
                            value={status}
                            disabled={updateStatusMutation.isPending || !permissions.bulk_actions}
                            onValueChange={(v) => updateStatusMutation.mutate({ id: company.id, status: v })}
                          >
                            <SelectTrigger aria-label={`Stato di ${company.name}`} className="h-7 w-auto gap-1 border-0 bg-transparent px-0 text-xs shadow-none">
                              <StatoCliente stato={status} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="trial">In prova</SelectItem>
                              <SelectItem value="active">Attivo</SelectItem>
                              <SelectItem value="suspended">Sospeso</SelectItem>
                              <SelectItem value="expired">Scaduto</SelectItem>
                            </SelectContent>
                          </Select>
                        </TableCell>
                        {col("users") && <TableCell className="text-center font-medium tabular-nums" title={splitCountsAvailable ? `${userCounts[company.id] ?? 0} staff, ${customerCounts[company.id] ?? 0} clienti del portale` : undefined}>{splitCountsAvailable ? userCounts[company.id] ?? 0 : usersLoading ? "…" : "N/D"}</TableCell>}
                        {col("customers") && <TableCell className="text-center font-medium tabular-nums">{splitCountsAvailable ? customerCounts[company.id] ?? 0 : usersLoading ? "…" : "N/D"}</TableCell>}
                        {col("orders") && <TableCell className="text-center font-medium tabular-nums" title={ordersAvailable && orderStats[company.id] ? `Valore totale ${formatCurrency(orderStats[company.id].totalValue)}` : undefined}>{ordersAvailable ? orderStats[company.id]?.count ?? 0 : ordersLoading ? "…" : "N/D"}</TableCell>}
                        {col("lastAccess") && <TableCell>{accessAvailable ? <LastAccessBadge lastAccess={lastAccessData[company.id] || null} /> : <span className="text-xs text-muted-foreground">{isLastAccessLoading ? "…" : "N/D"}</span>}</TableCell>}
                        {col("trial") && <TableCell><DataCliente azienda={company} /></TableCell>}
                        {col("health") && <TableCell>{isServerHealthError || isServerHealthLoading ? <span className="text-xs text-muted-foreground">{isServerHealthLoading ? "…" : "N/D"}</span> : <SaluteCliente salute={healthData[company.id]} />}</TableCell>}
                        {col("owner") && <TableCell><p className={`truncate text-xs ${clientOwnerLabel(company.id) === "Non assegnato" ? "text-muted-foreground" : "font-medium"}`} title={clientOwnerLabel(company.id)}>{clientOwnerLabel(company.id)}</p></TableCell>}
                        {col("email") && <TableCell><p className="truncate text-xs text-muted-foreground" title={company.email}>{company.email || "—"}</p></TableCell>}
                        {col("sector") && <TableCell><p className="truncate text-xs">{sectorLabels[company.sector] || company.sector}</p></TableCell>}
                        {col("tags") && <TableCell className="overflow-hidden"><CompanyTagsCell companyId={company.id} tags={companyTags[company.id] || []} /></TableCell>}
                        <TableCell>
                          <div className="flex items-center justify-end gap-1">
                            <CompanyQuickActions company={company} permissions={permissions} onDelete={permissions.super_admin ? () => setDeletionTarget({ id: company.id, name: company.name }) : undefined} />
                            <Button variant="ghost" size="icon" className="h-7 w-7 text-primary dark:text-blue-300" aria-label={`Accedi come ${company.name}`}
                              onClick={(e) => handleImpersonate(e, company.id, company.name)} disabled={!permissions.impersonation} title="Accedi come questa azienda">
                              <LogIn className="h-4 w-4" />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                      {isExpanded && (() => {
                        const expandedPlan = company.subscription_plans as {
                          name: string;
                          price_monthly: number;
                          max_orders: number;
                          max_users: number;
                        } | null;
                        return (
                          <TableRow className="bg-muted/30 hover:bg-muted/30">
                            <TableCell colSpan={5 + visibleCols.length} className="p-0">
                              {/* Largo quanto si vede, non quanto la tabella: così non si scorre di lato per leggerlo. */}
                              <div className="sticky left-0 w-[100cqw] border-l-4 border-blue-400 p-3">
                              <CompanyExpandedRow
                                company={company}
                                lista={indirizzoLista}
                                orderStats={orderStats[company.id]}
                                ordersAvailable={ordersAvailable}
                                activityAvailable={activityAvailable && rawHealthRows.some(row => row.company_id === company.id)}
                                staffCount={splitCountsAvailable ? userCounts[company.id] ?? 0 : null}
                                portalCount={splitCountsAvailable ? customerCounts[company.id] ?? 0 : null}
                                healthData={!isServerHealthError && !isServerHealthLoading ? healthData[company.id] : undefined}
                                planLimits={expandedPlan ? { max_orders: expandedPlan.max_orders, max_users: expandedPlan.max_users } : undefined}
                                planInfo={expandedPlan ? {
                                  name: expandedPlan.name,
                                  price_monthly: expandedPlan.price_monthly,
                                  monthly_revenue: monthlyRevenue,
                                  counts_as_revenue: countsAsRevenue,
                                } : undefined}
                                latestNote={latestNotes[company.id]}
                                tags={companyTags[company.id] || []}
                              />
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })()}
                    </React.Fragment>
                  );
                })}
              </TableBody>
            </Table>
            {totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t text-sm text-muted-foreground">
                <span>
                  {(currentPage - 1) * SERVER_PAGE_SIZE + 1}–{Math.min(currentPage * SERVER_PAGE_SIZE, serverTotalCount)} di {serverTotalCount} aziende
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="px-2 tabular-nums">{currentPage} / {totalPages}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={currentPage === totalPages}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        </>
      )}
      {deletionTarget && <CompanyDeleteDialog key={deletionTarget.id} companyId={deletionTarget.id} companyName={deletionTarget.name} open onOpenChange={open => { if (!open) setDeletionTarget(null); }} onDelete={deleteSelectedCompany} />}
    </div>
  );
}
