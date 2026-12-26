import { useViewPreference } from "@/hooks/useViewPreference";
import { readSelection, saveSelection } from "@/hooks/useMarketingSelection";
import { AgendaRichiami } from "@/components/opportunities/AgendaRichiami";
import { STATUS_OPTIONS } from "@/types/opportunities";
import { enrichCommercialOpportunities } from "@/lib/commercial/api";
import { useCommercialCapabilities } from '@/hooks/useCommercialAccess';
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { useDebounce } from "@/hooks/useDebounce";
import { useURLFilters } from "@/hooks/useURLFilters";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import { Plus, Loader2, Target, Search, Filter, ArrowUpDown, LayoutGrid, List, Upload, MoreHorizontal, Settings2, Trash2, Pencil, Download, Check, X, Minimize2, Maximize2, AlertTriangle, RefreshCw } from "lucide-react";
import { CardCustomizeSheet } from "@/components/opportunities/CardCustomizeSheet";
import { useCardFieldPreferences, CardFieldPreferencesProvider } from "@/hooks/useCardFieldPreferences";
import type { FieldDefinition } from "@/hooks/useCardFieldPreferences";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PipelineSelector } from "@/components/opportunities/PipelineSelector";
import { OpportunityKanbanView } from "@/components/opportunities/OpportunityKanbanView";
import { OpportunityListView } from "@/components/opportunities/OpportunityListView";
import { OpportunityDialog } from "@/components/opportunities/OpportunityDialog";
import { OpportunityFiltersSheet, OpportunityFilters, EMPTY_FILTERS, countActiveFilters } from "@/components/opportunities/OpportunityFiltersSheet";
import { BulkEditSheet } from "@/components/opportunities/BulkEditSheet";
import {
  usePipelines, useCompanyStaff, useBulkDeleteOpportunities, enrichPage, filtroSoloMiei,
  useOpportunitySummary, useOpportunityList, useOpportunityTags, useOpportunitiesLive, idsOpportunita, MASSIMO_ELIMINAZIONE,
} from "@/hooks/useOpportunitiesData";
import { OpportunityDetailDialog } from "@/components/opportunities/OpportunityDetailDialog";
import { OpportunitaCestinoDialog } from "@/components/opportunities/OpportunitaCestinoDialog";
import { useContactCustomFields, useOpportunityCustomFields } from "@/hooks/useOpportunityDetailData";
import { anteprimaOpportunita, campiContattoImport, importaOpportunita } from "@/lib/marketing/importaOpportunita";
import { ImportazioniProgrammate } from "@/components/shared/import-wizard/ImportazioniProgrammate";
import { ImportWizard } from "@/components/shared/ImportWizard";
import { useImportaDaUrl } from "@/components/shared/import-wizard/useImportaDaUrl";
import type { ImportField } from "@/components/shared/CSVImportDialog";
import { exportToCSV } from "@/lib/csvExport";
import { messaggioEsportazioneNonRiuscita, registraEsportazioneCrm } from "@/lib/export/esportazioniCrm";
import {
  filterAndSortOpportunities,
  filtriPerServer, cambiaStatoFiltro, statiPreferiti,
  normalizeOpportunityUrlState,
  strisciaDallIndirizzo,
  resolveOpportunityPipelineId,
  sanitizeOpportunitySearchTerm,
} from "@/lib/marketingOpportunities";
import type { OpportunitySortDir, OpportunitySortField } from "@/lib/marketingOpportunities";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useIsAdminMarketing } from "@/hooks/useMarketingRoutePrefix";
import { usePermissions } from "@/hooks/usePermissions";
import { useEsportaClientiAuthorization } from "@/hooks/useEsportaClientiAuthorization";
import { OpportunityStatsStrip, type FiltroStrip } from "@/components/opportunities/OpportunityStatsStrip";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, TestataScheda } from "@/components/orders/TestataScheda";
import { formatCount } from "@/lib/formatters";
import { CercaConFiltri, GruppoFiltri, PannelloFiltri, PilloleFiltro, SceltaFiltro } from "@/components/mobile/FiltriMobile";
import { CreateListDialog } from "@/components/marketing/CreateListDialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useLossReasons } from "@/hooks/useLossReasons";
import { EsportaOpportunitaDialog, type SceltaDialog } from "@/components/opportunities/EsportaOpportunitaDialog";
import { accessoDettagli, celleAppuntamenti, celleNote, leggiAppuntamentiEsportazione, leggiNomiPersone, leggiNoteEsportazione, leggiPerBlocchi, perOpportunita, righeFoglioAppuntamenti, righeFoglioNote } from "@/lib/opportunita/dettagliEsportazione";
import { COLONNE_APPUNTAMENTI, COLONNE_NOTE, colonneConCampi, excelOpportunita, giornoItaliano, NOMI_DATA_PERIODO, NOMI_STATO, rigaOpportunita, scegliOpportunita, soloColonne } from "@/lib/opportunita/esportaOpportunita";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function MarketingOpportunities() {
  return (
    <CardFieldPreferencesProvider>
      <MarketingOpportunitiesContent />
    </CardFieldPreferencesProvider>
  );
}

const NESSUN_ID_PER_FASE: Record<string, string[]> = {};

const ORDINAMENTI = [
  { field: "created_at" as const, dir: "desc" as const, label: "Più recenti" },
  { field: "created_at" as const, dir: "asc" as const, label: "Meno recenti" },
  { field: "updated_at" as const, dir: "desc" as const, label: "Modificate da poco" },
  { field: "updated_at" as const, dir: "asc" as const, label: "Ferme da più tempo" },
  { field: "value" as const, dir: "desc" as const, label: "Valore più alto" },
  { field: "value" as const, dir: "asc" as const, label: "Valore più basso" },
  { field: "name" as const, dir: "asc" as const, label: "Nome A-Z" },
  { field: "name" as const, dir: "desc" as const, label: "Nome Z-A" },
];

const OPP_IMPORT_FIELDS: ImportField[] = [
  { key: "name", label: "Nome Opportunità", required: true },
  { key: "contact_first_name", label: "Contatto Nome", required: true },
  { key: "contact_last_name", label: "Contatto Cognome", required: false },
  { key: "contact_email", label: "Email Contatto", required: false, type: "email" },
  { key: "contact_phone", label: "Telefono Contatto", required: false },
  { key: "value", label: "Valore", required: false, type: "number" },
  { key: "source", label: "Fonte", required: false },
  { key: "tags", label: "Tag", required: false },
  { key: "notes", label: "Note", required: false },
];

