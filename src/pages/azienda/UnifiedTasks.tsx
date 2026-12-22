import { taskViewButton } from "@/components/attivita/taskViewStyles";
import {useTaskRefresh} from "@/hooks/useTaskRefresh";
import "@/components/tasks/task-editor-dialog.css";
import { useTableLayout } from "@/components/attivita/useTableLayout";
import { usePendingDelete } from "@/components/attivita/usePendingDelete";
import { TaskGestures } from "@/components/attivita/TaskGestures";
import { TaskBranch } from "@/components/attivita/TaskBranch";
import { useTaskSignals } from "@/hooks/useTaskSignals";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { platformTaskPage, type PlatformIndex } from "@/lib/attivita/platformTaskPage";
import { Fragment, type ReactNode, useState, useMemo, useCallback, useEffect, useRef, lazy, Suspense } from "react";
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
import { PRIORITY_CONFIG } from "@/lib/taskPriorities";
import { TASK_CATEGORY_LABELS as ALL_CATEGORY_LABELS } from "@/lib/taskCategories";
import { costruisciCsv, scaricaCsv } from "@/lib/csv";
import { VistiSalvate, type FiltriVista } from "@/components/attivita/VistiSalvate";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { fetchTaskPage, fetchTaskRows, TASK_PAGE_SIZE, EMPTY_TASK_STATS } from "@/lib/attivita/serverPage";
import { queryKeys } from "@/lib/queryKeys";
import { TASK_REVIEW_FILTER, TASK_COMPLETED_WEEK_FILTER } from "@/lib/attivita/statFilters";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Plus, ListTodo, Search, LayoutList, Kanban, CalendarDays, CalendarRange,
  BarChart2, Users, SlidersHorizontal, ArrowUp, ArrowDown, ArrowUpDown,
  Download, Circle, CheckCircle2, MoreHorizontal, ChevronLeft, ChevronRight,
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/useDebounce";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";




import { TaskDetailPanel } from "@/components/attivita/TaskDetailPanel";
import { format, addDays, parseISO, startOfDay, startOfMonth, endOfMonth, startOfWeek, endOfWeek } from "date-fns";
import { toast } from "sonner";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { TaskStatCards } from "@/components/tasks/TaskStatCards";
import { TaskDialog } from "@/components/tasks/TaskDialog";
import { BulkActionsBar } from "@/components/tasks/BulkActionsBar";
import { TaskStatusSettingsDialog } from "@/components/tasks/TaskStatusSettingsDialog";
import { MyDayView } from "@/components/attivita/MyDayView";
import { TaskQuickAdd } from "@/components/attivita/TaskQuickAdd";
import { useSearchParams } from "react-router-dom";
import { cn } from "@/lib/utils";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { useTaskLink } from "@/hooks/useTaskLink";
import { DaApprovareCantieri } from "@/components/campo/DaApprovareCantieri";
import {
  buildTaskStatusUpdate,
  getNextTaskStatusForQuickAction,
  getTaskStatusEventType,
  getTaskStatusTransitionDescription,
  isTaskDoneStatus, isTaskBlockedStatus,
  getTaskStatusLabel,
} from "@/lib/taskStatuses";

