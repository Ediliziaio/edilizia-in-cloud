import { filtroScelto, segmento, taskViewButton } from "@/components/attivita/taskViewStyles";
import {useTaskRefresh} from "@/hooks/useTaskRefresh";
import "@/components/tasks/task-editor-dialog.css";
import { BOTTONE_NUOVO, RICERCA_BARRA } from "@/components/orders/TestataScheda";
import { BarraDellaPagina, NuovaAttivita, SelettoreViste } from "@/components/attivita/BarraAttivita";
import { useTableLayout } from "@/components/attivita/useTableLayout";
import { usePendingDelete } from "@/components/attivita/usePendingDelete";
import { TaskGestures } from "@/components/attivita/TaskGestures";
import { TaskBranch } from "@/components/attivita/TaskBranch";
import { useTaskSignals } from "@/hooks/useTaskSignals";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { platformTaskPage, type PlatformIndex } from "@/lib/attivita/platformTaskPage";
import { type RefObject, useState, useMemo, useCallback, useEffect, useRef, lazy, Suspense } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor,
  useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, arrayMove,
} from "@dnd-kit/sortable";
import { SortableTaskRow, type AzioniRiga } from "@/components/attivita/SortableTaskRow";
import { PRIORITY_CONFIG, PRIORITY_ORDER, prioritaNota } from "@/lib/taskPriorities";
import { TASK_CATEGORY_LABELS as ALL_CATEGORY_LABELS } from "@/lib/taskCategories";
import { costruisciCsv, scaricaCsv } from "@/lib/csv";
import { VistiSalvate, type FiltriVista } from "@/components/attivita/VistiSalvate";
import { GruppoScelte } from "@/components/attivita/GruppoScelte";
import { supabase } from "@/integrations/supabase/client";
import { fetchTaskPage, TASK_BOARD_SIZE, TASK_PAGE_SIZE, EMPTY_TASK_STATS } from "@/lib/attivita/serverPage";
import { ordinaPerLavoro, type DashboardTask } from "@/lib/attivita/dashboardTasks";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { PRIORITY_DOT } from "@/components/attivita/CampoRapido";
import type { RigaLavoro } from "@/components/attivita/RigaAttivita";
import { queryKeys } from "@/lib/queryKeys";
import { TASK_REVIEW_FILTER, TASK_COMPLETED_WEEK_FILTER } from "@/lib/attivita/statFilters";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Plus, Search, ListChecks, Columns3, CalendarDays, CalendarRange,
  BarChart2, Users, SlidersHorizontal, ArrowUp, ArrowDown,   Download, Circle, CheckCircle2, MoreHorizontal, ChevronLeft, ChevronRight, X,
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";




import { TaskById } from "@/components/attivita/TaskById";
import { ElencoInArrivo, ErroreElenco } from "@/components/attivita/StatiElenco";
import { primaRiga } from "@/components/attivita/primaRiga";
import { useRitornoFuoco } from "@/components/attivita/useRitornoFuoco";
import { format, addDays, differenceInCalendarDays, parseISO, startOfDay, startOfMonth, endOfMonth, startOfWeek, endOfWeek } from "date-fns";
import { toast } from "sonner";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { TaskStatCards } from "@/components/tasks/TaskStatCards";
import { TaskDialog } from "@/components/tasks/TaskDialog";
import { BulkActionsBar } from "@/components/tasks/BulkActionsBar";
import { TaskStatusSettingsDialog } from "@/components/tasks/TaskStatusSettingsDialog";
import { MyDayView } from "@/components/attivita/MyDayView";
import { TaskQuickAdd } from "@/components/attivita/TaskQuickAdd";
import { useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { useCambioRapido } from "@/components/attivita/useCambioRapido";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { DaApprovareCantieri } from "@/components/campo/DaApprovareCantieri";
import {
  getNextTaskStatusForQuickAction,
  isTaskDoneStatus, isTaskBlockedStatus,
  getTaskStatusLabel,
} from "@/lib/taskStatuses";

// La stessa bacheca di «Progetti», nell'agenda personale: un componente solo, così restano uguali.
const ProgettiBacheca = lazy(() => import("@/components/attivita/ProgettiBacheca").then(module => ({ default: module.ProgettiBacheca })));

const TaskCalendarView = lazy(() => import("@/components/attivita/TaskCalendarView").then(module => ({ default: module.TaskCalendarView })));

const TaskAgendaView = lazy(() => import("@/components/attivita/TaskAgendaView").then(module => ({ default: module.TaskAgendaView })));

const TaskStatsView = lazy(() => import("@/components/attivita/TaskStatsView").then(module => ({ default: module.TaskStatsView })));

type ColonnaOrdinabile = "title" | "assignee" | "priority" | "due_date" | "status";


const FONTE_OPTIONS = [
  { value: "all", label: "Tutte le fonti" },
  { value: "cantieri", label: "Cantieri & Lavori" },
  { value: "marketing", label: "Marketing & Vendita" },
];


type UnifiedTasksProps = {
  teamView?: React.ReactNode;
  platformIndex?: PlatformIndex;
  embedded?: boolean;
  initialTab?: "myday" | "all";
};

const PLATFORM_ROLES = ["super_admin", "platform_admin", "platform_support", "platform_viewer"];

function periodoAgenda(start?: string | null, end?: string | null) {
  const valid = (day?: string | null) => {
    if (!day || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(day)) return "";
    const date = new Date(day);
    return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day) ? day : "";
  };
  const dal = valid(start), al = valid(end);
  return { dal, al: al && al < dal ? dal : al };
}

type ViewMode = "list" | "kanban" | "calendar" | "agenda" | "stats";
const VIEW_MODES: Array<{ value: ViewMode; label: string; icon: typeof ListChecks; descr: string }> = [
  { value: "list", label: "Elenco", icon: ListChecks, descr: "Tabella ordinabile, selezione multipla e trascinamento" },
  { value: "kanban", label: "Bacheca", icon: Columns3, descr: "Colonne per stato, trascina per cambiare stato" },
  { value: "calendar", label: "Calendario", icon: CalendarDays, descr: "Attività sul mese, per scadenza" },
  { value: "agenda", label: "Agenda", icon: CalendarRange, descr: "Elenco per giorno, dalle più vicine" },
  { value: "stats", label: "Analisi", icon: BarChart2, descr: "Carico per persona, stato e priorità" },
];
const isViewMode = (v: string | null): v is ViewMode => !!v && VIEW_MODES.some((m) => m.value === v);
// Su telefono due viste sole, quelle che reggono uno schermo stretto: la lista
// e l'agenda per giorno. Kanban (colonne da scorrere di lato), calendario del
// mese e statistiche restano da tablet in su.
const VISTE_MOBILE: ViewMode[] = ["list", "agenda"];
/** Larghezza di partenza e ordinamento di ogni colonna: lo spazio che resta va al titolo. */
const TESTATE: Record<string, { ordina?: ColonnaOrdinabile; larghezza: string }> = {
  titolo: { ordina: "title", larghezza: "task-grid-title w-full min-w-[280px]" },
  assegnatario: { ordina: "assignee", larghezza: "min-w-36 lg:min-w-44" },
  collegamento: { larghezza: "min-w-24" },
  categoria: { larghezza: "min-w-24" },
  priorita: { ordina: "priority", larghezza: "min-w-24" },
  scadenza: { ordina: "due_date", larghezza: "min-w-32" },
  stato: { ordina: "status", larghezza: "min-w-24 lg:min-w-28" },
  creatore: { larghezza: "min-w-24" },
  note: { larghezza: "min-w-24" },
};
/** I comandi sopra l'elenco: stessa altezza e stesso testo dell'agenda personale. */
const comando = "h-8 shrink-0 gap-1.5 px-2.5 text-xs";
const FILTRI_DEFAULT = { stato: "active", priorita: "all", categoria: "all", fonte: "all", assegnatario: "all" };