function MarketingOpportunitiesContent() {
  const t = useT();
  const navigate = useNavigate();
  const isAdminContext = useIsAdminMarketing();
  const { effectiveCompany, user, role, viewAsUserId } = useAuth();
  const companyId = effectiveCompany?.id;
  // In «Vista come» la sessione resta del super admin: «i miei» e «vede solo i
  // propri» valgono per l'utente SIMULATO.
  const currentUserId = viewAsUserId ?? user?.id ?? null;
  const permissions = usePermissions();
  const pipelineSettingsPath = isAdminContext
    ? "/admin/impostazioni/sequenze"
    : "/azienda/impostazioni/sequenze";
  const canViewPipelineSettings = permissions.canViewSettingsCustomization
    && (!isAdminContext || role === "super_admin");
  // «Esporta Clienti»: l'export porta con sé nome, email e telefono dei
  // contatti. Gli amministratori ce l'hanno sempre; il database lo ricontrolla.
  const { data: pipelines = [], isLoading: loadingPipelines, error: pipelinesError, refetch: refetchPipelines } = usePipelines();

  const [preferredView, rememberView] = useViewPreference<"list" | "kanban">("opportunities.view", "kanban", ["list","kanban"]);
  const { params: urlFilters, setParam: setURLParam, setParams: setURLParams } = useURLFilters({
    selectedPipelineId: { key: "pipeline", defaultValue: "" },
    viewMode: { key: "view", defaultValue: preferredView as string },
    searchInput: { key: "q", defaultValue: "" },
    sortField: { key: "ordina", defaultValue: "created_at" },
    sortDir: { key: "dir", defaultValue: "desc" },
  });
  // I filtri erano già nell'indirizzo: mancava il ritorno dal menu, che va all'indirizzo
  // nudo (26/11/2026). La vista (kanban o elenco) non si ripristina: è una scelta a parte.
  useOperationalViewMemory("opportunita", ["q", "ordina", "dir"], { restoreView: false, nonRicordare: ["pipeline"] });

  const normalizedUrlState = useMemo(() => normalizeOpportunityUrlState({
    viewMode: urlFilters.viewMode,
    sortField: urlFilters.sortField,
    sortDir: urlFilters.sortDir,
    searchInput: urlFilters.searchInput,
  }), [urlFilters.searchInput, urlFilters.sortDir, urlFilters.sortField, urlFilters.viewMode]);
  const pipelineKey = companyId && user?.id && !viewAsUserId
    ? JSON.stringify(["opportunities-pipeline-v1", companyId, user.id]) : null;
  const selectedPipelineId = useMemo(
    () => resolveOpportunityPipelineId(urlFilters.selectedPipelineId || readSelection(pipelineKey) || "", pipelines),
    [pipelineKey, pipelines, urlFilters.selectedPipelineId]
  );
  useEffect(() => {
    if (!loadingPipelines && !pipelinesError && selectedPipelineId && selectedPipelineId === urlFilters.selectedPipelineId) {
      saveSelection(pipelineKey, selectedPipelineId);
    }
  }, [loadingPipelines, pipelinesError, selectedPipelineId, pipelineKey, urlFilters.selectedPipelineId]);
  const commercialAccess = useCommercialCapabilities(companyId, 'pipeline', selectedPipelineId ? [selectedPipelineId] : []);
  const scrittura = !permissions.isLoading && !permissions.loadError && !permissions.solaLettura && permissions.canEditMarketingOpportunities;
  const canEditOpportunities = scrittura && !!selectedPipelineId && commercialAccess.can(selectedPipelineId, 'edit');
  const canCreateOpportunities = scrittura && !!selectedPipelineId && commercialAccess.can(selectedPipelineId, 'create');
  const esporta = useEsportaClientiAuthorization();
  const canExportClients = permissions.canExportClients && esporta.opportunita && !!selectedPipelineId && commercialAccess.can(selectedPipelineId, 'export');
  const setSelectedPipelineId = useCallback((v: string | null) => {
    setURLParam("selectedPipelineId", v || "");
  }, [setURLParam]);
  const [dialogOpen, setDialogOpen] = useState(false);
  // Quick-add "+" dalla colonna kanban: fase pre-selezionata nel dialog.
  const [quickAddStageId, setQuickAddStageId] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [searchInput, setSearchInput] = useState(normalizedUrlState.searchInput);
  const searchQuery = useDebounce(searchInput, 350);
  const safeSearchQuery = useMemo(() => sanitizeOpportunitySearchTerm(searchQuery), [searchQuery]);
  const isMobile = useIsMobile();
  // Mobile: sempre la lista (fasi come pillole in alto, una riga per
  // opportunità). La kanban a colonne larghe si scorreva di lato con schede
  // da quattro righe: da telefono non si leggeva. Il desktop sceglie come prima.
  const viewMode = isMobile ? "list" : normalizedUrlState.viewMode;
  // Mobile: pannello dei filtri dal basso.
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const setViewMode = useCallback((v: "kanban" | "list") => { rememberView(v); setURLParam("viewMode", v); }, [rememberView, setURLParam]);
  const [filtersOpen, setFiltersOpen] = useState(false);

  // Sprint 2: seed filters from drill-down URL params (status, assigned_to, source)
  const [searchParamsRaw, setSearchParamsRaw] = useSearchParams();
  const preferenza = companyId && user?.id && !viewAsUserId ? `opp-stati:${companyId}:${user.id}` : null;
  const initialDrillRef = useRef<OpportunityFilters | null>(null);
  if (initialDrillRef.current === null) {
    const seeded: OpportunityFilters = { ...EMPTY_FILTERS };
    const VALID_STATUSES = new Set(["open", "won", "lost", "abandoned"]);
    const qpStatusRaw = searchParamsRaw.get("status");
    const qpStatus = qpStatusRaw && VALID_STATUSES.has(qpStatusRaw) ? qpStatusRaw : null;
    const qpAssigned = searchParamsRaw.get("assigned_to");
    const qpSource = searchParamsRaw.get("source");
    seeded.statuses = qpStatus ? [qpStatus] : statiPreferiti(preferenza);
    if (qpAssigned) seeded.assignedTo = qpAssigned;
    if (qpSource) seeded.source = qpSource;
    initialDrillRef.current = seeded;
  }
  const [filters, setFiltersState] = useState<OpportunityFilters>(initialDrillRef.current);
  const [previousKey, setPreviousKey] = useState(preferenza);
  if (previousKey !== preferenza) {
    setPreviousKey(preferenza);
    setFiltersState({ ...EMPTY_FILTERS, statuses: statiPreferiti(preferenza) });
  }
  const setFilters = (next: OpportunityFilters) => {
    const normalized = STATUS_OPTIONS.every(o => next.statuses.includes(o.value)) ? { ...next, statuses: [] } : next;
    setFiltersState(normalized);
    if (preferenza) {
      try { localStorage.setItem(preferenza, JSON.stringify(normalized.statuses)); } catch { /* Sessione privata */ }
    }
  };

  // Deep-link dalla scheda contatto: ?apri=<oppId> apre il dettaglio,
  // ?nuova_contatto=<contactId> apre la creazione col contatto gia' scelto.
  // Letti UNA volta al mount (il cleanup sotto li toglie subito dall'URL).
  const [apriOppId, setApriOppId] = useState<string | null>(() => searchParamsRaw.get("apri"));
  const [nuovaDaContattoId, setNuovaDaContattoId] = useState<string | null>(() => searchParamsRaw.get("nuova_contatto"));

  // Clean up drill-down URL params once filters are seeded (keep URL tidy)
  useEffect(() => {
    const keysToStrip = ["status", "assigned_to", "source", "opportunity_id", "apri", "nuova_contatto", "ferme"];
    if (keysToStrip.some((k) => searchParamsRaw.has(k))) {
      const next = new URLSearchParams(searchParamsRaw);
      keysToStrip.forEach((k) => next.delete(k));
      setSearchParamsRaw(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { data: staff = [] } = useCompanyStaff();
  const bulkDelete = useBulkDeleteOpportunities();
  const { activeFields, layout, setActiveFields, setLayout } = useCardFieldPreferences();
  const [cardCustomizeOpen, setCardCustomizeOpen] = useState(false);
  const queryClient = useQueryClient();
  const invalidPipelineNoticeRef = useRef<string | null>(null);

  // Sorting state
  const sortField = normalizedUrlState.sortField;
  const setSortField = useCallback((v: OpportunitySortField) => setURLParam("sortField", v), [setURLParam]);
  const sortDir = normalizedUrlState.sortDir;
  const setSortDir = useCallback((v: OpportunitySortDir) => setURLParam("sortDir", v), [setURLParam]);

  // List state
  const [createListOpen, setCreateListOpen] = useState(false);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);

  // Fetch saved lists for current pipeline
  const { data: savedLists = [] } = useQuery({
    queryKey: ["marketing-opportunity-lists", companyId, selectedPipelineId],
    staleTime: 30_000,
    queryFn: async ({ signal }) => {
      if (!companyId || !selectedPipelineId) return [];
      const { data, error } = await supabase
        .from("marketing_opportunity_lists")
        .select("id, name, filters")
        .eq("company_id", companyId)
        .eq("pipeline_id", selectedPipelineId)
        .order("created_at")
        .abortSignal(signal);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!companyId && !!selectedPipelineId,
  });

  const createListMutation = useMutation({
    mutationFn: async (listData: { name: string; description: string }) => {
      if (!companyId || !selectedPipelineId) throw new Error("Missing IDs");
      const { error } = await supabase.from("marketing_opportunity_lists").insert({
        company_id: companyId,
        pipeline_id: selectedPipelineId,
        name: listData.name,
        description: listData.description || "",
        filters: filters as any,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Elenco creato"));
      queryClient.invalidateQueries({ queryKey: ["marketing-opportunity-lists"] });
    },
    onError: () => toast.error(t("Errore nella creazione dell'elenco")),
  });

  const deleteListMutation = useMutation({
    mutationFn: async (listId: string) => {
      if (!companyId) throw new Error("Azienda non selezionata");
      const { error } = await supabase.from("marketing_opportunity_lists").delete().eq("id", listId).eq("company_id", companyId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Elenco eliminato"));
      setActiveListId(null);
      setFilters(EMPTY_FILTERS);
      queryClient.invalidateQueries({ queryKey: ["marketing-opportunity-lists"] });
    },
    onError: () => toast.error(t("Errore nell'eliminazione")),
  });
  const { data: oppCustomFields = [] } = useOpportunityCustomFields();
  const { data: contactCustomFields = [] } = useContactCustomFields();
  const customFieldDefs: FieldDefinition[] = useMemo(() =>
    oppCustomFields.map((f) => ({ key: `custom_${f.id}`, label: f.name, section: "opportunity" })),
    [oppCustomFields]
  );
  const oppImportFields = useMemo(() => {
    const customImportFields = oppCustomFields.map(f => ({
      key: `custom_${f.id}`,
      label: f.name,
      required: false,
      type: "text" as const,
    }));
    return [...OPP_IMPORT_FIELDS, ...customImportFields, ...campiContattoImport(contactCustomFields)];
  }, [oppCustomFields, contactCustomFields]);

  // Bulk selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [cestinoOpen, setCestinoOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [esportaAperto, setEsportaAperto] = useState(false);
  const { motivi: motiviPerdita } = useLossReasons();

  const handleSelect = useCallback((id: string, sel: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (sel) next.add(id); else next.delete(id);
      return next;
    });
  }, []);

  // Select-all per fase (checkbox nell'header della colonna kanban): aggiunge o
  // rimuove in blocco tutti gli id passati.
  const handleSelectMany = useCallback((ids: string[], sel: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (sel) ids.forEach((id) => next.add(id)); else ids.forEach((id) => next.delete(id));
      return next;
    });
  }, []);

  // Id per fase chiesti al database quando si spunta una colonna intera,
  // insieme ai filtri con cui sono stati chiesti.
  const [idsColonne, setIdsColonne] = useState<{ chiave: string; ids: Record<string, string[]> }>({ chiave: "", ids: {} });
  const [selezionoTutti, setSelezionoTutti] = useState(false);

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setIdsColonne({ chiave: "", ids: {} });
  }, []);

  // Fase scelta nelle schede in alto della lista su mobile (filtra sul database).
  const [mobileStageId, setMobileStageId] = useState<string | null>(null);

  const [pipelinePrecedente, setPipelinePrecedente] = useState(selectedPipelineId);
  if (pipelinePrecedente !== selectedPipelineId) {
    setPipelinePrecedente(selectedPipelineId);
    setActiveListId(null);
    setMobileStageId(null);
  }

  useEffect(() => {
    if (urlFilters.viewMode !== normalizedUrlState.viewMode) setURLParam("viewMode", normalizedUrlState.viewMode);
    if (urlFilters.sortField !== normalizedUrlState.sortField) setURLParam("sortField", normalizedUrlState.sortField);
    if (urlFilters.sortDir !== normalizedUrlState.sortDir) setURLParam("sortDir", normalizedUrlState.sortDir);
    if (urlFilters.searchInput !== normalizedUrlState.searchInput) setURLParam("searchInput", normalizedUrlState.searchInput);
  }, [normalizedUrlState, setURLParam, urlFilters.searchInput, urlFilters.sortDir, urlFilters.sortField, urlFilters.viewMode]);

  useEffect(() => {
    if (!loadingPipelines && selectedPipelineId && selectedPipelineId !== urlFilters.selectedPipelineId) {
      const requestedPipelineId = (urlFilters.selectedPipelineId || "").trim();
      if (requestedPipelineId && invalidPipelineNoticeRef.current !== requestedPipelineId) {
        invalidPipelineNoticeRef.current = requestedPipelineId;
        toast.warning(t("Pipeline non trovata: ho aperto la prima pipeline disponibile."));
      }
      setURLParam("selectedPipelineId", selectedPipelineId);
    }
  }, [loadingPipelines, selectedPipelineId, setURLParam, urlFilters.selectedPipelineId]);

  const [ultimaRicercaUrl, setUltimaRicercaUrl] = useState(normalizedUrlState.searchInput);
  if (ultimaRicercaUrl !== normalizedUrlState.searchInput) {
    setUltimaRicercaUrl(normalizedUrlState.searchInput);
    setSearchInput(normalizedUrlState.searchInput);
  }

  useEffect(() => {
    if (safeSearchQuery !== normalizedUrlState.searchInput) {
      setURLParam("searchInput", safeSearchQuery);
    }
  }, [normalizedUrlState.searchInput, safeSearchQuery, setURLParam]);

  const selectedPipeline = useMemo(
    () => pipelines.find((p: any) => p.id === selectedPipelineId),
    [pipelines, selectedPipelineId]
  );
  const stages = useMemo(() => selectedPipeline?.marketing_pipeline_stages || [], [selectedPipeline]);
  // Come il pulsante «Importa»: senza una pipeline con le sue fasi non si apre.
  const apriImportazione = useCallback(() => setImportOpen(true), []);
  // La pipeline scelta arriva un giro dopo le pipeline: prima di allora non si decide.
  const pipelinePronta = !loadingPipelines && (pipelines.length === 0 || !!selectedPipeline);
  useImportaDaUrl(!permissions.isLoading && !!companyId && pipelinePronta, canCreateOpportunities && stages.length > 0, apriImportazione);
  // Filtro azionabile della strip: "Da fare" (prossime azioni scadute) o
  // "In stallo" (ferme oltre la soglia della fase). Un click sul KPI.
  const [filtroStrip, setFiltroStrip] = useState<FiltroStrip>(() => strisciaDallIndirizzo(searchParamsRaw));

  // Filtri, ricerca, «I miei deal» e striscia nella forma del database: li
  // applica lui, su tutte le opportunità della pipeline.
  const filtriServer = useMemo(() => filtriPerServer({
    searchQuery: safeSearchQuery,
    filters,
    onlyMine,
    currentUserId,
    visibiliA: permissions.onlyAssigned ? currentUserId : null,
    striscia: filtroStrip,
  }), [safeSearchQuery, filters, onlyMine, currentUserId, permissions.onlyAssigned, filtroStrip]);

  // Cambiati i filtri (o la pipeline), gli id di colonna chiesti prima non
  // valgono più.
  const chiaveIdsColonne = `${selectedPipelineId}|${JSON.stringify(filtriServer)}`;
  const idsPerFase = idsColonne.chiave === chiaveIdsColonne ? idsColonne.ids : NESSUN_ID_PER_FASE;

  const {
    data: riepilogo,
    error: riepilogoError,
    isFetching: aggiornoRiepilogo,
  } = useOpportunitySummary(selectedPipelineId, filtriServer);

  // Lead nuovi e schede spostate da altri compaiono da soli, senza F5.
  useOpportunitiesLive(selectedPipelineId);

  const lista = useOpportunityList({
    pipelineId: selectedPipelineId,
    stageId: isMobile ? mobileStageId : null,
    filtri: filtriServer,
    sortField,
    sortDir,
    enabled: viewMode === "list",
  });

  // I contatori ignorano soltanto la selezione degli stati. A parità di filtri
  // React Query riutilizza la stessa richiesta della bacheca.
  const senzaStati = { ...filtriServer };
  delete senzaStati.stati;
  const { data: conteggi } = useOpportunitySummary(selectedPipelineId, senzaStati);
  const totaleStati = filtroStrip === "stallo" ? conteggi?.in_stallo
    : filtroStrip === "azioni_scadute" ? conteggi?.azioni_scadute : conteggi?.totale;
  const contatori = conteggi && filtroStrip
    ? { ...conteggi, totale: totaleStati ?? 0, aperte: totaleStati ?? 0, vinte: 0, perse: 0, abbandonate: 0 }
    : conteggi;
  const chiaveSelezione = JSON.stringify([chiaveIdsColonne, mobileStageId]);
  const [ultimaSelezione, setUltimaSelezione] = useState(chiaveSelezione);
  if (ultimaSelezione !== chiaveSelezione) {
    setUltimaSelezione(chiaveSelezione);
    clearSelection();
  }
  const totaleFiltrate = riepilogo?.totale ?? 0;
  // Nella lista su mobile, con una fase scelta in alto, «tutte» sono quelle
  // della fase.
  const faseLista = viewMode === "list" && isMobile ? mobileStageId : null;
  const totaleSelezionabile = faseLista ? (riepilogo?.per_fase[faseLista]?.n ?? 0) : totaleFiltrate;

  const { fetchNextPage: paginaSuccessivaLista } = lista;
  const caricaAltreLista = useCallback(() => { paginaSuccessivaLista(); }, [paginaSuccessivaLista]);

  const riprovaCaricamento = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
  }, [queryClient]);

  // Fetch dedicato per il deep-link ?apri=: l'opportunità potrebbe non stare
  // nelle pagine già caricate della lista paginata, quindi niente find sull'array.
  const { data: oppDaAprire, isError: erroreLink, isSuccess: linkLetto, refetch: riprovaLink } = useQuery({
    queryKey: [...queryKeys.opportunities.deepLink(companyId, apriOppId), user?.id, role, viewAsUserId],
    enabled: !!apriOppId && !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .select("*, marketing_contacts(id, first_name, last_name, email, phone, city, address, province, region, postal_code, source, company_name, tags, last_activity_at, created_at)")
        .eq("id", apriOppId!)
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const [arricchita] = await enrichPage([data], companyId!);
      return arricchita ?? null;
    },
  });

  // Le etichette della pipeline servono solo al pannello Filtri: si chiedono
  // quando lo si apre.
  const { data: availableTags = [] } = useOpportunityTags(selectedPipelineId, filtersOpen);

  const applyOpportunityFiltersAndSort = useCallback((source: any[]) => {
    return filterAndSortOpportunities({
      opportunities: source,
      searchQuery: safeSearchQuery,
      filters,
      onlyMine,
      currentUserId,
      sortField,
      sortDir,
    });
  }, [safeSearchQuery, filters, sortField, sortDir, onlyMine, currentUserId]);

  /** «Seleziona tutti»: gli id di TUTTE le opportunità filtrate, dal database. */
  const selezionaTutti = useCallback(async () => {
    if (!selectedPipelineId) return;
    setSelezionoTutti(true);
    try {
      const ids = await idsOpportunita(selectedPipelineId, filtriServer, faseLista);
      setSelectedIds(new Set(ids));
    } catch {
      toast.error(t("Non sono riuscito a selezionarle tutte: riprova tra qualche secondo."));
    } finally {
      setSelezionoTutti(false);
    }
  }, [selectedPipelineId, filtriServer, faseLista]);

  /** Spunta (o togli) un'intera colonna, anche le schede non ancora caricate. */
  const selezionaFase = useCallback(async (stageId: string, sel: boolean) => {
    if (!selectedPipelineId) return;
    try {
      // Per spuntare si chiede sempre la lista aggiornata; per togliere basta
      // quella già avuta.
      const ids = !sel && idsPerFase[stageId]
        ? idsPerFase[stageId]
        : await idsOpportunita(selectedPipelineId, filtriServer, stageId);
      setIdsColonne((prec) => ({
        chiave: chiaveIdsColonne,
        ids: { ...(prec.chiave === chiaveIdsColonne ? prec.ids : {}), [stageId]: ids },
      }));
      handleSelectMany(ids, sel);
    } catch {
      toast.error(t("Non sono riuscito a selezionare la colonna: riprova tra qualche secondo."));
    }
  }, [selectedPipelineId, filtriServer, idsPerFase, chiaveIdsColonne, handleSelectMany]);

  const fetchAllOpportunitiesForExport = useCallback(async (tuttePipeline = false) => {
    if (!companyId || (!selectedPipelineId && !tuttePipeline)) return [];
    const pageSize = 1000;
    let from = 0;
    let allRows: any[] = [];

    for (;;) {
      let query = supabase
        .from("marketing_opportunities")
        .select("*, marketing_contacts(id, first_name, last_name, email, phone, city, address, province, region, postal_code, source, company_name, tags)")
        .eq("company_id", companyId)
        // Coerente con la lista: mai esportare righe soft-deleted.
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .range(from, from + pageSize - 1);
      if (!tuttePipeline) query = query.eq("pipeline_id", selectedPipelineId);

      // «Vede solo i propri»: venditore, call center o follower (come la pagina).
      if (permissions.onlyAssigned && currentUserId) {
        query = query.or(filtroSoloMiei(currentUserId));
      }

      const { data, error } = await query;
      if (error) throw error;
      allRows = allRows.concat(data || []);
      if (!data || data.length < pageSize) break;
      from += pageSize;
    }

    if (filtroStrip || faseLista) {
      const ids = new Set<string>();
      for (const id of new Set<string>(allRows.map(row => row.pipeline_id).filter(Boolean))) {
        for (const item of await idsOpportunita(id, filtriServer, tuttePipeline ? null : faseLista)) ids.add(item);
      }
      allRows = allRows.filter(row => ids.has(row.id));
    }
    const authorized=await enrichCommercialOpportunities(allRows,companyId);
    return applyOpportunityFiltersAndSort(authorized.filter(row=>row.commercial_access?.export!==false));
  }, [companyId, selectedPipelineId, permissions.onlyAssigned, currentUserId, applyOpportunityFiltersAndSort, filtroStrip, faseLista, filtriServer]);

  const handleExportOpportunities = useCallback(async (scelta: SceltaDialog) => {
    if (!canExportClients || !companyId) return;
    if (!selectedPipelineId) {
      toast.error(t("Seleziona una pipeline prima di esportare"));
      return;
    }
    setIsExporting(true);
    try {
      // le opportunità della pagina (ricerca e filtri compresi), poi le fasi e gli stati scelti
      const exportRows = scegliOpportunita(await fetchAllOpportunitiesForExport(scelta.tuttePipeline), { fasi: scelta.fasi, stati: scelta.stati, periodo: scelta.periodo });
      if (!exportRows.length) {
        toast.info(t("Nessuna opportunità con le scelte fatte."));
        return;
      }
      // con tutte le pipeline: le fasi di tutte, con il nome della pipeline davanti nei fogli
      const pipelineInUso = scelta.tuttePipeline ? pipelines : pipelines.filter((pp: any) => pp.id === selectedPipelineId);
      const tutteLeFasi = pipelineInUso.flatMap((pp: any) => (pp.marketing_pipeline_stages ?? []).map((st: any) => ({ id: st.id as string, name: st.name as string, pipeline: pp.name as string })));
      const fasi = Object.fromEntries((tutteLeFasi.length ? tutteLeFasi : stages).map((s: any) => [s.id, s.name]));
      const pipelineDellaFase = Object.fromEntries(tutteLeFasi.map((s) => [s.id, s.pipeline]));
      const venditori = Object.fromEntries(staff.map((s: any) => [s.id, s.name]));

      // Campi personalizzati, a blocchi per i limiti di IN().
      const { data: cfDefs, error: erroreCampi } = await supabase
        .from("marketing_custom_fields")
        .select("id, name")
        .eq("company_id", companyId!)
        .eq("object_type", "opportunity")
        .is("deleted_at", null)
        .order("position");
      if (erroreCampi) throw erroreCampi;
      const campi = (cfDefs ?? []) as Array<{ id: string; name: string }>;
      const valoriCampi: Record<string, Record<string, string>> = {};
      if (campi.length > 0) {
        const vals = await leggiPerBlocchi<{ opportunity_id: string; field_id: string; value: string | null }>(
          "marketing_opportunity_field_values", "id, opportunity_id, field_id, value", "opportunity_id", exportRows.map((o: any) => o.id),
        );
        for (const v of vals) {
          if (!valoriCampi[v.opportunity_id]) valoriCampi[v.opportunity_id] = {};
          if (v.value) valoriCampi[v.opportunity_id][v.field_id] = v.value;
        }
      }

      // Note e appuntamenti solo se chiesti: sono le letture più pesanti.
      const noteDi = scelta.note ? perOpportunita(await leggiNoteEsportazione(companyId, exportRows), exportRows) : null;
      const appuntamentiDi = scelta.appuntamenti ? perOpportunita(await leggiAppuntamentiEsportazione(companyId, exportRows), exportRows) : null;
      const oggi = giornoItaliano(new Date().toISOString());
      const perExcel = scelta.formato === "xlsx";
      const persone = await leggiNomiPersone([
        ...Object.values(noteDi ?? {}).flat().map((n) => n.created_by),
        ...Object.values(appuntamentiDi ?? {}).flat().map((a) => a.assigned_to),
      ], venditori);
      const { parzialeNote, parzialeAppuntamenti } = accessoDettagli(permissions);
      const conAvviso = (parziale: boolean) => (c: { key: string; label: string }) => (parziale ? { ...c, label: `${c.label} (solo visibili a te)` } : c);

      const ctx = { fasi, pipelineDellaFase, venditori, motivi: motiviPerdita, campi, valoriCampi };
      const righe = exportRows.map((o: any) => ({
        faseId: (o.stage_id as string | null) ?? null,
        riga: {
          ...rigaOpportunita(o, ctx),
          ...(noteDi ? celleNote(noteDi[o.id], persone, perExcel) : {}),
          ...(appuntamentiDi ? celleAppuntamenti(appuntamentiDi[o.id], oggi, perExcel) : {}),
        },
      }));
      // colonne scelte: «cf» vuol dire tutti i campi personalizzati
      const scelte = scelta.colonne.size ? new Set([...scelta.colonne, ...(scelta.colonne.has("cf") ? campi.map((c) => `cf_${c.id}`) : [])]) : null;
      const colonne = [
        ...soloColonne(colonneConCampi(campi).filter((c) => c.key !== "pipeline" || scelta.tuttePipeline), scelte),
        ...(noteDi ? COLONNE_NOTE.map(conAvviso(parzialeNote)) : []),
        ...(appuntamentiDi ? COLONNE_APPUNTAMENTI.map(conAvviso(parzialeAppuntamenti)) : []),
      ];
      const today = new Date().toISOString().slice(0, 10);
      const nomiFasi = scelta.fasi.size ? stages.filter((s: any) => scelta.fasi.has(s.id)).map((s: any) => s.name) : [];
      // Prima il registro, poi il file: senza registrazione non parte.
      await registraEsportazioneCrm({
        companyId,
        oggetto: "opportunita",
        formato: scelta.formato,
        righe: righe.length,
        filtri: {
          pipeline: scelta.tuttePipeline ? "tutte" : selectedPipeline?.name ?? selectedPipelineId,
          periodo: scelta.periodo ? `${scelta.periodo.da || "…"} – ${scelta.periodo.a || "…"} (${NOMI_DATA_PERIODO[scelta.periodo.data]})` : undefined,
          colonne: scelta.colonne.size ? `${colonne.length} scelte` : undefined,
          // nel registro si vede che sono uscite anche note e appuntamenti
          note: scelta.note || undefined,
          appuntamenti: scelta.appuntamenti || undefined,
          ricerca: safeSearchQuery,
          filtri: filters,
          // solo se scelti: senza, sono tutte le fasi e tutti gli stati
          fasi: nomiFasi.length ? nomiFasi.join(", ") : undefined,
          stati: scelta.stati.size ? [...scelta.stati].map((x) => NOMI_STATO[x] ?? x).join(", ") : undefined,
          solo_mie: onlyMine,
          perimetro: permissions.onlyAssigned ? "solo i propri" : "tutta l'azienda",
        },
      });
      const parteNome = nomiFasi.length === 1 ? `_${nomiFasi[0].toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-")}` : "";
      if (scelta.formato === "xlsx") {
        const fogli = scelta.tuttePipeline ? tutteLeFasi.map((s) => ({ id: s.id, nome: `${s.pipeline} · ${s.name}` })) : stages.map((s: any) => ({ id: s.id, nome: s.name }));
        const intestate = exportRows.map((o: any) => ({
          id: o.id as string, name: o.name as string | null,
          contatto: [o.marketing_contacts?.first_name, o.marketing_contacts?.last_name].filter(Boolean).join(" "),
          telefono: (o.marketing_contacts?.phone as string | null) ?? "",
        }));
        const blob = await excelOpportunita(righe, colonne, fogli, {
          note: noteDi ? righeFoglioNote(noteDi, intestate, persone) : undefined,
          appuntamenti: appuntamentiDi ? righeFoglioAppuntamenti(appuntamentiDi, intestate, persone) : undefined,
          parzialeNote,
          parzialeAppuntamenti,
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `opportunita${parteNome}_${today}.xlsx`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 30_000);
      } else {
        exportToCSV(righe.map((r) => r.riga), colonne, `opportunita${parteNome}_${today}.csv`);
      }
      toast.success(permissions.onlyAssigned ? t("{n} opportunità esportate tra quelle assegnate a te", { n: righe.length }) : t("{n} opportunità esportate", { n: righe.length }));
      setEsportaAperto(false);
    } catch (err) {
      toast.error(messaggioEsportazioneNonRiuscita(err));
    } finally {
      setIsExporting(false);
    }
  }, [canExportClients, fetchAllOpportunitiesForExport, selectedPipelineId, selectedPipeline, safeSearchQuery, filters, onlyMine, stages, staff, permissions.onlyAssigned, companyId, motiviPerdita, pipelines]);

  const azzera = () => {
    setFilters(EMPTY_FILTERS);
    setOnlyMine(false);
    setFiltroStrip(null);
    setActiveListId(null);
    setMobileStageId(null);
    setSearchInput("");
  };
  const cambiaStati = (key: string) => {
    setActiveListId(null);
    setFilters({ ...filters, statuses: cambiaStatoFiltro(filters.statuses, key) });
  };
  const activeFilterCount = countActiveFilters(filters);
  // Mobile: il numero sul bottone dei filtri (Miei, Da fare/In stallo, filtri avanzati o elenco).
  const filtriMobileAttivi = (onlyMine ? 1 : 0) + (filtroStrip ? 1 : 0) + activeFilterCount;
  // Solo lo stato scelto: da computer basta la striscia, la riga delle etichette sparisce.
  const soloStato = !onlyMine && !filtroStrip && !searchInput && !faseLista
    && activeFilterCount === countActiveFilters({ ...EMPTY_FILTERS, statuses: filters.statuses });
  // Telefono: «solo le aperte» è la partenza di tutti e non si ripete; ogni altra scelta sì, con come toglierla.
  const filtriDaDire = onlyMine || !!filtroStrip || !!searchInput || activeFilterCount !== countActiveFilters({ ...EMPTY_FILTERS, statuses: filters.statuses })
    || (filters.statuses.length > 0 && filters.statuses.join() !== "open");
  const ordineAttuale = `${sortField}:${sortDir}`;

  const contestoImportOpp = companyId && selectedPipelineId && stages.length > 0
    ? {
        db: supabase,
        companyId,
        pipelineId: selectedPipelineId,
        faseId: [...stages].sort((x: { position: number }, y: { position: number }) => x.position - y.position)[0].id as string,
        customKeys: oppCustomFields.map((f) => `custom_${f.id}`),
        nomeCampoContatto: (id: string) => contactCustomFields.find((f) => f.id === id)?.name ?? "personalizzato",
      }
    : null;

  if (importOpen) {
    return (
      <ImportWizard
        open={importOpen}
        onClose={() => setImportOpen(false)}
        defaultObjectType="opportunities"
        destinazione={selectedPipeline ? `Nella pipeline «${selectedPipeline.name}», prima fase` : undefined}
        contactFields={[]}
        opportunityFields={oppImportFields}
        onImportContacts={async () => ({ success: 0, errors: [] })}
        conOpzioni
        companyId={companyId}
        onAnnullata={() => queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all })}
        onAnteprima={contestoImportOpp ? (rows) => anteprimaOpportunita(contestoImportOpp, rows) : undefined}
        onImportOpportunities={async (rows, opzioni) => {
          if (!contestoImportOpp) {
            return { success: 0, errors: ["Seleziona una pipeline con almeno una fase"] };
          }
          if (!canEditOpportunities) {
            return { success: 0, errors: ["Non hai i permessi per importare opportunità"] };
          }
          return importaOpportunita(contestoImportOpp, rows, opzioni);
        }}
      />
    );
  }

  if (loadingPipelines) {
    return (
      <div className="flex min-h-[420px] flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-700">
              <Loader2 className="h-4 w-4 animate-spin text-orange-500" />
              {t("Caricamento opportunità...")}
            </div>
            <p className="mt-1 text-xs text-slate-500">{t("Sto preparando pipeline, fasi e dati commerciali.")}</p>
          </div>
          <Skeleton className="h-9 w-36 rounded-xl" />
        </div>
        <div className="grid gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="h-20 rounded-2xl" />
          ))}
        </div>
        <div className="grid flex-1 gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }).map((_, index) => (
            <div key={index} className="rounded-2xl border border-slate-100 bg-slate-50/70 p-3">
              <Skeleton className="mb-3 h-5 w-28 rounded-lg" />
              <div className="space-y-3">
                <Skeleton className="h-28 rounded-2xl bg-white" />
                <Skeleton className="h-28 rounded-2xl bg-white" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (pipelinesError) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-red-100 bg-red-50/60 p-6 text-center">
        <div className="max-w-md space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-red-600 shadow-sm">
            <AlertTriangle className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-slate-950">{t("Opportunità non caricate")}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {t("Non sono riuscito a caricare le pipeline commerciali. Riprova: se la rete è lenta evitiamo un caricamento infinito.")}
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => refetchPipelines()}>
            <RefreshCw className="mr-2 h-4 w-4" />
            {t("Riprova")}
          </Button>
        </div>
      </div>
    );
  }

  if (pipelines.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-4">
        <Target className="h-16 w-16 text-muted-foreground/40" />
        <h1 className="text-2xl font-bold">{t("Opportunità")}</h1>
        <p className="text-muted-foreground max-w-md">
          {canViewPipelineSettings
            ? t("Per iniziare, crea una pipeline e le sue fasi nelle impostazioni.")
            : t("Non ci sono pipeline disponibili. Chiedi a un amministratore di configurarle o verificare il tuo accesso.")}
        </p>
        {canViewPipelineSettings && (
          <Button variant="outline" onClick={() => navigate(pipelineSettingsPath)}>
            {t("Vai alle Impostazioni")}
          </Button>
        )}
      </div>
    );
  }

  return (
    // Su desktop la pagina è alta quanto lo schermo, meno la barra in alto
    // (56px), i margini del contenuto (2×24) e la riga «Powered by» sotto
    // (33): le colonne riempiono lo spazio che resta e scorrono dentro di sé.
    // Prima avevano un'altezza fissa calcolata a occhio e, con striscia e
    // barre sopra, finivano sotto il bordo: si scorreva la pagina E la colonna.
    <div className="flex flex-col h-full min-h-0 gap-3 max-md:h-auto md:h-[calc(100vh-137px)] md:pb-0">
      <div className="shrink-0 empty:hidden">
        <ImportazioniProgrammate companyId={companyId} oggetto="opportunita" onAnnullata={() => queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all })} />
      </div>
      {isMobile && (
        <TestataScheda titolo={t("Opportunità")} icona={Target}
          azioni={<>
            {canEditOpportunities && <Button variant="outline" onClick={() => setCestinoOpen(true)}><Trash2 />{t("Cestino")}</Button>}
            {canViewPipelineSettings && <Button variant="outline" onClick={() => navigate(pipelineSettingsPath)}><Settings2 />{t("Impostazioni pipeline")}</Button>}
          </>}
          nuovo={{ etichetta: t("Aggiungi opportunità"), disabled: stages.length === 0 || !canCreateOpportunities, onClick: () => setDialogOpen(true) }} />
      )}
      {isMobile && pipelines.length > 1 && <PipelineSelector pipelines={pipelines} value={selectedPipelineId} onChange={setSelectedPipelineId} />}
      {!isMobile && <div className="flex shrink-0 flex-nowrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-orange-50/50 p-3 shadow-sm sm:flex-wrap sm:gap-3 max-md:rounded-none max-md:border-0 max-md:bg-none max-md:p-0 max-md:shadow-none">
        <div className="flex min-w-0 items-center gap-2 max-md:flex-1">
          {/* Titolo da computer come nelle altre schede (20px); sotto i 1024px lo dicono le pillole. */}
          <h1 className="min-w-0 shrink-0 text-xl font-bold leading-tight tracking-tight text-slate-900 max-lg:sr-only">{t("Opportunità")}</h1>
          <PipelineSelector pipelines={pipelines} value={selectedPipelineId} onChange={setSelectedPipelineId} />
          {canViewPipelineSettings && (
            <Button variant="ghost" size="icon" className="hidden size-8 shrink-0 md:inline-flex" aria-label={t("Impostazioni pipeline")} title={t("Gestisci pipeline e fasi")} onClick={() => navigate(pipelineSettingsPath)}>
              <Settings2 className="h-4 w-4" />
            </Button>
          )}
          {/* Il totale viene dal database: tutte le opportunità che passano i
              filtri, non solo quelle caricate nelle colonne. */}
          <Badge className="hidden h-6 shrink-0 gap-1 bg-orange-100 md:inline-flex px-2 text-xs tabular-nums text-orange-700 hover:bg-orange-100">
            {riepilogo && totaleStati != null ? t("{n} di {totale}", { n: formatCount(totaleFiltrate), totale: formatCount(totaleStati) }) : <Loader2 className="h-3 w-3 animate-spin" />}
            {/* Tablet e fino a 1280: solo il numero, così la testata sta su una
                riga (a 1024 con le etichette andava a capo). */}
            <span className="hidden xl:inline">{t("opportunità")}</span>
            {aggiornoRiepilogo && riepilogo && <Loader2 className="h-3 w-3 animate-spin opacity-60" aria-label={t("Aggiorno i conteggi")} />}
          </Badge>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button aria-label={t("Vista griglia")} aria-pressed={viewMode === "kanban"} variant={viewMode === "kanban" ? "secondary" : "ghost"} size="icon" className="hidden md:inline-flex h-8 w-8" onClick={() => setViewMode("kanban")}>
                <LayoutGrid className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("Vista griglia")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button aria-label={t("Vista lista")} aria-pressed={viewMode === "list"} variant={viewMode === "list" ? "secondary" : "ghost"} size="icon" className="hidden md:inline-flex h-8 w-8" onClick={() => setViewMode("list")}>
                <List className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("Vista lista")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                aria-label={layout === "mini" ? t("Vista estesa") : t("Vista compatta")}
                aria-pressed={layout === "mini"}
                variant={layout === "mini" ? "secondary" : "ghost"}
                size="icon"
                className="hidden lg:inline-flex h-8 w-8"
                onClick={() => setLayout(layout === "mini" ? "default" : "mini")}
              >
                {layout === "mini" ? <Maximize2 className="h-4 w-4" /> : <Minimize2 className="h-4 w-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{layout === "mini" ? t("Vista estesa") : t("Vista compatta")}</TooltipContent>
          </Tooltip>
          <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "hidden md:inline-flex max-xl:w-8 max-xl:px-0")} onClick={() => setImportOpen(true)} disabled={stages.length === 0 || !canCreateOpportunities} aria-label={t("Importa")}>
            <Upload /> <span className="max-xl:hidden">{t("Importa")}</span>
          </Button>
          <Button size="sm" className={cn(BOTTONE_NUOVO, "shrink-0 max-md:h-11 max-md:gap-1.5 max-md:text-sm")} onClick={() => setDialogOpen(true)} disabled={stages.length === 0 || !canCreateOpportunities} aria-label={isMobile ? t("Nuova opportunità") : t("Aggiungi opportunità")}>
            <Plus className="size-4 md:size-3.5" aria-hidden="true" />
            <span className="md:hidden">{t("Nuova")}</span>
            <span className="hidden md:inline xl:hidden">{t("Aggiungi")}</span>
            <span className="hidden xl:inline">{t("Aggiungi opportunità")}</span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              {/* Mobile no: importa, vista, campi, cestino e impostazioni sono da scrivania. */}
              <Button variant="ghost" size="icon" className="hidden size-8 md:inline-flex" aria-label={t("Altre azioni")}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem className="md:hidden" onClick={() => setImportOpen(true)} disabled={stages.length === 0 || !canCreateOpportunities}>
                <Upload className="mr-2 h-4 w-4" /> {t("Importa CSV")}
              </DropdownMenuItem>
              <DropdownMenuItem className="md:hidden" onClick={() => setViewMode(viewMode === "kanban" ? "list" : "kanban")}>
                {viewMode === "kanban" ? <List className="mr-2 h-4 w-4" /> : <LayoutGrid className="mr-2 h-4 w-4" />}
                {viewMode === "kanban" ? t("Vista lista") : t("Vista Kanban")}
              </DropdownMenuItem>
              <DropdownMenuItem className="md:hidden" onClick={() => setCardCustomizeOpen(true)}>
                <Settings2 className="mr-2 h-4 w-4" /> {t("Gestisci campi")}
              </DropdownMenuItem>
              {/* Niente export su telefono, né senza «Esporta Clienti». */}
              {!isMobile && canExportClients && (
                <DropdownMenuItem onClick={() => setEsportaAperto(true)} disabled={isExporting}>
                  {isExporting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />} {t("Esporta (Excel o CSV)")}
                </DropdownMenuItem>
              )}
              {canEditOpportunities && (
                <DropdownMenuItem onClick={() => setCestinoOpen(true)}>
                  <Trash2 className="mr-2 h-4 w-4" /> {t("Cestino")}
                </DropdownMenuItem>
              )}
              {canViewPipelineSettings && <DropdownMenuItem onClick={() => navigate(pipelineSettingsPath)}>{t("Impostazioni pipeline")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>}
      <div className="shrink-0 space-y-1">
        {!isMobile && <OpportunityStatsStrip riepilogo={contatori} filtroAttivo={filtroStrip} onFiltro={setFiltroStrip}
          stati={filters.statuses} onStato={cambiaStati} />}
        <div className={cn("flex items-center gap-2 overflow-x-auto whitespace-nowrap text-xs max-md:text-[13px] max-md:[&>button]:min-h-11", !filtriDaDire && "max-md:hidden")}>
          {riepilogo && totaleStati != null && <span className="md:hidden">{t("{n} di {totale}", { n: formatCount(totaleFiltrate), totale: formatCount(totaleStati) })}</span>}
          {STATUS_OPTIONS.filter(o => filters.statuses.includes(o.value)).map(o => (
            // Da computer lo stato scelto è già acceso nella striscia qui sopra.
            <button type="button" className="rounded-full bg-primary/10 px-2 py-1 text-primary md:hidden" key={o.value}
              onClick={() => cambiaStati(o.value)}>{t(o.label)} ×</button>
          ))}
          {(["assignedTo", "callCenterId", "followerId", "source", "dateFrom", "dateTo", "valueMin", "valueMax"] as const).map(key => {
            if (!filters[key]) return null;
            const label = { assignedTo: "Venditore", callCenterId: "Call center", followerId: "Follower", source: "Fonte", dateFrom: "Dal", dateTo: "Al", valueMin: "Min €", valueMax: "Max €" }[key];
            const value = staff.find((person: { id: string }) => person.id === filters[key])?.name ?? filters[key];
            return <button type="button" className="rounded-full bg-muted px-2 py-1" key={key}
              onClick={() => { setActiveListId(null); setFilters({ ...filters, [key]: "" }); }}>{t(label)} {value} ×</button>;
          })}
          {filters.tags.map(tag => <button key={tag} type="button" onClick={() => {
            setActiveListId(null); setFilters({ ...filters, tags: filters.tags.filter(x => x !== tag) });
          }}>{tag} ×</button>)}
          {onlyMine && <button type="button" onClick={() => setOnlyMine(false)}>{t("Miei")} ×</button>}
          {filtroStrip && <button type="button" onClick={() => setFiltroStrip(null)}>{t(filtroStrip === "stallo" ? "In stallo" : "Da fare")} ×</button>}
          {(filtriMobileAttivi > 0 || searchInput || faseLista) && <button type="button" className={cn("text-primary underline", soloStato && "md:hidden")} onClick={azzera}>{t("Azzera filtri")}</button>}
        </div>
      </div>
      {riepilogoError && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4" />
            <span>{t("Caricamento opportunità interrotto: puoi riprovare senza ricaricare tutta la pagina.")}</span>
          </div>
          <Button type="button" size="sm" variant="outline" className="h-8 border-amber-200 bg-white text-amber-900 hover:bg-amber-100" onClick={riprovaCaricamento}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
            {t("Riprova")}
          </Button>
        </div>
      )}

      {/* Una barra sola: a sinistra gli elenchi salvati, a destra ricerca,
          «Tutti/Miei», filtri, ordinamento e campi. Prima erano due riquadri
          uno sotto l'altro, e la ricerca da sola occupava una riga intera:
          tutto spazio tolto alle colonne. Su mobile va su due righe. */}
      <div className="flex shrink-0 items-center gap-2 md:hidden">
        <CercaConFiltri
          className="min-w-0 flex-1"
          valore={searchInput}
          onCambia={setSearchInput}
          segnaposto={t("Cerca nome, telefono, email")}
          filtriAttivi={filtriDaDire ? filtriMobileAttivi : 0}
          onApriFiltri={() => setFiltriMobileAperti(true)}
        />
        {isMobile && <AgendaRichiami apri={setApriOppId} className="h-11 gap-1 px-2.5" classeTesto="sr-only" />}
      </div>
      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={filtriMobileAttivi}
        onAzzera={azzera}
        risultati={riepilogo ? totaleFiltrate : undefined}
      >
        {isMobile && <OpportunityStatsStrip riepilogo={contatori} filtroAttivo={filtroStrip} onFiltro={setFiltroStrip}
          stati={filters.statuses} onStato={cambiaStati} />}
        <PilloleFiltro
          titolo={t("Mostra")}
          valore={onlyMine ? "miei" : "tutti"}
          onScegli={(v) => setOnlyMine(v === "miei")}
          scelte={[
            { value: "tutti", label: "Tutte" },
            { value: "miei", label: "Le mie" },
          ]}
        />
        <PilloleFiltro
          titolo={t("Da lavorare")}
          valore={filtroStrip ?? "nessuno"}
          onScegli={(v) => setFiltroStrip(v === "nessuno" ? null : v)}
          scelte={[
            { value: "nessuno", label: "Tutte" },
            { value: "azioni_scadute", label: "Da fare", n: riepilogo?.azioni_scadute },
            { value: "stallo", label: "In stallo", n: riepilogo?.in_stallo },
          ]}
        />
        <GruppoFiltri>
          <SceltaFiltro
            titolo={t("Ordine")}
            valore={ordineAttuale}
            onScegli={(v) => {
              const [campo, verso] = v.split(":");
              setURLParams({ sortField: campo, sortDir: verso });
            }}
            scelte={ORDINAMENTI.map((o) => ({ value: `${o.field}:${o.dir}`, label: o.label }))}
          />
          {savedLists.length > 0 && (
            <SceltaFiltro
              titolo={t("Elenco")}
              valore={activeListId ?? "tutto"}
              onScegli={(v) => {
                const list = savedLists.find((l) => l.id === v);
                setActiveListId(list?.id ?? null);
                setFilters(list?.filters && typeof list.filters === "object" ? { ...EMPTY_FILTERS, ...list.filters } : EMPTY_FILTERS);
              }}
              scelte={[{ value: "tutto", label: "Tutto" }, ...savedLists.map((l) => ({ value: l.id, label: l.name }))]}
            />
          )}
        </GruppoFiltri>
        <Button type="button" variant="outline" className="min-h-11 w-full justify-between" onClick={() => {
          setFiltriMobileAperti(false);
          setFiltersOpen(true);
        }}>
          {t("Filtri avanzati")}
          {activeFilterCount > 0 && <span className="tabular-nums text-muted-foreground">{activeFilterCount}</span>}
        </Button>
        {canViewPipelineSettings && (
          <Button type="button" variant="ghost" className="min-h-11 w-full" onClick={() => navigate(pipelineSettingsPath)}>
            {t("Impostazioni pipeline")}
          </Button>
        )}
      </PannelloFiltri>

      <div className="flex shrink-0 flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm md:flex-row md:items-center md:gap-2 max-md:hidden">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scrollbar-none" aria-label={t("Elenchi salvati")}>
          <Button
            variant="ghost"
            size="sm"
            aria-pressed={!activeListId}
            className={cn("h-8 shrink-0 rounded-xl px-3 text-xs", !activeListId ? "bg-orange-50 font-semibold text-orange-700 hover:bg-orange-50" : "text-muted-foreground hover:bg-slate-50")}
            onClick={() => { setActiveListId(null); setFilters(EMPTY_FILTERS); }}
          >
            {t("Tutto")}
          </Button>
          {savedLists.map((list) => (
            <div key={list.id} className="group flex shrink-0 items-center">
              <Button
                variant="ghost"
                size="sm"
                aria-pressed={activeListId === list.id}
                className={cn("h-8 shrink-0 rounded-xl px-3 text-xs", activeListId === list.id ? "bg-orange-50 font-semibold text-orange-700 hover:bg-orange-50" : "text-muted-foreground hover:bg-slate-50")}
                onClick={() => {
                  setActiveListId(list.id);
                  if (list.filters && typeof list.filters === "object") {
                    setFilters({ ...EMPTY_FILTERS, ...list.filters });
                  }
                }}
              >
                {list.name}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0 text-muted-foreground transition-opacity hover:text-destructive sm:h-5 sm:w-5 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  // Conferma: un misclick sulla X cancellava definitivamente il
                  // segmento salvato (le opportunità hanno conferma, le liste no).
                  if (confirm(t("Eliminare l'elenco salvato \"{name}\"?", { name: String(list.name ?? "") }))) {
                    deleteListMutation.mutate(list.id);
                  }
                }}
                aria-label={t("Elimina elenco {name}", { name: String(list.name ?? "") })}
              >
                <X className="h-3 w-3" />
              </Button>
            </div>
          ))}
          <Button
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 rounded-xl px-2.5 text-xs text-muted-foreground hover:bg-slate-50 hover:text-foreground"
            onClick={() => setCreateListOpen(true)}
          >
            <Plus className="mr-1 h-3.5 w-3.5" /> {t("Elenco")}
          </Button>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 md:border-l md:border-slate-100 md:pl-2">
          <div className="relative min-w-0 flex-1 md:w-56 md:flex-none lg:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder={t("Cerca nome, telefono, email…")}
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9 w-full rounded-xl border-slate-200 bg-slate-50/70 pl-8 pr-8 text-base transition-colors focus-visible:bg-white md:h-8 md:text-xs"
              aria-label={t("Cerca opportunità, contatto, azienda, email o telefono")}
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput("")}
                aria-label={t("Cancella la ricerca")}
                className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-slate-200/70 hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Tutti / Miei: due etichette corte invece di un bottone che cambia
              nome — si vede subito quale dei due è acceso. «Miei» = venditore,
              call center o follower. */}
          <div className="flex h-9 shrink-0 items-center rounded-xl border border-slate-200 bg-slate-50/70 p-0.5 md:h-8" role="group" aria-label={t("Quali opportunità mostrare")}>
            {([
              { mie: false, etichetta: t("Tutti"), titolo: t("Mostra tutte le opportunità") },
              { mie: true, etichetta: t("Miei"), titolo: t("Solo quelle che segui tu: venditore, call center o follower") },
            ] as const).map(({ mie, etichetta, titolo }) => (
              <button
                key={etichetta}
                type="button"
                title={titolo}
                aria-pressed={onlyMine === mie}
                onClick={() => setOnlyMine(mie)}
                className={cn(
                  "h-full rounded-[10px] px-2.5 text-xs font-medium transition-colors",
                  onlyMine === mie ? "bg-white text-orange-700 shadow-sm ring-1 ring-slate-200" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {etichetta}
              </button>
            ))}
          </div>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className={cn("relative h-9 shrink-0 rounded-xl px-2.5 text-xs md:h-8", activeFilterCount > 0 && "border-orange-300 bg-orange-50 text-orange-700 hover:bg-orange-100")}
                onClick={() => setFiltersOpen(true)}
                aria-label={activeFilterCount > 0 ? t("Filtri ({activeFilterCount} attivi)", { activeFilterCount: String(activeFilterCount ?? "") }) : t("Apri filtri")}
              >
                <Filter className="h-3.5 w-3.5 lg:mr-1.5" />
                <span className="hidden lg:inline">{t("Filtri")}</span>
                {activeFilterCount > 0 && (
                  <span className="ml-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-orange-500 px-1 text-[10px] font-semibold text-white">
                    {activeFilterCount}
                  </span>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent className="lg:hidden">{t("Filtri")}</TooltipContent>
          </Tooltip>

          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-9 shrink-0 rounded-xl px-2.5 text-xs md:h-8" aria-label={`Ordina: ${ORDINAMENTI.find((o) => o.field === sortField && o.dir === sortDir)?.label ?? "Più recenti"}`}>
                    <ArrowUpDown className="h-3.5 w-3.5 xl:mr-1.5" />
                    <span className="hidden xl:inline">{ORDINAMENTI.find((o) => o.field === sortField && o.dir === sortDir)?.label ?? t("Ordina")}</span>
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent className="xl:hidden">
                {t("Ordina:")} {ORDINAMENTI.find((o) => o.field === sortField && o.dir === sortDir)?.label ?? t("Più recenti")}
              </TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end" className="w-52">
              {ORDINAMENTI.map((opt) => (
                <DropdownMenuItem
                  key={`${opt.field}-${opt.dir}`}
                  onClick={() => { setSortField(opt.field); setSortDir(opt.dir); }}
                  className="flex items-center justify-between text-xs"
                >
                  {t(opt.label)}
                  {sortField === opt.field && sortDir === opt.dir && <Check className="ml-2 h-3.5 w-3.5 text-orange-600" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {!isMobile && <AgendaRichiami apri={setApriOppId} className="h-9 gap-1.5 rounded-xl px-2.5 text-xs md:h-8" classeTesto="hidden xl:inline" />}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="hidden h-8 w-8 shrink-0 rounded-xl text-muted-foreground hover:text-foreground md:inline-flex"
                onClick={() => setCardCustomizeOpen(true)}
                aria-label={t("Gestisci campi delle schede")}
              >
                <Settings2 className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("Gestisci campi")}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      {apriOppId && (erroreLink || (linkLetto && !oppDaAprire)) && <div role="alert" className="p-3 text-sm">
        {erroreLink ? t("Impossibile aprire l’opportunità.") : t("Opportunità non trovata o non accessibile.")}
        <Button variant="outline" onClick={() => void riprovaLink()}>{t("Riprova")}</Button>
      </div>}
      {stages.length === 0 ? (
        <div className="flex flex-col items-center justify-center flex-1 text-muted-foreground gap-2">
          <p className="text-sm">{t("Questa pipeline non ha fasi configurate.")}</p>
          {canViewPipelineSettings && <Button variant="outline" size="sm" onClick={() => navigate(pipelineSettingsPath)}>{t("Configura fasi")}</Button>}
        </div>
      ) : (
        <>
           {selectedIds.size > 0 && canEditOpportunities && (
            <div className="flex items-center gap-2 sm:gap-3 flex-wrap px-3 sm:px-4 py-2 bg-primary/5 border rounded-lg shrink-0">
              <Badge variant="secondary" className="text-xs font-semibold tabular-nums">
                {formatCount(selectedIds.size)} {t("selezionat")}{selectedIds.size === 1 ? "a" : "e"}
              </Badge>
              {selectedIds.size < totaleSelezionabile && (
                <Button variant="link" size="sm" className="h-auto gap-1 p-0 text-xs" disabled={selezionoTutti} onClick={selezionaTutti}>
                  {selezionoTutti && <Loader2 className="h-3 w-3 animate-spin" />}
                  {t("Seleziona tutte le")} {formatCount(totaleSelezionabile)}
                </Button>
              )}
              <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={clearSelection}>{t("Deseleziona")}</Button>
              <div className="ml-auto flex items-center gap-2">
                <Button variant="outline" size="sm" className="h-9 sm:h-7 text-xs gap-1" onClick={() => setBulkEditOpen(true)} aria-label={t("Modifica selezionati")}>
                  <Pencil className="h-3 w-3" /> <span className="hidden sm:inline">{t("Modifica")}</span>
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  className="h-9 sm:h-7 text-xs gap-1"
                  disabled={selectedIds.size > MASSIMO_ELIMINAZIONE}
                  title={selectedIds.size > MASSIMO_ELIMINAZIONE ? t("Si possono eliminare al massimo {MASSIMO_ELIMINAZIONE} opportunità alla volta", { MASSIMO_ELIMINAZIONE: formatCount(MASSIMO_ELIMINAZIONE) }) : undefined}
                  onClick={() => setConfirmBulkDelete(true)}
                  aria-label={t("Elimina selezionati")}
                >
                  <Trash2 className="h-3 w-3" /> <span className="hidden sm:inline">{t("Elimina")}</span>
                </Button>
              </div>
            </div>
          )}
          {viewMode === "list" ? (
            <div className="flex-1 min-h-0 overflow-y-auto max-md:overflow-visible">
            {lista.isError && <div role="alert" className="p-3 text-sm">
              {t("Non è stato possibile caricare tutte le opportunità.")}
              <Button variant="outline" onClick={() => void (lista.isFetchNextPageError ? lista.fetchNextPage() : lista.refetch())}>{t("Riprova")}</Button>
            </div>}
            {(!lista.isError || !!lista.opportunita.length) && <OpportunityListView
              stages={stages}
              opportunities={lista.opportunita}
              riepilogo={riepilogo}
              isLoading={lista.isLoading}
              hasMore={!!lista.hasNextPage}
              isLoadingMore={lista.isFetchingNextPage}
              onLoadMore={caricaAltreLista}
              mobileStageId={mobileStageId}
              onMobileStageChange={setMobileStageId}
              selectedIds={selectedIds}
              onSelect={handleSelect}
              onSelectMany={handleSelectMany}
              onSelectStage={selezionaFase}
              canEdit={scrittura}
              pipelineId={selectedPipelineId}
              soloMie={onlyMine}
              cerca={filtriDaDire}
            />}
            </div>
          ) : (
            <div className="flex-1 min-h-0">
              <OpportunityKanbanView
                stages={stages}
                pipelineId={selectedPipelineId!}
                filtri={filtriServer}
                sortField={sortField}
                sortDir={sortDir}
                riepilogo={riepilogo}
                idsPerFase={idsPerFase}
                selectedIds={selectedIds}
                onSelect={handleSelect}
                onSelectStage={selezionaFase}
                canEdit={scrittura}
                onQuickAdd={canCreateOpportunities?(stageId) => { setQuickAddStageId(stageId); setDialogOpen(true); }:undefined}
              />
            </div>
          )}
        </>
      )}

      {selectedPipelineId && stages.length > 0 && (
        <>
        <OpportunityDialog open={dialogOpen || !!nuovaDaContattoId} onOpenChange={(o) => { setDialogOpen(o); if (!o) { setQuickAddStageId(null); setNuovaDaContattoId(null); } }} pipelineId={selectedPipelineId} pipelineName={selectedPipeline?.name} stages={stages} initialStageId={quickAddStageId} initialContactId={nuovaDaContattoId} />
        {oppDaAprire && (
          <OpportunityDetailDialog
            opportunity={oppDaAprire}
            open
            onOpenChange={(o) => { if (!o) setApriOppId(null); }}
            stages={stages}
            canEdit={scrittura}
          />
        )}
        </>
      )}

      {filtersOpen && <OpportunityFiltersSheet open onOpenChange={setFiltersOpen} filters={filters} onApply={(f) => { setFilters(f); setActiveListId(null); }} staff={staff} availableTags={availableTags} />}

      <BulkEditSheet open={bulkEditOpen} onOpenChange={setBulkEditOpen} selectedIds={[...selectedIds]} stages={stages} onDone={clearSelection} canEdit={scrittura} />

      <CardCustomizeSheet
        open={cardCustomizeOpen}
        onOpenChange={setCardCustomizeOpen}
        activeFields={activeFields}
        layout={layout}
        onApply={(fields, l) => { setActiveFields(fields); setLayout(l); toast.success(t("Personalizzazione applicata")); }}
        customFields={customFieldDefs}
      />

      <AlertDialog open={confirmBulkDelete} onOpenChange={setConfirmBulkDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare {size} opportunità?", { size: String(selectedIds.size ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>{t("Finiscono nel cestino: le puoi ripristinare da Altre azioni → Cestino.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { bulkDelete.mutate([...selectedIds], { onSuccess: () => { clearSelection(); setConfirmBulkDelete(false); } }); }}>
              {t("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <OpportunitaCestinoDialog open={cestinoOpen} onOpenChange={setCestinoOpen} />
      {canExportClients && (
        <EsportaOpportunitaDialog
          aperto={esportaAperto}
          onChiudi={() => setEsportaAperto(false)}
          fasi={stages.map((s: any) => ({ id: s.id, name: s.name }))}
          nomePipeline={selectedPipeline?.name}
          piuPipeline={pipelines.length > 1}
          chiaveMemoria={companyId ?? "azienda"}
          filtriAttivi={activeFilterCount + (safeSearchQuery ? 1 : 0)}
          inCorso={isExporting}
          onEsporta={handleExportOpportunities}
          accesso={accessoDettagli(permissions)}
        />
      )}
      <CreateListDialog
        open={createListOpen}
        onOpenChange={setCreateListOpen}
        onSave={(data) => createListMutation.mutateAsync(data)}
      />
    </div>
  );
}