const TaskKanbanBoard = lazy(() => import("@/components/attivita/TaskKanbanBoard").then(module => ({ default: module.TaskKanbanBoard })));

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
const VIEW_MODES: Array<{ value: ViewMode; label: string; icon: typeof LayoutList; descr: string }> = [
  { value: "list", label: "Elenco", icon: LayoutList, descr: "Tabella ordinabile, selezione multipla e trascinamento" },
  { value: "kanban", label: "Bacheca", icon: Kanban, descr: "Colonne per stato, trascina per cambiare stato" },
  { value: "calendar", label: "Calendario", icon: CalendarDays, descr: "Attività sul mese, per scadenza" },
  { value: "agenda", label: "Agenda", icon: CalendarRange, descr: "Elenco per giorno, dalle più vicine" },
  { value: "stats", label: "Analisi", icon: BarChart2, descr: "Carico per persona, stato e priorità" },
];
const isViewMode = (v: string | null): v is ViewMode => !!v && VIEW_MODES.some((m) => m.value === v);
// Su telefono due viste sole, quelle che reggono uno schermo stretto: la lista
// e l'agenda per giorno. Kanban (colonne da scorrere di lato), calendario del
// mese e statistiche restano da tablet in su.
const VISTE_MOBILE: ViewMode[] = ["list", "agenda"];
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
  const [selectedTask, setSelectedTask] = useState<any>(null);
  const [statusSettingsOpen, setStatusSettingsOpen] = useState(false);
  const debouncedSearch = useDebounce(searchText, 300);
  const [sort, setSort] = useState<{ col: ColonnaOrdinabile; dir: "asc" | "desc" } | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<any>(null);
  const ricercaRef = useRef<HTMLInputElement>(null);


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
  const pageSize = TASK_PAGE_SIZE;
  const pageScope = JSON.stringify([vista, fromDay, toDay, companyId, user?.id, role, isAdmin, solaLettura, seesTeamTasks, filterStatus, filterPriority, filterCategory, filterFonte, filterAssignee, debouncedSearch, sort]);
  const [listPage, setListPage] = useState({ scope: "", index: 0 });
  const pageIndex = listPage.scope === pageScope ? listPage.index : 0;
  const todayKey = format(new Date(), "yyyy-MM-dd");
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const crmIndex = companyId===PLATFORM_ADMIN_COMPANY_ID && role==="super_admin" && seesTeamTasks ? platformIndex : undefined;
  const { data: page, isPending: pagePending, isFetching: pageFetching, isFetchedAfterMount, isError, refetch } = useQuery({
    queryKey: [...queryKeys.tasks.all, "unified-page", pageScope, pageIndex, todayKey, browserTimezone, crmIndex?.version, crmIndex?.statuses],
    queryFn: () => { const filters = {
      status: filterStatus, priority: filterPriority, category: filterCategory,
      source: filterFonte, assignee: filterAssignee, search: debouncedSearch.trim(),
      timezone: browserTimezone, scopeStats: "true", fromDay, toDay,
      report: String(vista === "stats"), columns: String(vista === "kanban"),
      sort: sort?.col ?? "", direction: sort?.dir ?? "asc",
    };
      return crmIndex ? platformTaskPage(crmIndex,filters,pageIndex*pageSize,todayKey)
        : fetchTaskPage(companyId!,seesTeamTasks,filters,pageIndex*pageSize,todayKey);
    },
    enabled: activeTab === "all" && !!companyId && !!user?.id && !permissionsLoading,
    refetchInterval: activeTab === "all" ? 30_000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const isLoading = pagePending || (pageFetching && !isFetchedAfterMount);
  const pageAuthorized = !permissionsLoading && !isLoading && !isError;
  const tasks = pageAuthorized ? page?.tasks ?? [] : [];
  const totalTasks = pageAuthorized ? page?.total ?? 0 : 0;
  const filteredTotal = pageAuthorized ? page?.filtered_total ?? 0 : 0;
  const pageCount = Math.max(1, Math.ceil(filteredTotal / pageSize));
  if (pageAuthorized && page && pageIndex >= pageCount) setListPage({ scope: pageScope, index: pageCount - 1 });
  const { data: linkedTasks = [], isPending: linkedTaskPending, isFetching: linkedTaskFetching, isError: linkedTaskError } = useQuery({
    queryKey: [...queryKeys.tasks.all, "unified-link", companyId, user?.id, seesTeamTasks, requestedTaskId],
    queryFn: () => fetchTaskRows(companyId!, [requestedTaskId!], seesTeamTasks),
    enabled: !!requestedTaskId && !!companyId && !!user?.id && !permissionsLoading,
  });
  const linkedAuthorized = !!requestedTaskId && !permissionsLoading && !linkedTaskPending && !linkedTaskFetching && !linkedTaskError;
  const authorizedTasks = useMemo(() => {
    const pageRows = tasks.filter(task => task.id !== requestedTaskId || linkedAuthorized);
    return [...pageRows, ...(linkedAuthorized ? linkedTasks.filter(link => !pageRows.some(task => task.id === link.id)) : [])];
  }, [tasks, linkedTasks, requestedTaskId, linkedAuthorized]);

  const requestedTask = useTaskLink(authorizedTasks, requestedTaskId, setSelectedTask);
  const clearRequestedTask = () => setSearchParams(previous => {
    const next = new URLSearchParams(previous); next.delete("attivita"); return next;
  }, { replace: true });

  const openTask = (task: typeof requestedTask) => {
    if (requestedTaskId && task?.id !== requestedTaskId) clearRequestedTask();
    setSelectedTask(task);
  };

  const observedStatuses = useMemo(
    () => pageAuthorized ? page?.statuses ?? [] : [],
    [page?.statuses, pageAuthorized],
  );
  const { statuses: statusOptions, saveStatuses, resetStatuses } = useTaskStatuses(companyId, observedStatuses);

  const assignees = (pageAuthorized ? page?.assignees ?? [] : []).filter(person =>
    !(isImpersonating && PLATFORM_ROLES.includes(role) && person.id === user?.id));
  const stats = pageAuthorized ? page?.stats ?? EMPTY_TASK_STATS : EMPTY_TASK_STATS;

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

  // Colonne a scelta (07/12/2026): l'ordinamento resta quello delle teste che c'era già.
  const colonneAttivita = useColonneTabella("attivita", [
    { chiave: "titolo", etichetta: tr("Titolo"), fissa: true, ancorata: "inizio" },
    { chiave: "assegnatario", etichetta: tr("Assegnatario") },
    { chiave: "collegamento", etichetta: tr("Collegamento") },
    { chiave: "categoria", etichetta: tr("Categoria") },
    { chiave: "priorita", etichetta: tr("Priorità") },
    { chiave: "scadenza", etichetta: tr("Scadenza") },
    { chiave: "stato", etichetta: tr("Stato") },
  ]);
  useTaskRefresh(embedded ? undefined : companyId,user?.id);
  const layout=useTableLayout(companyId+"-"+user?.id);
  const pendingDelete=usePendingDelete(JSON.stringify([companyId,user?.id,role,solaLettura]));
  const chiaviAttivita = colonneAttivita.colonne.map((c) => c.chiave);
  if(layout.pinned && chiaviAttivita.includes("titolo")) chiaviAttivita.unshift(...chiaviAttivita.splice(chiaviAttivita.indexOf("titolo"),1));
  const intestazione = (col: ColonnaOrdinabile, label: string) => {
    const attiva = sort?.col === col;
    const Icona = !attiva ? ArrowUpDown : sort!.dir === "asc" ? ArrowUp : ArrowDown;
    return (
      <button
        type="button"
        onClick={() => toggleSort(col)}
        className={cn("inline-flex items-center gap-1 whitespace-nowrap hover:text-foreground", attiva && "text-foreground font-semibold")}
        title={attiva ? (sort!.dir === "asc" ? tr("Ordine crescente (clicca per decrescente)") : tr("Ordine decrescente (clicca per togliere)")) : tr("Ordina per {colonna}", { colonna: label.toLowerCase() })}
        aria-sort={attiva ? (sort!.dir === "asc" ? "ascending" : "descending") : "none"}
      >
        {label}
        <Icona className={cn("h-3.5 w-3.5", !attiva && "opacity-40")} />
      </button>
    );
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
      { label: "Priorità", valore: (t) => PRIORITY_CONFIG[t.priority as keyof typeof PRIORITY_CONFIG]?.label ?? t.priority },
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

  const invalidaTask = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
    queryClient.invalidateQueries({ queryKey: ["my-task-count"] });
  };

  /**
   * Applica uno stato scelto (dal menu o dall'azione rapida) e offre "Annulla"
   * nel toast: chi segna "fatto" per sbaglio torna indietro con un click.
   * L'annullamento controlla la versione salvata e l'eventuale occorrenza generata.
   */
  const applicaStato = async (task: any, nuovoStato: string) => {
    if (!canEditRow(task) || nuovoStato === task.status || isTaskBlockedStatus(nuovoStato, statusOptions)) return;
    const updates = buildTaskStatusUpdate(nuovoStato, statusOptions);
    const scrittura = supabase.from("tasks").update(updates).eq("company_id", companyId!).eq("id", task.id);
    if (!isAdmin) scrittura.eq("assigned_to", user.id);
    if (task.updated_at) scrittura.eq("updated_at", task.updated_at);
    const { data: aggiornata, error } = await scrittura.select("updated_at").maybeSingle();
    if (error || !aggiornata) {
      invalidaTask();
      toast.error(tr("Stato non cambiato"), { description: error?.message ?? tr("L'attività è cambiata. Controlla lo stato aggiornato.") });
      return;
    }

    await logTaskActivity({
      companyId,
      userId: user?.id,
      taskId: task.id,
      taskTitle: task.title,
      eventType: getTaskStatusEventType(task.status, nuovoStato, statusOptions),
      description: getTaskStatusTransitionDescription(task.status, nuovoStato, statusOptions),
      changes: updates,
      beforeSnapshot: task,
      afterSnapshot: { ...task, ...updates },
    });

    // La prossima occorrenza di una ricorrente la crea il DB (trigger
    // trg_task_ricorrenza_prossima): vale da qui, dal kanban, dal pannello,
    // dalle azioni multiple, dal campo, da Silvio e dalle automazioni.

    invalidaTask();

    const ripristina = async () => {
      const indietro: TablesUpdate<"tasks"> = { status: task.status, completed_at: (task.completed_at as string | null | undefined) ?? null };
      const { data: esito, error: errUndo } = await supabase.rpc("annulla_stato_attivita", {
        p_id: task.id,
        p_versione: aggiornata.updated_at,
        p_stato: task.status,
        p_completata_il: indietro.completed_at,
      });
      if (errUndo) {
        invalidaTask();
        toast.error(tr("Annullamento non riuscito"), { description: errUndo.message });
        return;
      }
      await logTaskActivity({
        companyId, userId: user?.id, taskId: task.id, taskTitle: task.title,
        eventType: "task_status_changed",
        description: `ha annullato il cambio di stato (di nuovo ${getTaskStatusLabel(task.status, statusOptions)})`,
        changes: indietro, beforeSnapshot: { ...task, ...updates }, afterSnapshot: { ...task, ...indietro },
      });
      invalidaTask();
      const conservata = esito && typeof esito === "object" && "occorrenza_conservata" in esito && esito.occorrenza_conservata === true;
      toast.success(tr("Ripristinato"), { description: conservata
        ? tr("La prossima occorrenza è stata conservata.")
        : tr("\"{titolo}\" è di nuovo {stato}", { titolo: task.title, stato: tr(getTaskStatusLabel(task.status, statusOptions)) }) });
    };
    toast.success(tr("{stato}: {titolo}", { stato: isTaskDoneStatus(nuovoStato, statusOptions) ? tr("Completata") : tr(getTaskStatusLabel(nuovoStato, statusOptions)), titolo: task.title }), {
      duration: 8000,
      action: { label: tr("Annulla"), onClick: () => { void ripristina(); } },
    });
  };

  const handleToggleComplete = (task: any) =>
    applicaStato(task, getNextTaskStatusForQuickAction(task.status, statusOptions).value);

  /** Modifica di un campo singolo con toast; per la scadenza e la priorità dalla riga. */
  const aggiornaCampo = async (task: any, updates: TablesUpdate<"tasks">, messaggio: string, campo: string) => {
    if (!canEditRow(task)) return;
    const write = supabase.from("tasks").update(updates).eq("company_id", companyId!).eq("id", task.id);
    if (!isAdmin) write.eq("assigned_to", user.id);
    if (task.updated_at) write.eq("updated_at", task.updated_at);
    if ("assigned_to" in updates) {
      write.is("ufficio_id", null);
      if (task.assigned_to) write.eq("assigned_to", task.assigned_to);
      else write.is("assigned_to", null);
    }
    const { data: saved, error } = await write.select("id,updated_at").single();
    if (error) { invalidaTask(); toast.error(tr("Modifica non salvata"), { description: error.message }); return; }
    await logTaskActivity({
      companyId, userId: user?.id, taskId: task.id, taskTitle: task.title,
      eventType: "task_updated", description: `ha modificato ${campo}`,
      changes: updates, beforeSnapshot: task, afterSnapshot: { ...task, ...updates },
    });
    invalidaTask();
    if ("assigned_to" in updates) {
      void queryClient.invalidateQueries({queryKey: ["task-mail", companyId]});
      void queryClient.invalidateQueries({queryKey: ["task-children"]});
    }
    const field = "due_date" in updates ? "due_date" : "priority" in updates ? "priority" : "assigned_to";
    toast.success(messaggio,saved?.updated_at ? {duration:10000,action:{label:tr("Annulla"),onClick:async()=>{
      const {error}=await supabase.from("tasks").update({[field]:task[field]??null} as TablesUpdate<"tasks">).eq("company_id",companyId!).eq("id",task.id).eq("updated_at",saved.updated_at).select("id").single();
      if(error)toast.error(tr("Modifica non salvata"));
      invalidaTask();
      void queryClient.invalidateQueries({queryKey:["task-mail",companyId]});
      void queryClient.invalidateQueries({queryKey:["task-children"]});
    }}}:undefined);
  };

  const duplicaTask = async (task: any) => {
    const copia = {
      company_id: task.company_id ?? companyId,
      title: `${task.title} (copia)`,
      notes: task.notes ?? null,
      status: statusOptions.find((s) => s.stage === "todo")?.value ?? "da_fare",
      priority: task.priority ?? "normale",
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
    if (selectedTask?.id === task.id) setSelectedTask(null);
    invalidaTask();
    toast.success(tr("Attività eliminata"), { description: task.title });
    });
  };

  const costruisciAzioni = (task: any): AzioniRiga => ({
    onChangeStatus: (status) => { void applicaStato(task, status); },
    onChangePriority: (priority) => { void aggiornaCampo(task, { priority }, tr("Priorità: {priorita}", { priorita: priority }), "la priorità"); },
    onChangeDueDate: (date) => { void aggiornaCampo(task, { due_date: date }, date ? tr("Scadenza: {data}", { data: format(parseISO(date), "d MMM yyyy", { locale: dateFnsCampo() }) }) : tr("Scadenza rimossa"), "la scadenza"); },
    onAssign: isAdmin && !task.ufficio_id && !crmIndex ? async id => {
      if (!id || id === task.assigned_to) return;
      await aggiornaCampo(task, { assigned_to: id }, tr("Attività aggiornata"), "l'assegnatario");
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

  return (
    // Intestazione, linguette, aggiunta rapida e filtri stanno in due schede
    // invece di cinque: la tabella comincia sopra la piega.
    <Tabs
      value={activeTab}
      onValueChange={(v) => setActiveTab(v as "myday" | "all")}
      className={embedded ? "space-y-4" : "space-y-4"}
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
        <div className={cn("flex flex-wrap items-center justify-between gap-2", !embedded && "mt-3")}>
          {/* Dentro «Attività» la giornata personale è già la prima linguetta: qui sopra
              ripetuta, la Regia aveva due livelli di linguette e sembrava un'altra pagina
              (25/11/2026). Resta solo «Tutte le attività». */}
          <TabsList className={cn("h-9 rounded-lg", embedded && "hidden")}>
            <TabsTrigger value="myday"><span className="sm:hidden">{tr("Oggi")}</span><span className="hidden sm:inline">{tr("La mia giornata")}</span></TabsTrigger>
            <TabsTrigger value="all"><span className="sm:hidden">{tr("Tutte")}</span><span className="hidden sm:inline">{tr("Tutte le attività")}</span></TabsTrigger>
          </TabsList>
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
            hasTeamView ? (
              <div role="group" aria-label={tr("Vista")} className="grid w-full grid-cols-2 items-center gap-1 sm:flex sm:w-auto sm:max-w-full sm:flex-wrap">
                {VIEW_MODES.filter(m => m.value !== "stats" && m.value !== "agenda").map(m => {
                  const mode = isMobile && m.value === "calendar" ? "agenda" : m.value;
                  return <button type="button" key={m.value} className={taskViewButton}
                    title={tr(m.descr)}
                    aria-pressed={!showTeam && (vista === m.value || (m.value === "calendar" && vista === "agenda"))}
                    onClick={() => {
                      if (showTeam) openTeamView(mode);
                      setViewMode(mode);
                    }}><m.icon className="size-4"/>{tr(m.label)}</button>;
                })}
                {seesTeamTasks && !permissionsLoading && <>
                  <button type="button" className={taskViewButton} aria-pressed={showTeam && teamMode === "squadra"}
                    onClick={() => openTeamView("squadra")}><Users className="size-4"/>{tr("Persone")}</button>
                  {!showTeam && vista === "stats" && <span className="flex items-center gap-1 text-sm font-medium text-primary">
                    <BarChart2 className="size-4"/>{tr("Analisi")}
                  </span>}
                </>}
                {!showTeam && !isMobile && (vista === "calendar" || vista === "agenda") &&
                  <div className="flex rounded-lg bg-muted p-1">
                    {(["calendar","agenda"] as const).map(mode => <button key={mode} type="button"
                      className="rounded-md px-2 py-1 text-xs aria-pressed:bg-background aria-pressed:shadow-sm"
                      aria-pressed={vista === mode} onClick={() => setViewMode(mode)}>
                      {tr(mode === "calendar" ? "Mese" : "Agenda")}
                    </button>)}
                  </div>}
              </div>
            ) :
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
          {/* Mobile: l'unica azione, compatta, accanto alle linguette. */}
          <Button
            size="sm"
            className="tap-compact sm:hidden h-9 gap-1 px-3"
            disabled={solaLettura}
            title={creaTitle}
            onClick={() => openNewTask({ assignedTo: user?.id ?? null })}
          >
            <Plus className="h-4 w-4" />
            {tr("Nuova")}
          </Button>
          {/* Da tablet: una sola azione in evidenza. Per il team, stati ed
              esportazione (prima tre bottoni con la scritta) stanno nel «⋯»;
              le viste salvate sono passate accanto ai filtri che salvano. */}
          <div className={cn("hidden sm:flex items-center gap-2", activeTab !== "all" && "ml-auto")}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9" aria-label={tr("Altre azioni")}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {hasTeamView && seesTeamTasks && !permissionsLoading && <DropdownMenuItem onSelect={() => setViewMode("stats")}>
                  <BarChart2 className="me-2 size-4"/>{tr("Analisi")}
                </DropdownMenuItem>}
                <DropdownMenuItem disabled={solaLettura} onSelect={() => openNewTask({ assignedTo: null })}>
                  <Users className="mr-2 h-4 w-4" />{tr("Nuova attività per il team")}
                </DropdownMenuItem>
                {/* Gli stati sono dell'azienda (company_task_statuses): li cambia chi ha
                    «Personalizzazione» in modifica, come nelle impostazioni. */}
                {canEditSettingsCustomization && (
                  <DropdownMenuItem onSelect={() => setStatusSettingsOpen(true)}>
                    <SlidersHorizontal className="mr-2 h-4 w-4" />{tr("Stati delle attività")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={activeTab !== "all" || isLoading || isError} onSelect={esportaCsv}>
                  <Download className="mr-2 h-4 w-4" />{tr("Esporta questa pagina in CSV (Excel)")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" className="h-9 gap-2" disabled={solaLettura} title={creaTitle} onClick={() => openNewTask({ assignedTo: user?.id ?? null })}>
              <Plus className="h-4 w-4" />
              {tr("Nuova attività")}
            </Button>
          </div>
          </>}
        </div>
      </div>

        <TabsContent value="myday">
          <MyDayView senzaSaluto={embedded} onNewTask={() => openNewTask({ assignedTo: user?.id ?? null })} />
        </TabsContent>

        <TabsContent value="all">
          {showTeam ? teamView : <div className="space-y-3">

            <div className="sm:space-y-2">
              <div className="flex items-center gap-2 sm:flex-wrap">
              {(!crmIndex || isMobile) && <div className="relative min-w-0 flex-1 sm:min-w-[220px] sm:max-w-[440px]">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={ricercaRef}
                  placeholder={isMobile ? tr("Cerca") : tr("Cerca attività...  (tasto /)")}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>}
              {conDate && vista !== "agenda" && <Button variant={dal || al ? "secondary" : "outline"} size="sm"
                className="h-9 shrink-0 gap-1.5 px-2" aria-label={tr("Filtri") + " · " + tr("Scadenza")} aria-expanded={periodOpen || !!dal || !!al}
                onClick={() => { if (dal || al) periodStart.current?.focus(); else setPeriodOpen(v => !v); }}>
                <CalendarDays className="size-4"/><span className="hidden sm:inline">{tr("Scadenza")}</span>
                {(dal || al) && <span className="size-2 rounded-full bg-primary"/>}
              </Button>}
              <Button
                variant="outline"
                size="sm"
                className="tap-compact sm:hidden h-9 shrink-0 gap-1.5 px-3"
                onClick={() => setFiltriAperti(true)}
              >
                <SlidersHorizontal className="h-4 w-4" />
                {tr("Filtri")}
                {nFiltri > 0 && (
                  <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold leading-4 text-primary-foreground">{nFiltri}</span>
                )}
              </Button>
              {embedded && !crmIndex && <Button type="button" size="sm" variant="outline" aria-expanded={advanced} className="hidden gap-2 sm:flex" onClick={()=>setAdvanced(v=>!v)}>
                <SlidersHorizontal className="size-4"/>{tr("Filtri")}{nFiltri>0 && <span className="text-primary">{nFiltri}</span>}
              </Button>}
              <div className={crmIndex && !crmFilters ? "hidden":"hidden sm:contents"}>
              <div className={embedded&&!crmIndex&&!advanced?"hidden":"contents"}>
              <Select value={filterFonte} onValueChange={setFilterFonte}>
                <SelectTrigger className="w-full sm:w-auto h-9 gap-1" aria-label={tr("Filtro fonte")}><span className="text-muted-foreground">{tr("Fonte:")}</span> <SelectValue placeholder={tr("Tutte")} /></SelectTrigger>
                <SelectContent>
                  {FONTE_OPTIONS.map((o) => (<SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>))}
                </SelectContent>
              </Select>
              <Select value={filterStatus} onValueChange={setFilterStatus}>
                <SelectTrigger className="w-full sm:w-auto h-9 gap-1" aria-label={tr("Filtro stato")}><span className="text-muted-foreground">{tr("Stato:")}</span> <SelectValue placeholder={tr("Attive")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutte")}</SelectItem>
                  <SelectItem value="active">{tr("Attive")}</SelectItem>
                  <SelectItem value={TASK_REVIEW_FILTER}>{tr("In revisione")}</SelectItem>
                  <SelectItem value={TASK_COMPLETED_WEEK_FILTER}>{tr("Completate questa settimana")}</SelectItem>
                  {statusOptions.map((status) => (
                    <SelectItem key={status.value} value={status.value}>{tr(status.label)}</SelectItem>
                  ))}
                  <SelectItem value="expiring">{tr("Oggi e domani")}</SelectItem>
                  <SelectItem value="overdue">{tr("Scadute")}</SelectItem>
                  <SelectItem value="blocked-overdue">{tr("In attesa oltre termine")}</SelectItem>
                  <SelectItem value="undated">{tr("Senza data")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={filterPriority} onValueChange={setFilterPriority}>
                <SelectTrigger className="w-full sm:w-auto h-9 gap-1" aria-label={tr("Filtro priorità")}><span className="text-muted-foreground">{tr("Priorità:")}</span> <SelectValue placeholder={tr("Tutte")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutte")}</SelectItem>
                  <SelectItem value="bassa">{tr("Bassa")}</SelectItem>
                  <SelectItem value="normale">{tr("Normale")}</SelectItem>
                  <SelectItem value="alta">{tr("Alta")}</SelectItem>
                  <SelectItem value="urgente">{tr("Urgente")}</SelectItem>
                </SelectContent>
              </Select>
              <Select value={filterCategory} onValueChange={setFilterCategory}>
                <SelectTrigger className="w-full sm:w-auto h-9 gap-1" aria-label={tr("Filtro categoria")}><span className="text-muted-foreground">{tr("Categoria:")}</span> <SelectValue placeholder={tr("Tutte")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutte")}</SelectItem>
                  {Object.entries(ALL_CATEGORY_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{tr(label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {seesTeamTasks && (
                <Select value={filterAssignee} onValueChange={setFilterAssignee}>
                  <SelectTrigger className="w-full sm:w-auto h-9 gap-1" aria-label={tr("Filtro assegnatario")}><span className="text-muted-foreground">{tr("Assegnatario:")}</span> <SelectValue placeholder={tr("Tutti")} /></SelectTrigger>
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
                {(isError || filteredTotal !== totalTasks) && <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{isError ? tr("Dati non disponibili") : tr("{n} di {totale}", { n: filteredTotal, totale: totalTasks })}</span>}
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
              </div>
              </div>
              </div>
              <div className="mt-2 min-w-0">
                {!isLoading && !isError && <TaskStatCards compact={embedded || !!crmIndex || isMobile}
                  {...stats}
                  activeFilter={filterStatus}
                  onFilterClick={handleStatFilterClick}
                />}
              </div>
            </div>

            {conDate && (vista === "agenda" || periodOpen || dal || al) && (
              <div className="flex flex-wrap items-end gap-2 rounded-lg border bg-muted/20 p-2">
                <div className="grid min-w-0 max-w-md flex-auto grid-cols-2 gap-2">
                <label className="min-w-0 text-sm">{tr("Dal")}
                  <Input ref={periodStart} type="date" className="min-w-0" value={dal}
                    onChange={e => setPeriodo(periodoAgenda(e.target.value, al))} />
                </label>
                <label className="min-w-0 text-sm">{tr("Al")}
                  <Input type="date" className="min-w-0" value={al}
                    onChange={e => {
                      const end = e.target.value;
                      setPeriodo(periodoAgenda(end && end < dal ? end : dal, end));
                    }} />
                </label>
                </div>
                <div className="flex flex-wrap gap-1">
                  {([[0,0,tr("Oggi")],[1,1,tr("Domani")],[0,6,tr("Prossimi 7 giorni")]] as const).map(([start,end,label]) => {
                    const day = (offset: number) => format(addDays(parseISO(todayKey),offset),"yyyy-MM-dd");
                    const range = { dal: day(start), al: day(end) };
                    return <Button key={label} size="sm" variant="ghost" aria-pressed={dal === range.dal && al === range.al}
                      className="px-2 text-xs aria-pressed:bg-primary/10 aria-pressed:text-primary" onClick={() => setPeriodo(range)}>{label}</Button>;
                  })}
                  {(dal || al) && <Button size="sm" variant="ghost" className="px-2 text-xs" onClick={() => {setPeriodo(periodoAgenda());setPeriodOpen(false);}}>{tr("Rimuovi filtro data")}</Button>}
                </div>
              </div>
            )}
            <Suspense fallback={<div role="status" className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">{tr("Carico la vista delle attività…")}</div>}>
            {vista !== "list" && !page?.report && filteredTotal > pageSize && <p role="status" className="text-sm text-muted-foreground">{tr("Questa vista mostra la pagina corrente. Usa i controlli in fondo per le altre attività.")}</p>}
            {requestedTaskId && !linkedTaskPending && !isLoading && !isError && !requestedTask && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"><p>{tr("L’attività richiesta non è disponibile per questa azienda o per i tuoi permessi.")}</p><Button size="sm" variant="outline" onClick={clearRequestedTask}>{tr("Chiudi collegamento")}</Button></div>}
            {isError ? <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 p-4 text-sm"><p>{tr("Non riesco a caricare le attività. Non significa che siano assenti.")}</p><Button size="sm" variant="outline" onClick={() => refetch()}>{tr("Riprova attività")}</Button></div> : isLoading ? (
              <Card>
                <div className="divide-y">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-4 p-4">
                      <Skeleton className="h-4 w-4 rounded" />
                      <Skeleton className="h-4 flex-1 max-w-xs" />
                      <Skeleton className="h-4 w-24 hidden md:block" />
                      <Skeleton className="h-4 w-20 hidden lg:block" />
                      <Skeleton className="h-6 w-16 rounded-full" />
                      <Skeleton className="h-4 w-24" />
                      <Skeleton className="h-6 w-20 rounded-md" />
                    </div>
                  ))}
                </div>
              </Card>
            ) : vista === "stats" && page?.report ? (
              <TaskStatsView tasks={filteredTasks} report={page.report} />
            ) : filteredTasks.length === 0 && vista !== "calendar" ? (
              <Card>
                <CardContent className="p-6 text-center">
                  <ListTodo className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
                  {totalTasks > 0 ? (
                    <>
                      <h3 className="text-lg font-medium mb-1">{tr("Nessuna attività con questi filtri")}</h3>
                      <p className="text-muted-foreground mb-4">{tr("Ce ne sono {n} in tutto: allarga i filtri o azzerali.", { n: totalTasks })}</p>
                      <Button variant="outline" onClick={azzeraFiltri}>{tr("Azzera filtri")}</Button>
                    </>
                  ) : (
                    <>
                      <h3 className="text-lg font-medium mb-1">{tr("Nessuna attività")}</h3>
                      <p className="text-muted-foreground mb-4">{tr("Crea la tua prima attività per iniziare")}</p>
                      <Button disabled={solaLettura} title={creaTitle} onClick={() => openNewTask({ assignedTo: user?.id ?? null })}>
                        <Plus className="h-4 w-4 mr-2" /> {tr("Nuova Attività")}
                      </Button>
                    </>
                  )}
                </CardContent>
              </Card>
            ) : vista === "stats" ? (
              <p role="status">{tr("Statistiche globali non disponibili. Aggiorna il servizio attività.")}</p>
            ) : vista === "agenda" ? (
              <TaskAgendaView
                tasks={filteredTasks}
                onTaskSelect={openTask}
              />
            ) : vista === "calendar" ? (
              <TaskCalendarView currentMonth={month} setCurrentMonth={setMonth} readOnly={solaLettura}
                tasks={filteredTasks}
                onTaskSelect={openTask}
                onNewTaskForDate={(date) => {
                  openNewTask({ assignedTo: user?.id ?? null, defaults: { due_date: format(date, "yyyy-MM-dd") } });
                }}
              />
            ) : vista === "kanban" ? (
              <TaskKanbanBoard totals={page?.columns} onColumn={setFilterStatus} readOnly={solaLettura} admin={isAdmin}
                tasks={filteredTasks}
                statusOptions={statusOptions}
                onTaskSelect={openTask}
                onAddTaskToColumn={(status) => {
                  openNewTask({ assignedTo: user?.id ?? null, defaults: { status } });
                }}
              />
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
                {!solaLettura && <BulkActionsBar key={JSON.stringify([...selezioneVisibile])} canAssign={isAdmin} companyId={companyId} selectedIds={selezioneVisibile} onClear={() => setSelectedIds(new Set())} statusOptions={statusOptions} tasks={tasks} />}
                <Card className="overflow-hidden rounded-xl border-border/70 shadow-sm">
                  {/* Si scrive dove la riga finirà: in cima alla lista. */}
                  <div className="flex items-center justify-end gap-2 border-b p-2">
                    {!solaLettura && <div className="min-w-0 flex-1"><TaskQuickAdd defaultAssignedTo={user?.id ?? null} /></div>}
                    <SceltaColonne colonne={colonneAttivita} compatto extra={
                      <button type="button" className="w-full rounded-md px-2 py-2 text-start text-sm hover:bg-muted aria-pressed:bg-primary/10"
                        aria-pressed={layout.pinned} onClick={layout.toggle}>{layout.pinned && "✓ "}Blocca titolo</button>
                    } />
                  </div>
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                    {/* Sotto i 1280px niente colonne Collegamento e Categoria, niente
                        maniglia di trascinamento e celle più strette: a 1024 la tabella
                        da 800px scorreva di lato dentro una pagina di 736 e lo Stato
                        restava fuori. */}
                    <div className="overflow-x-auto">
                      <Table wrapperClassName={layout.pinned?"task-grid-pinned max-h-[68vh]":"max-h-[68vh]"} className={crmIndex ? "min-w-[800px] text-xs [&_td]:px-2 [&_td]:py-1 [&_th]:px-2 [&_th]:h-9" : "min-w-[680px] xl:min-w-[860px] [&_td]:py-1 [&_th]:h-10 [&_td]:px-2 [&_th]:px-2 xl:[&_td]:px-4 xl:[&_th]:px-4"}>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="hidden w-6 px-1 xl:table-cell" />
                            <TableHead className="w-10">
                              <Checkbox aria-label={tr("Seleziona attività della pagina")} disabled={!editableRows.length} checked={pageSelected > 0 && pageSelected < editableRows.length ? "indeterminate" : editableRows.length > 0 && pageSelected === editableRows.length} onCheckedChange={selectPage} />
                            </TableHead>
                            {chiaviAttivita.map((k) => <Fragment key={k}>{({
                              titolo: <TableHead className="task-grid-title" style={{...layout.style(k),position:"relative"}}>{intestazione("title", tr("Titolo"))}{layout.handle(k)}</TableHead>,
                              assegnatario: <TableHead style={{...layout.style(k),position:"relative"}}>{intestazione("assignee", tr("Assegnatario"))}{layout.handle(k)}</TableHead>,
                              collegamento: <TableHead style={{...layout.style(k),position:"relative"}} className={crmIndex?undefined:"hidden xl:table-cell"}>{crmIndex?"Contatto e storico":tr("Collegamento")}{layout.handle(k)}</TableHead>,
                              categoria: <TableHead style={{...layout.style(k),position:"relative"}} className="hidden xl:table-cell">{tr("Categoria")}{layout.handle(k)}</TableHead>,
                              priorita: <TableHead style={{...layout.style(k),position:"relative"}}>{intestazione("priority", tr("Priorità"))}{layout.handle(k)}</TableHead>,
                              scadenza: <TableHead style={{...layout.style(k),position:"relative"}}>{intestazione("due_date", tr("Scadenza"))}{layout.handle(k)}</TableHead>,
                              stato: <TableHead style={{...layout.style(k),position:"relative"}}>{intestazione("status", tr("Stato"))}{layout.handle(k)}</TableHead>,
                            } as Record<string, ReactNode>)[k]}</Fragment>)}
                            <TableHead className="w-10" />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          <SortableContext items={pageTasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                            {pageTasks.map((task) => (
                              <TaskBranch key={task.id} row={branches.get(task.id)} company={companyId!}
                                scope={branchScope} columns={chiaviAttivita.length + 3}>
                              {branch => <SortableTaskRow compact={!!crmIndex} branch={branch}
                                task={task}
                                readOnly={!canEditRow(task)}
                                isSelected={selezioneVisibile.has(task.id)}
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
                    </div>
                  </DndContext>
                </Card>
              </>
            )}
            {!isLoading && !isError && vista !== "stats" && pageCount > 1 && (
              <nav aria-label={tr("Pagine delle attività")} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
                <p className="text-xs tabular-nums text-muted-foreground" aria-live="polite">{tr("{inizio}–{fine} di {totale} attività", { inizio: pageIndex * pageSize + 1, fine: Math.min((pageIndex + 1) * pageSize, filteredTotal), totale: filteredTotal })}</p>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="outline" disabled={pageIndex === 0} onClick={() => setListPage({ scope: pageScope, index: pageIndex - 1 })}><ChevronLeft className="mr-1 h-4 w-4" />{tr("Precedenti")}</Button>
                  <span className="text-xs tabular-nums text-muted-foreground">{pageIndex + 1} / {pageCount}</span>
                  <Button size="sm" variant="outline" disabled={pageIndex + 1 >= pageCount} onClick={() => setListPage({ scope: pageScope, index: pageIndex + 1 })}>{tr("Successive")}<ChevronRight className="ml-1 h-4 w-4" /></Button>
                </div>
              </nav>
            )}
            </Suspense>
          </div>}
        </TabsContent>

      {/* Stessi filtri anche su telefono, con il riepilogo sempre raggiungibile. */}
      <Sheet open={filtriAperti} onOpenChange={setFiltriAperti}>
        <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-2xl px-4 pb-6">
          <SheetHeader className="text-left">
            <SheetTitle>{tr("Filtri")}</SheetTitle>
          </SheetHeader>
          <div className="mt-4 space-y-4">
            <GruppoScelte
              titolo={tr("Stato")}
              valore={filterStatus}
              onScegli={setFilterStatus}
              scelte={[
                { value: "active", label: tr("Attive") },
                { value: "overdue", label: stats.overdue > 0 ? tr("Scadute ({n})", { n: stats.overdue }) : tr("Scadute"), tono: "rosso" },
                { value: "expiring", label: tr("In scadenza") },
                { value: "undated", label: tr("Senza data") },
                { value: "blocked-overdue", label: tr("In attesa oltre termine") },
                { value: TASK_REVIEW_FILTER, label: tr("In revisione") },
                { value: TASK_COMPLETED_WEEK_FILTER, label: tr("Completate questa settimana") },
                ...statusOptions.map(s => ({value:s.value,label:tr(s.label)})),
                { value: "all", label: tr("Tutte") },
              ]}
            />
            <GruppoScelte
              titolo={tr("Priorità")}
              valore={filterPriority}
              onScegli={setFilterPriority}
              scelte={[
                { value: "all", label: tr("Tutte") },
                { value: "urgente", label: tr("Urgente") },
                { value: "alta", label: tr("Alta") },
                { value: "normale", label: tr("Normale") },
                { value: "bassa", label: tr("Bassa") },
              ]}
            />
            <GruppoScelte titolo={tr("Fonte:")} valore={filterFonte} onScegli={setFilterFonte}
              scelte={FONTE_OPTIONS.map(o => ({value:o.value,label:tr(o.label)}))}/>
            <GruppoScelte titolo={tr("Categoria")} valore={filterCategory} onScegli={setFilterCategory}
              scelte={[{value:"all",label:tr("Tutte")}, ...Object.entries(ALL_CATEGORY_LABELS).map(([value,label]) => ({value,label:tr(label)}))]}/>
            {seesTeamTasks && (
              <GruppoScelte
                titolo={tr("Di chi")}
                valore={filterAssignee}
                onScegli={setFilterAssignee}
                scelte={[
                  { value: "all", label: tr("Tutti") },
                  ...(user?.id ? [{ value: user.id, label: tr("Le mie") }] : []),
                  ...assignees.filter((a) => a.id !== user?.id).map((a) => ({ value: a.id, label: a.name })),
                ]}
              />
            )}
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
        <AlertDialogContent>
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

      <TaskDetailPanel
        task={!permissionsLoading && !isError && (activeTab !== "all" || pageAuthorized) && (!requestedTaskId || linkedAuthorized) && selectedTask?.company_id === companyId ? authorizedTasks.find(task => task.id === selectedTask.id) ?? null : null}
        onClose={() => { setSelectedTask(null); if (requestedTaskId) clearRequestedTask(); }}
      />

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

/** Una fila di scelte a pillola per il pannello filtri su mobile. */
function GruppoScelte({ titolo, valore, onScegli, scelte }: {
  titolo: string;
  valore: string;
  onScegli: (v: string) => void;
  scelte: { value: string; label: string; tono?: "rosso" }[];
}) {
  return (
    <div>
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">{titolo}</p>
      <div className="flex flex-wrap gap-2">
        {scelte.map((c) => {
          const attiva = valore === c.value;
          return (
            <button
              key={c.value}
              type="button"
              onClick={() => onScegli(c.value)}
              aria-pressed={attiva}
              className={cn(
                "tap-compact h-9 rounded-full border px-3.5 text-sm transition-colors",
                attiva
                  ? "border-primary bg-primary text-primary-foreground"
                  : c.tono === "rosso"
                    ? "border-destructive/30 text-destructive"
                    : "bg-background text-foreground",
              )}
            >
              <span dir="auto">{c.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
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
    : format(parseISO(scadenza), scadenza.slice(0,4) === oggi.slice(0,4) ? "d MMM" : "d MMM yyyy", { locale: dateFnsCampo() });
  const chi = task.assigned_profile
    ? `${task.assigned_profile.first_name ?? ""} ${task.assigned_profile.last_name ? `${task.assigned_profile.last_name[0]}.` : ""}`.trim()
    : null;
  const pallino = task.priority === "urgente" ? "bg-destructive" : task.priority === "alta" ? "bg-warning" : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === "Enter") onSelect(); }}
      className={cn("flex items-center gap-3 px-3 py-2.5 active:bg-muted/60", fatta && "opacity-60")}
    >
      <button
        type="button"
        disabled={readOnly}
        onClick={(e) => { e.stopPropagation(); onToggleComplete(); }}
        aria-label={fatta ? tr("Riapri attività") : tr("Segna come fatta")}
        className="tap-compact -m-1.5 shrink-0 p-1.5"
      >
        {fatta
          ? <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          : <Circle className="h-5 w-5 text-muted-foreground" />}
      </button>
      <div className="min-w-0 flex-1">
        <p dir="auto" className={cn("truncate text-sm font-medium", fatta && "line-through")}>{task.title}</p>
        {(quando || chi || pallino) && (
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            {pallino && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", pallino)} />}
            {quando && <span className={cn(scaduta && "font-medium text-destructive")}>{quando}</span>}
            {quando && chi && <span aria-hidden>·</span>}
            {chi && <span className="truncate" dir="auto">{chi}</span>}
          </p>
        )}
      </div>
    </div>
  );
}