export default function UnifiedTasks({ teamView, platformIndex, embedded = false, initialTab = "myday" }: UnifiedTasksProps = {}) {
  const tr = useT();
  const { effectiveCompany, user, isImpersonating, role } = useAuth() as any;
  const { isAdmin, canViewTeamTasks, solaLettura, canEditSettingsCustomization, isLoading: permissionsLoading } = usePermissions();
  const isMobile = useIsMobile();
  // In sola lettura le attività si consultano: la policy RESTRICTIVE su tasks
  // rifiuterebbe l'inserimento, quindi i comandi di creazione sono spenti.
  const creaTitle = solaLettura ? tr("Sei in sola lettura") : undefined;
  // Visione team: admin, permesso esplicito, o ruolo piattaforma in
  // impersonificazione (che gestisce per conto dell'azienda).
  const seesTeamTasks = isAdmin || canViewTeamTasks || (isImpersonating && PLATFORM_ROLES.includes(role));
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  // Vista e filtri principali vivono anche nell'URL: il refresh non li perde e
  // il link si può condividere ("guarda le scadute in kanban").
  const [searchParams, setSearchParams] = useSearchParams();
  const initialFonte = searchParams.get("fonte") || FILTRI_DEFAULT.fonte;
  const hasTeamView = !!teamView;
  const teamMode = searchParams.get("vista");
  const extraView = teamMode === "squadra" || teamMode === "gantt" || teamMode === "progetti";
  const showTeam = hasTeamView && seesTeamTasks && !permissionsLoading && extraView && !searchParams.has("attivita");
  const openTeamView = (mode: string) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    next.set("vista", mode);
    next.delete("attivita");
    return next;
  });
  const initialVista: ViewMode = isViewMode(searchParams.get("vista")) ? (searchParams.get("vista") as ViewMode) : "list";
  const initialStato = searchParams.get("stato") || FILTRI_DEFAULT.stato;
  const initialAssegnatario = searchParams.get("assegnatario") || FILTRI_DEFAULT.assegnatario;
  // Priorità, categoria e ricerca erano contate come "filtri attivi" ma non
  // finivano nell'indirizzo: al ricaricamento della pagina sparivano.
  const initialPriorita = searchParams.get("priorita") || FILTRI_DEFAULT.priorita;
  const initialCategoria = searchParams.get("categoria") || FILTRI_DEFAULT.categoria;
  const initialRicerca = searchParams.get("q") || "";

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<any>(null);
  const [dialogDefaultAssignedTo, setDialogDefaultAssignedTo] = useState<string | null | undefined>(undefined);
  const [filterStatus, setFilterStatus] = useState(initialStato);
  const [filterPriority, setFilterPriority] = useState(initialPriorita);
  const [filterCategory, setFilterCategory] = useState(initialCategoria);
  const [filterFonte, setFilterFonte] = useState(initialFonte);
  const [filterAssignee, setFilterAssignee] = useState(initialAssegnatario);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [activeTab, setActiveTab] = useState(initialTab);
  const [viewMode, setViewMode] = useState<ViewMode>(initialVista);
  const vista: ViewMode = isMobile && !(hasTeamView && viewMode === "kanban") && !VISTE_MOBILE.includes(viewMode) ? "list" : viewMode;
  const [periodo, setPeriodo] = useState(() => periodoAgenda(searchParams.get("dal"), searchParams.get("al")));
  const conDate = (vista === "agenda" || (!platformIndex && (vista === "list" || vista === "kanban"))) && filterStatus !== "undated";
  const [periodOpen, setPeriodOpen] = useState(false);
  const periodStart = useRef<HTMLInputElement>(null);
  const dal = conDate ? periodo.dal : "";
  const al = conDate ? periodo.al : "";
  const [searchText, setSearchText] = useState(initialRicerca);
  const [aperta, setAperta] = useState<{ id: string; riga?: { id: string; company_id: string }; messaggi?: boolean } | null>(null);
  const [statusSettingsOpen, setStatusSettingsOpen] = useState(false);
  const debouncedSearch = useDebounce(searchText, 300);
  const [sort, setSort] = useState<{ col: ColonnaOrdinabile; dir: "asc" | "desc" } | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<any>(null);
  const ricercaRef = useRef<HTMLInputElement>(null);
  const cima = useRef<HTMLDivElement>(null);
  const tabella = useRef<HTMLDivElement>(null);


  useEffect(() => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      const metti = (k: string, v: string, def: string) => (v === def ? next.delete(k) : next.set(k, v));
      metti("dal", dal, "");
      metti("al", al, "");
      if (!showTeam && !(hasTeamView && permissionsLoading && extraView)) metti("vista", viewMode, "list");
      metti("stato", filterStatus, FILTRI_DEFAULT.stato);
      metti("fonte", filterFonte, FILTRI_DEFAULT.fonte);
      metti("assegnatario", filterAssignee, FILTRI_DEFAULT.assegnatario);
      metti("priorita", filterPriority, FILTRI_DEFAULT.priorita);
      metti("categoria", filterCategory, FILTRI_DEFAULT.categoria);
      metti("q", searchText, "");
      return next;
    }, { replace: true });
  }, [showTeam, hasTeamView, extraView, permissionsLoading, dal, al, viewMode, filterStatus, filterFonte, filterAssignee, filterPriority, filterCategory, searchText, setSearchParams]);

  const filtriAttivi = !!dal || !!al ||
    filterStatus !== FILTRI_DEFAULT.stato || filterPriority !== FILTRI_DEFAULT.priorita || filterCategory !== FILTRI_DEFAULT.categoria ||
    filterFonte !== FILTRI_DEFAULT.fonte || filterAssignee !== FILTRI_DEFAULT.assegnatario || !!searchText;
  /** Quanti filtri sono cambiati (la ricerca no: si vede gia' nel campo). */
  const nFiltri = [
    !!dal || !!al,
    filterStatus !== FILTRI_DEFAULT.stato, filterPriority !== FILTRI_DEFAULT.priorita,
    filterCategory !== FILTRI_DEFAULT.categoria, filterFonte !== FILTRI_DEFAULT.fonte,
    filterAssignee !== FILTRI_DEFAULT.assegnatario,
  ].filter(Boolean).length;
  const [crmFilters,setCrmFilters] = useState(false);
  const [advanced,setAdvanced]=useState(nFiltri>0);
  const [filtriAperti, setFiltriAperti] = useState(false);
  const dopoElimina = useRitornoFuoco(!!taskToDelete);
  const dopoFiltri = useRitornoFuoco(filtriAperti);
  const azzeraFiltri = () => {
    setPeriodOpen(false);
    setPeriodo(periodoAgenda());
    setFilterStatus(FILTRI_DEFAULT.stato); setFilterPriority(FILTRI_DEFAULT.priorita); setFilterCategory(FILTRI_DEFAULT.categoria);
    setFilterFonte(FILTRI_DEFAULT.fonte); setFilterAssignee(FILTRI_DEFAULT.assegnatario); setSearchText("");
  };

  /** La fotografia dei filtri: è quello che una vista salva e riapre. */
  const filtriCorrenti: FiltriVista = {
    dal, al, vista: viewMode, stato: filterStatus, priorita: filterPriority, categoria: filterCategory,
    fonte: filterFonte, assegnatario: filterAssignee, ricerca: searchText, ordina: sort,
  };
  const applicaVista = (f: FiltriVista) => {
    setPeriodo(periodoAgenda(f.dal, f.al));
    if (embedded) setAdvanced(true);
    if (f.vista && isViewMode(f.vista)) setViewMode(f.vista as ViewMode);
    setFilterStatus(f.stato ?? FILTRI_DEFAULT.stato);
    setFilterPriority(f.priorita ?? FILTRI_DEFAULT.priorita);
    setFilterCategory(f.categoria ?? FILTRI_DEFAULT.categoria);
    setFilterFonte(f.fonte ?? FILTRI_DEFAULT.fonte);
    setFilterAssignee(f.assegnatario ?? FILTRI_DEFAULT.assegnatario);
    setSearchText(f.ricerca ?? "");
    setSort((f.ordina as { col: ColonnaOrdinabile; dir: "asc" | "desc" } | null) ?? null);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const reorderMutation = useMutation({
    mutationFn: async (updates: { id: string; sort_order: number }[]) => {
      for (const u of updates) {
        const { error } = await supabase.from("tasks").update({ sort_order: u.sort_order }).eq("company_id", companyId!).eq("id", u.id);
        if (error) throw error;
      }
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      toast.error(tr("Errore nel salvataggio dell'ordine"));
    },
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const requestedTaskId = searchParams.get("attivita");

  const [month, setMonth] = useState(() => new Date());
  const fromDay = vista === "calendar" ? format(startOfWeek(startOfMonth(month), {weekStartsOn:1}), "yyyy-MM-dd") : dal;
  const toDay = vista === "calendar" ? format(endOfWeek(endOfMonth(month), {weekStartsOn:1}), "yyyy-MM-dd") : al;
  const aRighe = vista === "list" || vista === "stats";
  const pageSize = aRighe ? TASK_PAGE_SIZE : TASK_BOARD_SIZE;
  const pageScope = JSON.stringify([vista, fromDay, toDay, companyId, user?.id, role, isAdmin, solaLettura, seesTeamTasks, filterStatus, filterPriority, filterCategory, filterFonte, filterAssignee, debouncedSearch, sort]);
  const [listPage, setListPage] = useState({ scope: "", index: 0 });
  const pageIndex = listPage.scope === pageScope ? listPage.index : 0;
  const cambiaPagina = (index: number) => { setListPage({ scope: pageScope, index }); primaRiga(tabella.current ?? cima.current); };
  const conChiuse = vista === "kanban" && filterStatus === "active" && pageIndex === 0;
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const crmIndex = companyId===PLATFORM_ADMIN_COMPANY_ID && role==="super_admin" && seesTeamTasks ? platformIndex : undefined;
  // Cambiando filtro, ordine o pagina restano le righe di prima finché arrivano le nuove (stessa vista, stessi permessi):
  // se no l'elenco spariva e riappariva a ogni clic, e chi usa la tastiera perdeva il posto.
  const stessaVista = JSON.stringify([vista, companyId, user?.id, role, isAdmin, solaLettura, seesTeamTasks]);
  const { data: page, isPending: pagePending, isFetching: pageFetching, isFetchedAfterMount, isPlaceholderData: inArrivo, isError, refetch } = useQuery({
    meta: { stessaVista },
    placeholderData: (prima, richiesta) => richiesta?.meta?.stessaVista === stessaVista ? prima : undefined,
    queryKey: [...queryKeys.tasks.all, "unified-page", pageScope, pageIndex, todayKey, browserTimezone, crmIndex?.version, crmIndex?.statuses],
    queryFn: async () => { const filters = {
      status: filterStatus, priority: filterPriority, category: filterCategory,
      source: filterFonte, assignee: filterAssignee, search: debouncedSearch.trim(),
      timezone: browserTimezone, scopeStats: "true", fromDay, toDay,
      report: String(vista === "stats"), columns: String(vista === "kanban"),
      // Agenda e calendario vanno per giorno: l'ordine dell'elenco qui non serve.
      sort: vista === "agenda" || vista === "calendar" ? "due_date" : sort?.col ?? "",
      direction: vista === "agenda" || vista === "calendar" ? "asc" : sort?.dir ?? "asc",
    };
      const leggi = (filtri: typeof filters, da: number) => crmIndex ? platformTaskPage(crmIndex,filtri,da,todayKey,pageSize)
        : fetchTaskPage(companyId!,seesTeamTasks,filtri,da,todayKey,pageSize);
      if (!conChiuse) return leggi(filters, pageIndex*pageSize);
      // Nella bacheca entrano anche le chiuse della settimana: una scheda portata su «Fatta» resta lì.
      const [aperte, chiuse] = await Promise.all([leggi(filters, 0), leggi({ ...filters, status: TASK_COMPLETED_WEEK_FILTER }, 0)]);
      return { ...aperte, tasks: [...aperte.tasks, ...chiuse.tasks], columns: { ...aperte.columns, ...chiuse.columns } };
    },
    enabled: activeTab === "all" && !!companyId && !!user?.id && !permissionsLoading,
    refetchInterval: activeTab !== "all" ? false : aRighe ? 30_000 : 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const isLoading = pagePending || (pageFetching && !isFetchedAfterMount && !inArrivo);
  const pageAuthorized = !permissionsLoading && !isLoading && !isError;
  const tasks = useMemo(() => pageAuthorized ? page?.tasks ?? [] : [], [page?.tasks, pageAuthorized]);
  const totalTasks = pageAuthorized ? page?.total ?? 0 : 0;
  const filteredTotal = pageAuthorized ? page?.filtered_total ?? 0 : 0;
  const pageCount = Math.max(1, Math.ceil(filteredTotal / pageSize));
  if (pageAuthorized && page && !inArrivo && pageIndex >= pageCount) setListPage({ scope: pageScope, index: pageCount - 1 });

  const clearRequestedTask = () => setSearchParams(previous => {
    const next = new URLSearchParams(previous); next.delete("attivita"); return next;
  }, { replace: true });

  const idAperta = aperta?.id ?? requestedTaskId;
  const openTask = (task: { id: string } | undefined, messaggi = false) => {
    if (requestedTaskId && task?.id !== requestedTaskId) clearRequestedTask();
    setAperta(task ? { id: task.id, riga: tasks.find(row => row.id === task.id), messaggi } : null);
  };

  const observedStatuses = useMemo(
    () => pageAuthorized ? page?.statuses ?? [] : [],
    [page?.statuses, pageAuthorized],
  );
  const { statuses: statusOptions, saveStatuses, resetStatuses } = useTaskStatuses(companyId, observedStatuses);
  // Con un solo stato di revisione «In revisione» comparirebbe due volte: resta quello in uso.
  const revisioni = statusOptions.filter(s => s.stage === "review");
  const doppione = revisioni.length !== 1 ? "" : filterStatus === revisioni[0].value ? TASK_REVIEW_FILTER : revisioni[0].value;
  const scelteStato = [
    { value: "active", label: tr("Aperte") },
    { value: "overdue", label: tr("Scadute") },
    { value: "expiring", label: tr("Oggi e domani") },
    { value: "undated", label: tr("Senza data") },
    { value: "blocked-overdue", label: tr("In attesa oltre termine") },
    { value: TASK_REVIEW_FILTER, label: tr("In revisione") },
    ...statusOptions.map(s => ({ value: s.value, label: tr(s.label) })),
    { value: TASK_COMPLETED_WEEK_FILTER, label: tr("Completate questa settimana") },
    { value: "all", label: tr("Tutte") },
  ].filter(scelta => scelta.value !== doppione);

  const assignees = (pageAuthorized ? page?.assignees ?? [] : []).filter(person =>
    !(isImpersonating && PLATFORM_ROLES.includes(role) && person.id === user?.id));
  // Nel mese il server conta solo quello che ci cade dentro: le pillole devono dire gli stessi numeri dell'elenco,
  // se no «Aperte» cambia da 235 a 20 solo passando al calendario.
  const nelMese = vista === "calendar" && !crmIndex;
  const { data: totaliMese } = useQuery({
    queryKey: [...queryKeys.tasks.all, "unified-totals", companyId, user?.id, role, isAdmin, seesTeamTasks, filterPriority, filterCategory, filterFonte, filterAssignee, debouncedSearch, todayKey, browserTimezone],
    enabled: nelMese && pageAuthorized && activeTab === "all" && !!companyId,
    queryFn: async () => (await fetchTaskPage(companyId!, seesTeamTasks, {
      status: "active", priority: filterPriority, category: filterCategory, source: filterFonte, assignee: filterAssignee,
      search: debouncedSearch.trim(), timezone: browserTimezone, scopeStats: "true", fromDay: "", toDay: "", report: "false", columns: "false", sort: "", direction: "asc",
    }, 0, todayKey, 1)).stats,
  });
  const contati = pageAuthorized && (!nelMese || !!totaliMese);
  const stats = !contati ? EMPTY_TASK_STATS : (nelMese ? totaliMese : page?.stats) ?? EMPTY_TASK_STATS;

  const handleStatFilterClick = useCallback((filter: "active" | "expiring" | "overdue" | "done" | "review-stage" | "completed-week") => {
    setActiveTab("all");
    if (vista === "stats") setViewMode("list");
    if (filter === "done") {
      setFilterStatus(TASK_COMPLETED_WEEK_FILTER);
      return;
    }
    setFilterStatus(filter);
  }, [vista]);

  // Filtering, ordering and totals are computed under current server RLS, before LIMIT.
  const filteredTasks = tasks;
  const sortedTasks = tasks;
  const pageTasks = tasks;
  const branchScope = JSON.stringify([user?.id, role, seesTeamTasks, solaLettura]);
  const branches = useTaskSignals(companyId, user?.id, branchScope, pageTasks.map(t => t.id),
    !showTeam && embedded && !crmIndex && !isMobile && vista === "list" && activeTab === "all" && pageAuthorized);
  const selectionScope = JSON.stringify([pageScope, searchText, vista, activeTab, permissionsLoading,showTeam]);
  const [lastScope, setLastScope] = useState(selectionScope);
  if (selectionScope !== lastScope) {
    setLastScope(selectionScope);
    setSelectedIds(new Set());
  }
  const canEditRow = (task: (typeof tasks)[number]) =>
    !!companyId && !!user?.id && task.company_id === companyId && !permissionsLoading && !solaLettura &&
    (isAdmin || task.assigned_to === user.id) && !isTaskBlockedStatus(task.status, statusOptions);
  const editableRows = pageTasks.filter(canEditRow);
  const selezioneVisibile = new Set(editableRows.filter(task => selectedIds.has(task.id)).map(task => task.id));
  const pageSelected = selezioneVisibile.size;
  const selectPage = () => setSelectedIds(previous => {
    const next = new Set(previous);
    for (const task of editableRows) {
      if (pageSelected === editableRows.length) next.delete(task.id);
      else next.add(task.id);
    }
    return next;
  });

  const toggleSort = (col: ColonnaOrdinabile) =>
    setSort((prev) => (!prev || prev.col !== col ? { col, dir: "asc" } : prev.dir === "asc" ? { col, dir: "desc" } : null));

  // Colonne a scelta (07/12/2026), di partenza nello stesso ordine degli altri elenchi di attività.
  const colonneAttivita = useColonneTabella("attivita", [
    { chiave: "titolo", etichetta: tr("Attività"), fissa: true, ancorata: "inizio" },
    { chiave: "scadenza", etichetta: tr("Scadenza") },
    { chiave: "collegamento", etichetta: tr("Collegamento") },
    { chiave: "assegnatario", etichetta: tr("Responsabile") },
    { chiave: "stato", etichetta: tr("Stato") },
    { chiave: "priorita", etichetta: tr("Priorità") },
    { chiave: "categoria", etichetta: tr("Categoria") },
    ...(crmIndex ? [] : [{ chiave: "creatore", etichetta: tr("Creata da") }, { chiave: "note", etichetta: tr("Note") }]),
  ]);
  useTaskRefresh(embedded ? undefined : companyId,user?.id);
  const layout=useTableLayout(companyId+"-"+user?.id);
  const pendingDelete=usePendingDelete(JSON.stringify([companyId,user?.id,role,solaLettura]));
  const chiaviAttivita = colonneAttivita.colonne.map((c) => c.chiave);
  const etichette = new Map(colonneAttivita.colonne.map(c => [c.chiave, c.etichetta]));
  if(layout.pinned && chiaviAttivita.includes("titolo")) chiaviAttivita.unshift(...chiaviAttivita.splice(chiaviAttivita.indexOf("titolo"),1));
  /** Un clic ordina, il secondo rovescia, il terzo toglie: come nell'agenda personale. */
  const testa = (colonna: string) => {
    const { ordina, larghezza } = TESTATE[colonna];
    const nome = crmIndex && colonna === "collegamento" ? "Contatto e storico" : etichette.get(colonna) ?? "";
    const verso = ordina && sort?.col === ordina ? sort.dir : null;
    const Freccia = verso === "desc" ? ArrowDown : ArrowUp;
    return <TableHead key={colonna} style={layout.style(colonna)} aria-sort={verso ? (verso === "asc" ? "ascending" : "descending") : undefined}
      className={cn("relative whitespace-nowrap", larghezza, crmIndex && ["categoria", "creatore", "note"].includes(colonna) && "hidden xl:table-cell")}>
      {ordina ? <button type="button" onClick={() => toggleSort(ordina)} aria-label={nome}
        title={verso === "asc" ? tr("Ordine crescente (clicca per decrescente)") : verso ? tr("Ordine decrescente (clicca per togliere)") : tr("Ordina per {colonna}", { colonna: nome.toLowerCase() })}
        className={cn("group/ordina inline-flex items-center gap-1 whitespace-nowrap rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", verso && "font-semibold text-foreground")}>
        {nome}<Freccia aria-hidden className={cn("size-3", !verso && "opacity-0 group-hover/ordina:opacity-50")} />
      </button> : nome}
      {layout.handle(colonna, nome)}
    </TableHead>;
  };

  // DnD is only meaningful when showing all tasks unfiltered — otherwise sort_order
  // would be calculated only over the visible subset, corrupting the order of hidden tasks.
  const isDragDisabled = solaLettura || filtriAttivi || !!debouncedSearch || !!sort || totalTasks > pageSize || filteredTotal !== totalTasks;

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (isDragDisabled || !over || active.id === over.id) return;
    // Reorder within the full task list so sort_order stays consistent across all tasks
    const oldIndex = tasks.findIndex((t) => t.id === active.id);
    const newIndex = tasks.findIndex((t) => t.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(tasks, oldIndex, newIndex);
    const updates = reordered.map((t, i) => ({ id: t.id, sort_order: i + 1 }));
    reorderMutation.mutate(updates, {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all }),
    });
  }, [tasks, reorderMutation, queryClient, isDragDisabled]);

  /** Le attività filtrate e ordinate come le vedi, in CSV apribile da Excel. */
  const esportaCsv = () => {
    if (sortedTasks.length === 0) { toast.info(tr("Nessuna attività da esportare con i filtri attuali")); return; }
    const nome = (t: any) => t.assigned_profile ? `${t.assigned_profile.first_name ?? ""} ${t.assigned_profile.last_name ?? ""}`.trim() : "";
    const data = (v: unknown) => (typeof v === "string" && v ? format(parseISO(v), "dd/MM/yyyy") : "");
    const csv = costruisciCsv(sortedTasks as any[], [
      { label: "Titolo", valore: (t) => t.title },
      { label: "Stato", valore: (t) => getTaskStatusLabel(t.status, statusOptions) },
      { label: "Priorità", valore: (t) => PRIORITY_CONFIG[prioritaNota(t.priority)].label },
      { label: "Categoria", valore: (t) => ALL_CATEGORY_LABELS[t.category] ?? t.category },
      { label: "Scadenza", valore: (t) => data(t.due_date) },
      { label: "Assegnata a", valore: nome },
      { label: "Commessa", valore: (t) => t.order?.order_code ?? "" },
      { label: "Stima ore", valore: (t) => t.estimated_hours ?? "" },
      { label: "Ore effettive", valore: (t) => t.actual_hours ?? "" },
      { label: "Creata il", valore: (t) => data(t.created_at) },
      { label: "Note", valore: (t) => t.notes ?? "" },
    ]);
    scaricaCsv(`attivita-${format(new Date(), "yyyy-MM-dd")}.csv`, csv);
    toast.success(sortedTasks.length === 1 ? tr("1 attività esportata") : tr("{n} attività esportate", { n: sortedTasks.length }));
  };

  const openNewTask = useCallback((options?: { assignedTo?: string | null; defaults?: Record<string, unknown> | null }) => {
    if (solaLettura) return;
    const defaultAssignee =
      options?.assignedTo !== undefined
        ? options.assignedTo
        : ((options?.defaults?.assigned_to as string | null | undefined) ?? user?.id ?? null);
    setDialogDefaultAssignedTo(defaultAssignee);
    setEditingTask(options?.defaults ?? null);
    setDialogOpen(true);
  }, [user?.id, solaLettura]);

  /** Dentro «Attività» comandi e viste stanno dove li hanno Le mie e Progetti: in testata e in fondo alla barra. */
  const nellArea = hasTeamView && !crmIndex;
  const selettore = nellArea && <SelettoreViste scelta={showTeam ? "squadra" : vista === "agenda" ? "calendar" : vista}
    viste={[
      ...VIEW_MODES.filter(m => m.value !== "agenda" && (m.value !== "stats" || (!showTeam && vista === "stats"))).map(m => ({ id: m.value, etichetta: m.label, icona: m.icon, descrizione: m.descr })),
      ...(seesTeamTasks && !permissionsLoading ? [{ id: "squadra", etichetta: "Persone", icona: Users, descrizione: "Chi ha che cosa: una riga per persona" }] : []),
    ].sort((a, b) => Number(a.id === "stats") - Number(b.id === "stats"))}
    scegli={id => {
      if (id === "squadra") { openTeamView("squadra"); return; }
      const mode = (isMobile && id === "calendar" ? "agenda" : id) as ViewMode;
      if (showTeam) openTeamView(mode);
      setViewMode(mode);
    }} />;

  // Scorciatoie da tastiera (come nei task manager): n = nuova attività, / = cerca.
  // Ignorate mentre si scrive in un campo o con un dialog aperto.
  useEffect(() => {
    if (showTeam) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "n") { e.preventDefault(); openNewTask({ assignedTo: user?.id ?? null }); }
      if (e.key === "/") { e.preventDefault(); setActiveTab("all"); ricercaRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showTeam, openNewTask, user?.id]);

  // Le attività di commessa si vedono anche in Ufficio e nella Regia: si rileggono insieme.
  const invalidaTask = () => { void invalidateOfficeWorkspace(queryClient); };

  const { applicaStato, aggiornaCampo, cambia, cambiaMolte, inCorso } = useCambioRapido({
    companyId, userId: user?.id, admin: isAdmin, statuses: statusOptions, puo: canEditRow, aggiorna: invalidaTask,
  });
  const handleToggleComplete = (task: any) =>
    applicaStato(task, getNextTaskStatusForQuickAction(task.status, statusOptions).value);

  const duplicaTask = async (task: any) => {
    const copia = {
      company_id: task.company_id ?? companyId,
      title: `${task.title} (copia)`,
      notes: task.notes ?? null,
      status: statusOptions.find((s) => s.stage === "todo")?.value ?? "da_fare",
      priority: prioritaNota(task.priority),
      due_date: task.due_date ?? null,
      assigned_to: task.assigned_to ?? null,
      order_id: task.order_id ?? null,
      stock_item_id: task.stock_item_id ?? null,
      cost_id: task.cost_id ?? null,
      category: task.category ?? "generale",
      contact_id: task.contact_id ?? null,
      opportunity_id: task.opportunity_id ?? null,
      ticket_id: task.ticket_id ?? null,
      is_recurring: task.is_recurring ?? false,
      recurrence_rule: task.recurrence_rule ?? null,
      recurrence_end_date: task.recurrence_end_date ?? null,
      estimated_hours: task.estimated_hours ?? null,
      created_by: user?.id,
      completed_at: null as string | null,
    };
    const { data, error } = await supabase.from("tasks").insert(copia as any).select("id").single();
    if (error) { toast.error(tr("Duplicazione non riuscita"), { description: error.message }); return; }
    const nuovoId = (data as { id: string } | null)?.id;
    invalidaTask();
    toast.success(tr("Attività duplicata"), {
      description: copia.title,
      action: nuovoId ? { label: tr("Annulla"), onClick: () => { void supabase.from("tasks").delete().eq("id", nuovoId).then(() => invalidaTask()); } } : undefined,
    });
  };

  const eliminaTask = async () => {
    const task = taskToDelete;
    if (!task) return;
    setTaskToDelete(null);
    if(!canEditRow(task)||!task.updated_at){toast.error(tr("Eliminazione non riuscita"));return;}
    pendingDelete(task.id,async()=>{
    const { error } = await supabase.from("tasks").delete().eq("company_id",companyId!).eq("id", task.id).eq("updated_at",task.updated_at).select("id").single();
    if (error) { toast.error(tr("Eliminazione non riuscita"), { description: error.message }); return; }
    if (aperta?.id === task.id) setAperta(null);
    invalidaTask();
    toast.success(tr("Attività eliminata"), { description: task.title });
    });
  };

  const costruisciAzioni = (task: any): AzioniRiga => ({
    onChangeStatus: (status) => { void applicaStato(task, status); },
    onChangePriority: (priority) => { void cambia(task, "priority", priority); },
    onChangeDueDate: (date) => { void cambia(task, "due_date", date ?? ""); },
    onAssign: isAdmin && !task.ufficio_id && !crmIndex ? async id => {
      if (!id || id === task.assigned_to) return;
      await cambia(task, "assigned_to", id);
    } : undefined,
    onAssignToMe: user?.id && task.assigned_to !== user.id && (!task.ufficio_id || !task.assigned_to)
      ? () => { void (async () => {
          if (!task.ufficio_id) return aggiornaCampo(task, { assigned_to: user.id }, tr("Assegnata a te"), "l'assegnatario");
          const { error } = await supabase.rpc("attivita_prendi_in_carico" as never, { p_task: task.id, p_rilascia: false } as never);
          if (error) toast.error(error.message); else toast.success(tr("Presa in carico confermata"));
          await queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
        })(); }
      : undefined,
    onDuplicate: () => { void duplicaTask(task); },
    onPostpone: (giorni) => {
      const base = giorni !== 1 && task.due_date ? parseISO(String(task.due_date).slice(0, 10)) : startOfDay(new Date());
      const nuova = format(addDays(base, giorni), "yyyy-MM-dd");
      void aggiornaCampo(task, { due_date: nuova }, tr("Rimandata al {data}", { data: format(parseISO(nuova), "d MMM yyyy", { locale: dateFnsCampo() }) }), "la scadenza");
    },
    onDelete: () => setTaskToDelete(task),
  });

  const handleRefresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });

  /** Bacheca, calendario e agenda usano le stesse righe e le stesse caselle dell'agenda personale. */
  const modificabili = new Set(editableRows.map(task => task!.id));
  const riga: RigaLavoro = {
    statuses: statusOptions, gestibile: row => modificabili.has(row.id),
    persona: row => [row.assignee?.first_name, row.assignee?.last_name].filter(Boolean).join(" "),
    dataModificabile: row => isAdmin || !row.ufficio_id || row.created_by === user?.id,
    cambia: (row, field, value) => { void cambia(row, field, value); },
    apri: (row, messaggi) => openTask(row, messaggi),
  };
  const righe = aRighe ? [] : tasks.map((task): DashboardTask =>
    ({ ...task!, assignee: task!.assigned_profile, contatto: null, opportunita: null }));
  const commessaDi = (row: DashboardTask) => row.order?.order_code ?? "";
  const nuovaIl = solaLettura ? undefined : (giorno: string) => openNewTask({ assignedTo: user?.id ?? null, defaults: { due_date: giorno || null } });

  return (
    // Intestazione, linguette, aggiunta rapida e filtri stanno in due schede
    // invece di cinque: la tabella comincia sopra la piega.
    <Tabs
      value={activeTab}
      onValueChange={(v) => setActiveTab(v as "myday" | "all")}
      className="space-y-3"
    >
      {/* Su mobile niente riquadro: le linguette stanno da sole in cima. Da
          tablet nemmeno: era un riquadro con titolo, etichetta, descrizione
          e cinque bottoni sopra altri due riquadri. Ora è una riga. */}
      <div>
        {/* Il titolo solo quando la pagina è da sola: dentro «Attività» lo
            dice già la linguetta «Attività del team» qui sopra. */}
        <div className={cn("min-w-0", embedded && "hidden")}>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight">{tr("Attività")}</h1>
            {/* Toccabile: porta alle scadute. Su mobile sostituisce l'avviso
                a comparsa che diceva di andarle a cercare. */}
            {stats.overdue > 0 && (
              <button
                type="button"
                onClick={() => { setActiveTab("all"); setFilterStatus("overdue"); }}
                className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-xs font-medium text-destructive hover:bg-destructive/15"
              >
                {tr("{n} scadute", { n: stats.overdue })}
              </button>
            )}
          </div>
        </div>
        {/* Da sola (super admin, contabile): le approvazioni del cantiere, come in Attività dello staff. */}
        {!embedded && <div className="mt-3"><DaApprovareCantieri /></div>}
        {nellArea ? !showTeam && <NuovaAttivita crea={() => openNewTask({ assignedTo: user?.id ?? null })} spento={solaLettura} perche={creaTitle} altre={[
          ...(seesTeamTasks && !permissionsLoading ? [{ etichetta: tr("Analisi"), icona: BarChart2, onSelect: () => setViewMode("stats") }] : []),
          { etichetta: tr("Nuova attività per il team"), icona: Users, disabled: solaLettura, onSelect: () => openNewTask({ assignedTo: null }) },
          // Gli stati sono dell'azienda (company_task_statuses): li cambia chi ha «Personalizzazione» in modifica.
          ...(canEditSettingsCustomization ? [{ etichetta: tr("Stati delle attività"), icona: SlidersHorizontal, onSelect: () => setStatusSettingsOpen(true) }] : []),
          { etichetta: tr("Esporta questa pagina in CSV (Excel)"), icona: Download, disabled: vista === "stats" || isLoading || isError, onSelect: esportaCsv },
        ]} /> : <div className={cn("flex flex-wrap items-center justify-between gap-2", !embedded && "mt-3")}>
          {/* Dentro «Attività» la giornata personale è già la prima linguetta: qui sopra
              ripetuta, la Regia aveva due livelli di linguette e sembrava un'altra pagina
              (25/11/2026). Resta solo «Tutte le attività». */}
          {!embedded && <TabsList className="h-9 rounded-lg">
            <TabsTrigger value="myday"><span className="sm:hidden">{tr("Oggi")}</span><span className="hidden sm:inline">{tr("La mia giornata")}</span></TabsTrigger>
            <TabsTrigger value="all"><span className="sm:hidden">{tr("Tutte")}</span><span className="hidden sm:inline">{tr("Tutte le attività")}</span></TabsTrigger>
          </TabsList>}
          {/* Il cambio vista sta accanto alle linguette: nella riga dei filtri,
              con cinque nomi, mandava tutto a capo. */}
          {crmIndex && activeTab==="all" && <>
            {!isMobile && <>
              <Input ref={ricercaRef} aria-label="Cerca attività" className="h-9 min-w-40 flex-1" placeholder="Cerca attività…" value={searchText} onChange={e=>setSearchText(e.target.value)}/>
              <Button variant="outline" size="sm" aria-expanded={crmFilters} onClick={()=>setCrmFilters(v=>!v)}>Filtri{nFiltri ? " · "+nFiltri : ""}</Button>
              <VistiSalvate companyId={companyId} userId={user?.id} filtriCorrenti={filtriCorrenti} onApplica={applicaVista}/>
            </>}
            <Select value={vista} onValueChange={v=>{if(isViewMode(v))setViewMode(v)}}>
              <SelectTrigger aria-label="Vista CRM" className="h-9 w-36"><SelectValue/></SelectTrigger>
              <SelectContent>{VIEW_MODES.filter(m=>!isMobile||VISTE_MOBILE.includes(m.value)).map(m=><SelectItem key={m.value} value={m.value}>{tr(m.label)}</SelectItem>)}</SelectContent>
            </Select>
          </>}
          {!crmIndex && activeTab === "all" && (
            <TooltipProvider delayDuration={200}>
              <div className="flex max-w-full items-center gap-1 overflow-x-auto border-b" role="group" aria-label={tr("Vista")}>
                {VIEW_MODES.filter(m => !isMobile || VISTE_MOBILE.includes(m.value)).map((m) => (
                  <Tooltip key={m.value}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => {
                          if (showTeam) openTeamView(m.value);
                          setViewMode(m.value);
                        }}
                        aria-label={tr("Vista {nome}", { nome: tr(m.label).toLowerCase() })}
                        aria-pressed={!showTeam && vista === m.value}
                        className={taskViewButton}
                      >
                        <m.icon className="h-4 w-4" />
                        {/* Il nome della vista solo sugli schermi molto larghi:
                          con cinque nomi la riga dei filtri andava a capo. */}
                        <span className="inline">{tr(m.label)}</span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom" className="max-w-[220px] text-xs">
                      <p className="font-medium">{tr(m.label)}</p>
                      <p className="text-muted-foreground">{tr(m.descr)}</p>
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </TooltipProvider>
          )}
          {!showTeam && <>
          {/* Mobile: nell'elenco sta accanto alla ricerca, qui solo nella giornata. */}
          {activeTab !== "all" && <Button
            size="sm"
            className="tap-compact sm:hidden h-9 gap-1 px-3"
            disabled={solaLettura}
            data-silvio-passo="attivita" title={creaTitle}
            onClick={() => openNewTask({ assignedTo: user?.id ?? null })}
          >
            <Plus className="h-4 w-4" />
            {tr("Nuova")}
          </Button>}
          {/* Da tablet: una sola azione in evidenza. Per il team, stati ed
              esportazione (prima tre bottoni con la scritta) stanno nel «⋯»;
              le viste salvate sono passate accanto ai filtri che salvano. */}
          <div className={cn("hidden sm:flex items-center gap-2", activeTab !== "all" && "ml-auto")}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-8" aria-label={tr("Altre azioni")} title={tr("Altre azioni")}>
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {hasTeamView && seesTeamTasks && !permissionsLoading && <DropdownMenuItem onSelect={() => setViewMode("stats")}>
                  <BarChart2 className="me-2 size-4"/>{tr("Analisi")}
                </DropdownMenuItem>}
                <DropdownMenuItem disabled={solaLettura} onSelect={() => openNewTask({ assignedTo: null })}>
                  <Users className="me-2 size-4" />{tr("Nuova attività per il team")}
                </DropdownMenuItem>
                {/* Gli stati sono dell'azienda (company_task_statuses): li cambia chi ha
                    «Personalizzazione» in modifica, come nelle impostazioni. */}
                {canEditSettingsCustomization && (
                  <DropdownMenuItem onSelect={() => setStatusSettingsOpen(true)}>
                    <SlidersHorizontal className="me-2 size-4" />{tr("Stati delle attività")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={activeTab !== "all" || vista === "stats" || isLoading || isError} onSelect={esportaCsv}>
                  <Download className="me-2 size-4" />{tr("Esporta questa pagina in CSV (Excel)")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" className={BOTTONE_NUOVO} disabled={solaLettura} data-silvio-passo="attivita" title={creaTitle} onClick={() => openNewTask({ assignedTo: user?.id ?? null })}>
              <Plus className="size-3.5" />
              {tr("Nuova")}
            </Button>
          </div>
          </>}
        </div>}
      </div>

        <TabsContent value="myday">
          <MyDayView aggiungi={nuovaIl} />
        </TabsContent>

        <TabsContent value="all">
          {showTeam ? <BarraDellaPagina.Provider value={{ viste: selettore }}>{teamView}</BarraDellaPagina.Provider> : <div ref={cima} className="scroll-mt-20 space-y-3">

            <div className={nellArea ? "space-y-3" : "sm:space-y-2"}>
              <div className={cn("flex items-center gap-2 sm:flex-wrap", nellArea && "barra-attivita")}>
              {(!crmIndex || isMobile) && <div className={nellArea ? RICERCA_BARRA : "relative min-w-0 flex-1 sm:min-w-[220px] sm:max-w-md"}>
                <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  ref={ricercaRef}
                  aria-label={tr("Cerca attività")}
                  placeholder={isMobile ? tr("Cerca") : tr("Cerca attività...")}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  className="h-9 pe-9 ps-8 sm:h-8 md:text-xs"
                />
                {searchText ? <button type="button" onClick={() => { setSearchText(""); ricercaRef.current?.focus(); }} aria-label={tr("Pulisci ricerca")}
                  className="tap-compact absolute end-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
                  : <kbd aria-hidden className="pointer-events-none absolute end-2 top-1/2 grid h-5 min-w-5 -translate-y-1/2 place-items-center rounded bg-muted px-1 font-sans text-[11px] text-muted-foreground max-sm:hidden">/</kbd>}
              </div>}
              {hasTeamView && !crmIndex && !isMobile && (vista === "calendar" || vista === "agenda") &&
                <div role="group" aria-label={tr("Calendario")} className="flex items-center gap-0.5 rounded-lg border bg-background p-0.5">
                  {(["calendar","agenda"] as const).map(mode => <button key={mode} type="button" className={segmento}
                    aria-pressed={vista === mode} onClick={() => setViewMode(mode)}>
                    {tr(mode === "calendar" ? "Mese" : "Agenda")}
                  </button>)}
                </div>}
              {conDate && <Button variant={dal || al ? "scelta" : "outline"} size="sm"
                className={cn(comando, "max-sm:hidden")} aria-label={tr("Filtri") + " · " + tr("Scadenza")} aria-expanded={periodOpen || !!dal || !!al}
                onClick={() => { if (dal || al) periodStart.current?.focus(); else setPeriodOpen(v => !v); }}>
                <CalendarDays aria-hidden className="size-3.5"/>{tr("Scadenza")}
              </Button>}
              <Button
                variant="outline"
                size="sm"
                className="tap-compact sm:hidden h-9 shrink-0 gap-1.5 px-2.5"
                aria-label={tr("Filtri")}
                onClick={() => setFiltriAperti(true)}
              >
                <SlidersHorizontal className="h-4 w-4" />
                {nFiltri > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground">{nFiltri}</span>
                )}
              </Button>
              {!nellArea && <Button size="sm" className="tap-compact h-9 shrink-0 gap-1 px-3 sm:hidden" disabled={solaLettura} data-silvio-passo="attivita" title={creaTitle}
                onClick={() => openNewTask({ assignedTo: user?.id ?? null })}>
                <Plus className="h-4 w-4" />{tr("Nuova")}
              </Button>}
              {embedded && !crmIndex && <Button type="button" size="sm" variant="outline" aria-expanded={advanced} className={cn(comando, "hidden sm:flex", nFiltri > 0 && filtroScelto)} onClick={()=>setAdvanced(v=>!v)}>
                <SlidersHorizontal aria-hidden className="size-3.5"/>{tr("Filtri")}{nFiltri>0 && <span className="tabular-nums">{nFiltri}</span>}
              </Button>}
              <div className={crmIndex && !crmFilters ? "hidden":"hidden sm:contents"}>
              <div className={embedded&&!crmIndex&&!advanced?"hidden":nellArea?"order-last flex w-full flex-wrap items-center gap-2":"contents"}>
              <Select value={filterFonte} onValueChange={setFilterFonte}>
                <SelectTrigger className={cn("h-8 w-auto gap-1 text-xs", filterFonte !== FILTRI_DEFAULT.fonte && filtroScelto)} aria-label={tr("Filtro fonte")}><span className="text-muted-foreground">{tr("Fonte:")}</span> <SelectValue placeholder={tr("Tutte")} /></SelectTrigger>
                <SelectContent>
                  {FONTE_OPTIONS.map((o) => (<SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>))}
                </SelectContent>
              </Select>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className={cn("h-8 w-auto gap-1 text-xs", filterStatus !== FILTRI_DEFAULT.stato && filtroScelto)} aria-label={tr("Filtro stato")}><span className="text-muted-foreground">{tr("Stato:")}</span> <SelectValue placeholder={tr("Aperte")} /></SelectTrigger>
                <SelectContent>
                  {scelteStato.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filterPriority} onValueChange={setFilterPriority}>
                <SelectTrigger className={cn("h-8 w-auto gap-1 text-xs", filterPriority !== FILTRI_DEFAULT.priorita && filtroScelto)} aria-label={tr("Filtro priorità")}><span className="text-muted-foreground">{tr("Priorità:")}</span> <SelectValue placeholder={tr("Tutte")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutte")}</SelectItem>
                  <SelectItem value="bassa">{tr("Bassa")}</SelectItem>
                  <SelectItem value="normale">{tr("Normale")}</SelectItem>
                  <SelectItem value="alta">{tr("Alta")}</SelectItem>
                  <SelectItem value="urgente">{tr("Urgente")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={filterCategory} onValueChange={setFilterCategory}>
                <SelectTrigger className={cn("h-8 w-auto gap-1 text-xs", filterCategory !== FILTRI_DEFAULT.categoria && filtroScelto)} aria-label={tr("Filtro categoria")}><span className="text-muted-foreground">{tr("Categoria:")}</span> <SelectValue placeholder={tr("Tutte")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutte")}</SelectItem>
                  {Object.entries(ALL_CATEGORY_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{tr(label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {seesTeamTasks && (
                <Select value={filterAssignee} onValueChange={setFilterAssignee}>
                  <SelectTrigger className={cn("h-8 w-auto gap-1 text-xs", filterAssignee !== FILTRI_DEFAULT.assegnatario && filtroScelto)} aria-label={tr("Filtro responsabile")}><span className="text-muted-foreground">{tr("Responsabile:")}</span> <SelectValue placeholder={tr("Tutti")} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{tr("Tutti")}</SelectItem>
                    {assignees.map((a) => (
                      <SelectItem key={a.id} value={a.id}><span dir="auto">{a.name}</span></SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              </div>
              {/* Le viste salvate accanto ai filtri che salvano (erano in testata),
                  col conteggio: sotto i numeri andava su una riga da solo.
                  «Le mie» non c'è più: era la tendina Assegnatario col proprio nome. */}
              <div className="ml-auto flex items-center gap-2">
                {(isError || (filtriAttivi && filteredTotal !== totalTasks)) && <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{isError ? tr("Dati non disponibili") : tr("{n} di {totale}", { n: filteredTotal, totale: totalTasks })}</span>}
                {filtriAttivi && (
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={azzeraFiltri}>
                    {tr("Azzera filtri")}
                  </Button>
                )}
                {!crmIndex && <VistiSalvate
                  companyId={companyId}
                  userId={user?.id}
                  filtriCorrenti={filtriCorrenti}
                  onApplica={applicaVista}
                />}
                {nellArea && !isMobile && selettore}
              </div>
              </div>
              {nellArea && isMobile && selettore}
              </div>
              <div className="mt-2 min-w-0">
                {!isError && vista !== "stats" && <TaskStatCards {...stats}
                  activeFilter={filterStatus}
                  onFilterClick={handleStatFilterClick}
                />}
                {(dal || al) && <button type="button" title={tr("Rimuovi filtro data")} onClick={() => setPeriodo(periodoAgenda())}
                  className={cn("tap-compact mt-2 inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium sm:hidden", filtroScelto)}>
                  <CalendarDays aria-hidden className="size-3.5" />
                  {dal === al ? dataBreve(dal) : [dal && tr("Dal") + " " + dataBreve(dal), al && tr("Al") + " " + dataBreve(al)].filter(Boolean).join(" · ")}
                  <X aria-hidden className="size-3.5 opacity-60" />
                </button>}
              </div>
            </div>

            {conDate && (periodOpen || dal || al) && (
              <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/20 p-2 max-sm:hidden">
                <CampiPeriodo inizio={periodStart} oggi={todayKey} dal={dal} al={al} cambia={setPeriodo} />
                {(dal || al) && <Button size="sm" variant="ghost" className="px-2 text-xs" onClick={() => {setPeriodo(periodoAgenda());setPeriodOpen(false);}}>{tr("Rimuovi filtro data")}</Button>}
              </div>
            )}
            <Suspense fallback={<div role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">{tr("Carico la vista delle attività…")}</div>}>
            {/* Mentre arrivano le righe nuove quelle di prima si attenuano, ma solo se l'attesa si nota. */}
            <div aria-busy={inArrivo} className={cn("space-y-3 transition-opacity", inArrivo && "pointer-events-none opacity-60 delay-200")}>
            {isError ? <ErroreElenco riprova={() => { void refetch(); }} /> : isLoading ? <ElencoInArrivo /> : vista === "stats" && page?.report ? (
              <TaskStatsView report={page.report} scadute={stats.overdue} statuses={statusOptions} filtra={(campo, valore) => {
                ({ stato: setFilterStatus, priorita: setFilterPriority, categoria: setFilterCategory })[campo](valore);
                // Lo stato di partenza nasconde le chiuse: qui il numero le contava.
                if (campo !== "stato") setFilterStatus("all");
                setViewMode("list");
              }} />
            ) : filteredTasks.length === 0 && vista !== "calendar" ? (
              <div className="rounded-xl border bg-card p-8 text-center text-sm">
                <h3 className="font-medium">{tr(totalTasks > 0 ? "Nessuna attività con questi filtri" : "Nessuna attività")}</h3>
                <p className="mt-1 text-muted-foreground">{totalTasks > 0 ? tr("Ce ne sono {n} in tutto: allarga i filtri o azzerali.", { n: totalTasks }) : tr("Crea la tua prima attività per iniziare")}</p>
                {totalTasks > 0 ? <Button size="sm" variant="outline" className="mt-3" onClick={azzeraFiltri}>{tr("Azzera filtri")}</Button>
                  : <Button size="sm" variant="outline" className="mt-3 gap-1" disabled={solaLettura} data-silvio-passo="attivita" title={creaTitle} onClick={() => openNewTask({ assignedTo: user?.id ?? null })}><Plus className="size-4" />{tr("Nuova attività")}</Button>}
              </div>
            ) : vista === "stats" ? (
              <p role="status">{tr("Statistiche globali non disponibili. Aggiorna il servizio attività.")}</p>
            ) : vista === "agenda" ? (
              <TaskAgendaView righe={righe} riga={riga} commessa={commessaDi} aggiungi={nuovaIl} />
            ) : vista === "calendar" ? (
              <TaskCalendarView mese={month} cambiaMese={setMonth} righe={righe} riga={riga} commessa={commessaDi} aggiungi={nuovaIl} />
            ) : vista === "kanban" ? (
              <ProgettiBacheca righe={ordinaPerLavoro(righe, statusOptions)} riga={riga} progetto={commessaDi} totali={page?.columns} apriStato={setFilterStatus} chiuseSettimana={conChiuse}
                aggiungi={solaLettura ? undefined : status => openNewTask({ assignedTo: user?.id ?? null, defaults: { status } })}
                destinazioni={solaLettura ? undefined : {
                  persone: isAdmin && !crmIndex ? assignees.map(person => [person.id, person.name]) : [], commesse: [],
                  consentita: (row, meta) => meta === "day" ? riga.dataModificabile(row) : meta === "person" && isAdmin && !crmIndex && !row.ufficio_id,
                  pianifica: (row, meta, value) => riga.cambia(row, meta === "day" ? "due_date" : "assigned_to", value),
                }} />
            ) : isMobile ? (
              <Card className="divide-y overflow-hidden">
                {pageTasks.map((task) => (
                  <TaskGestures key={task.id} task={task} nextLabel={tr(getNextTaskStatusForQuickAction(task.status,statusOptions).label)} complete={()=>handleToggleComplete(task)} actions={canEditRow(task)?costruisciAzioni(task):undefined}>
                  <RigaAttivitaMobile readOnly={!canEditRow(task)}
                    key={task.id}
                    task={task}
                    statusOptions={statusOptions}
                    onSelect={() => openTask(task)}
                    onToggleComplete={() => handleToggleComplete(task)}
                  /></TaskGestures>
                ))}
              </Card>
            ) : (
              <>
                {!solaLettura && <BulkActionsBar key={JSON.stringify([...selezioneVisibile])} canAssign={isAdmin} companyId={companyId} busy={inCorso}
                  scelte={editableRows.filter(task => selezioneVisibile.has(task.id))} statusOptions={statusOptions} cambia={cambiaMolte} onClear={() => {
                    setSelectedIds(new Set());
                    // La barra sparisce insieme al pulsante premuto: chi usa la tastiera riparte dalla testata.
                    tabella.current?.querySelector<HTMLElement>("thead [role=checkbox]")?.focus({ preventScroll: true });
                  }} />}
                <Card className="overflow-hidden rounded-xl shadow-none">
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                    {/* Sotto i 1280px niente colonne Collegamento e Categoria: a 1024 la tabella
                        scorreva di lato dentro una pagina di 736 e lo Stato restava fuori. */}
                      <Table wrapperRef={tabella} wrapperClassName={cn("max-h-[max(560px,calc(100dvh-15rem))] scroll-mt-20", layout.pinned && "task-grid-pinned")}
                        className={crmIndex ? "min-w-[800px] text-xs [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:h-9"
                          : "min-w-[680px] xl:min-w-[860px] [&_td]:h-11 [&_td]:px-2 [&_td]:py-1 [&_th]:h-9 [&_th]:px-2 [&_th]:text-xs min-[1400px]:[&_td]:px-3 min-[1400px]:[&_th]:px-3"}>
                        {/* La riga sotto la testata è un'ombra: i bordi della tabella non seguono una testata fissa. */}
                        <TableHeader className="sticky top-0 z-10 bg-muted shadow-[inset_0_-1px_0_hsl(var(--border))]">
                          <TableRow className="group/testa border-0 hover:bg-transparent">
                            <TableHead className="w-10 !pe-0">
                              {!solaLettura && <Checkbox className="block" aria-label={tr("Seleziona attività della pagina")} disabled={!editableRows.length} checked={pageSelected > 0 && pageSelected < editableRows.length ? "indeterminate" : editableRows.length > 0 && pageSelected === editableRows.length} onCheckedChange={selectPage} />}
                            </TableHead>
                            {chiaviAttivita.map(testa)}
                            <TableHead className="w-10">
                              <div className="flex justify-end [&>button]:h-7 [&>button]:gap-1 [&>button]:border-transparent [&>button]:bg-transparent [&>button]:px-1.5 [&>button]:text-muted-foreground [&>button]:shadow-none">
                                <SceltaColonne colonne={colonneAttivita} compatto extra={
                                  <label className="flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm font-normal hover:bg-muted">
                                    <Checkbox checked={layout.pinned} onCheckedChange={layout.toggle} />{tr("Blocca titolo")}
                                  </label>
                                } />
                              </div>
                            </TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {/* Si scrive dove la riga finirà: in cima alla lista. */}
                          {!solaLettura && <TableRow className="focus-within:bg-primary/5 hover:bg-transparent">
                            <TableCell className="!pe-0" />
                            <TableCell colSpan={chiaviAttivita.length + 1}><TaskQuickAdd defaultAssignedTo={user?.id ?? null} /></TableCell>
                          </TableRow>}
                          <SortableContext items={pageTasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                            {pageTasks.map((task) => (
                              <TaskBranch key={task.id} row={branches.get(task.id)} company={companyId!}
                                scope={branchScope} columns={chiaviAttivita.length + 2}>
                              {branch => <SortableTaskRow compact={!!crmIndex} branch={branch}
                                task={task}
                                readOnly={!canEditRow(task)}
                                isSelected={selezioneVisibile.has(task.id)}
                                scegliendo={pageSelected > 0}
                                onToggleSelect={() => toggleSelect(task.id)}
                                onSelect={() => openTask(task)}
                                onToggleComplete={() => handleToggleComplete(task)}
                                dragDisabled={isDragDisabled}
                                statusOptions={statusOptions}
                                azioni={canEditRow(task) ? costruisciAzioni(task) : undefined}
                                colonne={chiaviAttivita}
                              />}
                              </TaskBranch>
                            ))}
                          </SortableContext>
                        </TableBody>
                      </Table>
                  </DndContext>
                </Card>
              </>
            )}
            </div>
            {!isLoading && !isError && vista !== "stats" && pageCount > 1 && (
              <nav aria-label={tr("Pagine delle attività")} className="flex flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">{tr("{inizio}–{fine} di {totale} attività", { inizio: pageIndex * pageSize + 1, fine: Math.min((pageIndex + 1) * pageSize, filteredTotal), totale: filteredTotal })}</p>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" className="h-8 gap-1 px-2.5 text-xs" disabled={pageIndex === 0} onClick={() => cambiaPagina(pageIndex - 1)}><ChevronLeft aria-hidden className="size-3.5 rtl:rotate-180" />{tr("Precedenti")}</Button>
                  <span className="text-xs tabular-nums text-muted-foreground">{pageIndex + 1} / {pageCount}</span>
                  <Button size="sm" variant="outline" className="h-8 gap-1 px-2.5 text-xs" disabled={pageIndex + 1 >= pageCount} onClick={() => cambiaPagina(pageIndex + 1)}>{tr("Successive")}<ChevronRight aria-hidden className="size-3.5 rtl:rotate-180" /></Button>
                </div>
              </nav>
            )}
            </Suspense>
          </div>}
        </TabsContent>

      {/* Stessi filtri anche su telefono, con il riepilogo sempre raggiungibile. */}
      <Sheet open={filtriAperti} onOpenChange={setFiltriAperti}>
        <SheetContent {...dopoFiltri} aria-describedby={undefined} side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl px-5 pb-6 max-sm:max-h-none max-sm:rounded-none">
          <SheetHeader className="text-left">
            <SheetTitle>{tr("Filtri")}</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-5">
            <GruppoScelte titolo={tr("Stato")} valore={filterStatus} scegli={setFilterStatus} scelte={scelteStato} />
            {conDate && <div role="group" aria-label={tr("Scadenza")} className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">{tr("Scadenza")}</p>
              <CampiPeriodo oggi={todayKey} dal={dal} al={al} cambia={setPeriodo} />
            </div>}
            <GruppoScelte titolo={tr("Priorità")} valore={filterPriority} scegli={setFilterPriority}
              scelte={[{ value: "all", label: tr("Tutte") }, ...PRIORITY_ORDER.map(p => ({ value: p, label: tr(PRIORITY_CONFIG[p].label) }))]} />
            {seesTeamTasks && <GruppoScelte titolo={tr("Di chi")} valore={filterAssignee} scegli={setFilterAssignee} scelte={[
              { value: "all", label: tr("Tutti") },
              ...(user?.id ? [{ value: user.id, label: tr("Le mie") }] : []),
              ...assignees.filter(a => a.id !== user?.id).map(a => ({ value: a.id, label: a.name })),
            ]} />}
            <GruppoScelte titolo={tr("Fonte")} valore={filterFonte} scegli={setFilterFonte} scelte={FONTE_OPTIONS.map(o => ({ value: o.value, label: tr(o.label) }))} />
            <GruppoScelte titolo={tr("Categoria")} valore={filterCategory} scegli={setFilterCategory}
              scelte={[{ value: "all", label: tr("Tutte") }, ...Object.entries(ALL_CATEGORY_LABELS).map(([value, label]) => ({ value, label: tr(label) }))]} />
          </div>
          <div className="sticky -bottom-6 mt-6 flex gap-2 border-t bg-background py-3">
            {filtriAttivi && (
              <Button variant="outline" className="h-11" onClick={azzeraFiltri}>{tr("Azzera")}</Button>
            )}
            <Button className="h-11 flex-1" onClick={() => setFiltriAperti(false)}>
              {tr("Mostra {n}", { n: filteredTotal })}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={!!taskToDelete} onOpenChange={(o) => { if (!o) setTaskToDelete(null); }}>
        <AlertDialogContent {...dopoElimina}>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare \"{titolo}\"?", { titolo: taskToDelete?.title ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{tr("Commenti, checklist e cronologia dell'attività vengono eliminati. Questa azione non può essere annullata.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { void eliminaTask(); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{tr("Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <TaskDialog workspace
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        task={editingTask}
        onSaved={handleRefresh}
        defaultAssignedTo={dialogDefaultAssignedTo}
      />

      {/* La scheda si rilegge da sola: resta aperta anche se l'attività esce dai filtri mentre la si modifica. */}
      {idAperta && companyId && <TaskById key={idAperta} id={idAperta} company={companyId} iniziale={aperta?.riga} messaggi={aperta?.messaggi}
        close={() => { setAperta(null); if (requestedTaskId) clearRequestedTask(); }} />}

      <TaskStatusSettingsDialog
        open={statusSettingsOpen}
        onOpenChange={setStatusSettingsOpen}
        statuses={statusOptions}
        onSave={saveStatuses}
        onReset={resetStatuses}
      />
    </Tabs>
  );
}

/** Dal–Al e i giorni più usati: sopra l'elenco da tablet, dentro «Filtri» sul telefono. */
function CampiPeriodo({ inizio, oggi, dal, al, cambia }: {
  inizio?: RefObject<HTMLInputElement>; oggi: string; dal: string; al: string; cambia: (periodo: { dal: string; al: string }) => void;
}) {
  const tr = useT();
  const giorno = (tra: number) => format(addDays(parseISO(oggi), tra), "yyyy-MM-dd");
  return <>
    <div className="grid min-w-0 max-w-md flex-auto grid-cols-2 gap-2">
      <label className="min-w-0 text-sm">{tr("Dal")}
        <Input ref={inizio} type="date" className="min-w-0" value={dal} onChange={e => cambia(periodoAgenda(e.target.value, al))} />
      </label>
      <label className="min-w-0 text-sm">{tr("Al")}
        <Input type="date" className="min-w-0" value={al} onChange={e => {
          const fine = e.target.value;
          cambia(periodoAgenda(fine && fine < dal ? fine : dal, fine));
        }} />
      </label>
    </div>
    <div className="flex flex-wrap gap-1">
      {([[0, 0, "Oggi"], [1, 1, "Domani"], [0, 6, "Prossimi 7 giorni"]] as const).map(([da, a, nome]) =>
        <Button key={nome} type="button" size="sm" variant="ghost" aria-pressed={dal === giorno(da) && al === giorno(a)}
          className="px-2 text-xs aria-pressed:bg-primary/10 aria-pressed:text-primary" onClick={() => cambia({ dal: giorno(da), al: giorno(a) })}>{tr(nome)}</Button>)}
    </div>
  </>;
}

/**
 * Su telefono la tabella (otto colonne, trascinamento, selezione multipla)
 * diventa una riga: il cerchio chiude, il resto apre il dettaglio, dove ci sono
 * stato, priorità, collegamenti e azioni.
 */
function RigaAttivitaMobile({ readOnly, task, statusOptions, onSelect, onToggleComplete }: {
  task: any;
  statusOptions: Parameters<typeof isTaskDoneStatus>[1];
  onSelect: () => void;
  readOnly: boolean;
  onToggleComplete: () => void;
}) {
  const tr = useT();
  const fatta = isTaskDoneStatus(task.status, statusOptions);
  const oggi = format(new Date(), "yyyy-MM-dd");
  const domani = format(addDays(new Date(), 1), "yyyy-MM-dd");
  const scadenza = task.due_date ? String(task.due_date).slice(0, 10) : null;
  const scaduta = !fatta && !isTaskBlockedStatus(task.status, statusOptions) && !!scadenza && scadenza < oggi;
  const quando = !scadenza ? null
    : scadenza === oggi ? tr("Oggi")
    : scadenza === domani ? tr("Domani")
    : dataBreve(scadenza, oggi);
  const chi = task.assigned_profile
    ? `${task.assigned_profile.first_name ?? ""} ${task.assigned_profile.last_name ? `${task.assigned_profile.last_name[0]}.` : ""}`.trim()
    : null;
  const pallino = task.priority === "urgente" || task.priority === "alta" ? PRIORITY_DOT[task.priority] : null;
  const ritardo = scaduta ? differenceInCalendarDays(parseISO(oggi), parseISO(scadenza)) : 0;

  return (
    <div onClick={onSelect} className={cn("flex items-center gap-3 px-3 py-1.5 active:bg-muted/60", fatta && "opacity-60")}>
      <button
        type="button"
        disabled={readOnly}
        onClick={(e) => { e.stopPropagation(); onToggleComplete(); }}
        aria-label={(fatta ? tr("Riapri attività") : tr("Segna come fatta")) + ": " + task.title}
        className="tap-compact -m-1.5 shrink-0 p-1.5"
      >
        {fatta
          ? <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          : <Circle className="h-5 w-5 text-muted-foreground" />}
      </button>
      <div className="min-w-0 flex-1">
        <button type="button" dir="auto" className={cn("tap-compact block !min-h-0 w-full truncate text-start text-sm font-medium", fatta && "line-through")}
          onClick={(e) => { e.stopPropagation(); onSelect(); }}>{task.title}</button>
        {(quando || chi || pallino || task.order?.order_code) && (
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {pallino && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", pallino)} />}
            {quando && <span className={cn("shrink-0 whitespace-nowrap", scaduta && "font-medium text-destructive")}>{quando}{ritardo > 0 && <><span aria-hidden> −{ritardo} {tr("gg")}</span><span className="sr-only"> {tr("Giorni di ritardo · {n}", { n: ritardo })}</span></>}</span>}
            {task.order?.order_code && <><span aria-hidden>·</span><span className="min-w-0 truncate">{task.order.order_code}</span></>}
            {(quando || task.order?.order_code) && chi && <span aria-hidden>·</span>}
            {chi && <span className="truncate" dir="auto">{chi}</span>}
          </p>
        )}
      </div>
    </div>
  );
}
