import { Fragment, type ReactNode, useState, useMemo, useCallback, useEffect, useRef } from "react";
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
import { PRIORITY_ORDER, PRIORITY_CONFIG } from "@/lib/taskPriorities";
import { TASK_CATEGORY_LABELS as ALL_CATEGORY_LABELS } from "@/lib/taskCategories";
import { costruisciCsv, scaricaCsv } from "@/lib/csv";
import { VistiSalvate, type FiltriVista } from "@/components/attivita/VistiSalvate";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import { loadArchivedOrderIds, excludeArchivedOrders } from "@/lib/orders/archivedOrderScope";
import { queryKeys } from "@/lib/queryKeys";
import { isDashboardTaskOverdue, loadDashboardRows } from "@/lib/attivita/dashboardTasks";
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
  Download, Circle, CheckCircle2, MoreHorizontal,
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
import { TaskKanbanBoard } from "@/components/attivita/TaskKanbanBoard";
import { TaskCalendarView } from "@/components/attivita/TaskCalendarView";
import { TaskAgendaView } from "@/components/attivita/TaskAgendaView";
import { TaskStatsView } from "@/components/attivita/TaskStatsView";
import { TaskDetailPanel } from "@/components/attivita/TaskDetailPanel";
import { format, isAfter, isBefore, addHours, startOfWeek, addDays, parseISO, startOfDay } from "date-fns";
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
  isTaskDoneStatus,
  isTaskBlockedStatus,
  getTaskStatusLabel,
} from "@/lib/taskStatuses";

type ColonnaOrdinabile = "title" | "assignee" | "priority" | "due_date" | "status";


const FONTE_OPTIONS = [
  { value: "all", label: "Tutte le fonti" },
  { value: "cantieri", label: "Cantieri & Lavori" },
  { value: "marketing", label: "Marketing & Vendita" },
];

const MARKETING_CATEGORIES = ["marketing", "contatti", "opportunita"];

type UnifiedTasksProps = {
  embedded?: boolean;
  initialTab?: "myday" | "all";
};

const PLATFORM_ROLES = ["super_admin", "platform_admin", "platform_support", "platform_viewer"];

type ViewMode = "list" | "kanban" | "calendar" | "agenda" | "stats";
const VIEW_MODES: Array<{ value: ViewMode; label: string; icon: typeof LayoutList; descr: string }> = [
  { value: "list", label: "Lista", icon: LayoutList, descr: "Tabella ordinabile, selezione multipla e trascinamento" },
  { value: "kanban", label: "Kanban", icon: Kanban, descr: "Colonne per stato, trascina per cambiare stato" },
  { value: "calendar", label: "Calendario", icon: CalendarDays, descr: "Attività sul mese, per scadenza" },
  { value: "agenda", label: "Agenda", icon: CalendarRange, descr: "Elenco per giorno, dalle più vicine" },
  { value: "stats", label: "Statistiche", icon: BarChart2, descr: "Carico per persona, stato e priorità" },
];
const isViewMode = (v: string | null): v is ViewMode => !!v && VIEW_MODES.some((m) => m.value === v);
// Su telefono due viste sole, quelle che reggono uno schermo stretto: la lista
// e l'agenda per giorno. Kanban (colonne da scorrere di lato), calendario del
// mese e statistiche restano da tablet in su.
const VISTE_MOBILE: ViewMode[] = ["list", "agenda"];
const FILTRI_DEFAULT = { stato: "active", priorita: "all", categoria: "all", fonte: "all", assegnatario: "all" };

export default function UnifiedTasks({ embedded = false, initialTab = "myday" }: UnifiedTasksProps = {}) {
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
  const vista: ViewMode = isMobile && !VISTE_MOBILE.includes(viewMode) ? "list" : viewMode;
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
      metti("vista", viewMode, "list");
      metti("stato", filterStatus, FILTRI_DEFAULT.stato);
      metti("fonte", filterFonte, FILTRI_DEFAULT.fonte);
      metti("assegnatario", filterAssignee, FILTRI_DEFAULT.assegnatario);
      metti("priorita", filterPriority, FILTRI_DEFAULT.priorita);
      metti("categoria", filterCategory, FILTRI_DEFAULT.categoria);
      metti("q", searchText, "");
      return next;
    }, { replace: true });
  }, [viewMode, filterStatus, filterFonte, filterAssignee, filterPriority, filterCategory, searchText, setSearchParams]);

  const filtriAttivi =
    filterStatus !== FILTRI_DEFAULT.stato || filterPriority !== FILTRI_DEFAULT.priorita || filterCategory !== FILTRI_DEFAULT.categoria ||
    filterFonte !== FILTRI_DEFAULT.fonte || filterAssignee !== FILTRI_DEFAULT.assegnatario || !!searchText;
  /** Quanti filtri sono cambiati (la ricerca no: si vede gia' nel campo). */
  const nFiltri = [
    filterStatus !== FILTRI_DEFAULT.stato, filterPriority !== FILTRI_DEFAULT.priorita,
    filterCategory !== FILTRI_DEFAULT.categoria, filterFonte !== FILTRI_DEFAULT.fonte,
    filterAssignee !== FILTRI_DEFAULT.assegnatario,
  ].filter(Boolean).length;
  const [filtriAperti, setFiltriAperti] = useState(false);
  const azzeraFiltri = () => {
    setFilterStatus(FILTRI_DEFAULT.stato); setFilterPriority(FILTRI_DEFAULT.priorita); setFilterCategory(FILTRI_DEFAULT.categoria);
    setFilterFonte(FILTRI_DEFAULT.fonte); setFilterAssignee(FILTRI_DEFAULT.assegnatario); setSearchText("");
  };

  /** La fotografia dei filtri: è quello che una vista salva e riapre. */
  const filtriCorrenti: FiltriVista = {
    vista: viewMode, stato: filterStatus, priorita: filterPriority, categoria: filterCategory,
    fonte: filterFonte, assegnatario: filterAssignee, ricerca: searchText, ordina: sort,
  };
  const applicaVista = (f: FiltriVista) => {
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
        await supabase.from("tasks").update({ sort_order: u.sort_order }).eq("id", u.id);
      }
    },
    onError: () => toast.error(tr("Errore nel salvataggio dell'ordine")),
  });

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    setSelectedIds(tutteVisibiliSelezionate ? new Set() : new Set(filteredTasks.map((task) => task.id)));
  };

  const { data: tasks = [], isLoading, isError, refetch } = useQuery({
    queryKey: [...queryKeys.tasks.all, "unified", companyId, seesTeamTasks, user?.id],
    queryFn: async () => {
      if (!companyId) return [];
      const archivedIds = await loadArchivedOrderIds(companyId);
      const rawTasks = await loadDashboardRows((from, to) => {
      let q = supabase
        .from((seesTeamTasks ? "tasks" : "tasks_personali_e_aree") as "tasks")
        .select(`
          *,
          assigned_profile:profiles!tasks_assigned_to_fkey(first_name, last_name),
          order:orders!tasks_order_id_fkey(description, order_code),
          stock_item:warehouse_stock!tasks_stock_item_id_fkey(name),
          cost:company_costs!tasks_cost_id_fkey(name, amount),
          contact:marketing_contacts!tasks_contact_id_fkey(first_name, last_name),
          opportunity:marketing_opportunities!tasks_opportunity_id_fkey(name, value)
        `)
        .eq("company_id", companyId)
        .order("sort_order", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id").range(from, to);
      // Senza "Attività del team": scoping alle proprie (personal-first)

      q = excludeArchivedOrders(q, archivedIds, "order_id");
      return q;
      });
      const creatorIds = [...new Set(rawTasks.map((task: any) => task.created_by).filter(Boolean))];
      if (creatorIds.length === 0) return rawTasks;

      const profiles = [];
      for (let offset = 0; offset < creatorIds.length; offset += 250) {
        const { data, error } = await supabase.from("profiles").select("id, first_name, last_name")
          .eq("company_id", companyId).in("id", creatorIds.slice(offset, offset + 250));
        if (error) throw error;
        profiles.push(...(data ?? []));
      }

      const creators = new Map((profiles || []).map((profile: any) => [profile.id, profile]));
      return rawTasks.map((task: any) => ({
        ...task,
        creator_profile: creators.get(task.created_by) || null,
      }));
    },
    enabled: !!companyId && !!user?.id && !permissionsLoading,
    refetchInterval: activeTab === "all" ? 30_000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  const requestedTaskId = searchParams.get("attivita");
  const requestedTask = useTaskLink(tasks, requestedTaskId, setSelectedTask);
  const clearRequestedTask = () => setSearchParams(previous => {
    const next = new URLSearchParams(previous); next.delete("attivita"); return next;
  }, { replace: true });

  const openTask = (task: typeof requestedTask) => {
    if (requestedTaskId && task?.id !== requestedTaskId) clearRequestedTask();
    setSelectedTask(task);
  };

  const observedStatuses = useMemo(
    () => Array.from(new Set(tasks.map((task: any) => task.status).filter(Boolean))),
    [tasks],
  );
  const { statuses: statusOptions, saveStatuses, resetStatuses } = useTaskStatuses(companyId, observedStatuses);

  useEffect(() => {
    if (!selectedTask) return;
    const freshTask = tasks.find((task: any) => task.id === selectedTask.id);
    if (freshTask) setSelectedTask(freshTask);
  }, [tasks, selectedTask?.id]);

  // Extract unique assignees for filter
  // Exclude the current user if they are impersonating (superadmin doesn't belong to this company)
  const assignees = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    tasks.forEach((t) => {
      if (t.assigned_profile && t.assigned_to) {
        // Skip the impersonating superadmin — they don't belong to this company
        if (isImpersonating && PLATFORM_ROLES.includes(role) && t.assigned_to === user?.id) return;
        map.set(t.assigned_to, {
          id: t.assigned_to,
          name: `${t.assigned_profile.first_name} ${t.assigned_profile.last_name}`,
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [tasks, isImpersonating, role, user?.id]);

  const now = startOfDay(new Date());
  const in48h = addHours(now, 48);
  const weekStart = startOfWeek(now, { weekStartsOn: 1 });

  const stats = useMemo(() => {
    const isDone = (task: any) => isTaskDoneStatus(task.status, statusOptions);
    const active = tasks.filter((t) => !isDone(t)).length;
    const inReview = tasks.filter((t) => statusOptions.find((status) => status.value === t.status)?.stage === "review").length;
    const expiring = tasks.filter((t) => !isDone(t) && !isTaskBlockedStatus(t.status, statusOptions) && t.due_date && !isBefore(parseISO(t.due_date.slice(0, 10)), now) && isBefore(new Date(t.due_date), in48h)).length;
    const overdue = tasks.filter(t => isDashboardTaskOverdue(t, now, statusOptions)).length;
    const completedThisWeek = tasks.filter((t) => isDone(t) && t.completed_at && isAfter(new Date(t.completed_at), weekStart)).length;
    return { active, inReview, expiring, overdue, completedThisWeek };
  }, [tasks, statusOptions]);

  // Toast notifica al primo caricamento se ci sono task scaduti
  // Una volta per sessione e per giorno (non a ogni apertura della Regia):
  // il numero di scadute è già nel badge in testa e nella card "Scadute".
  const notifiedRef = useRef(false);
  useEffect(() => {
    if (notifiedRef.current || tasks.length === 0 || isMobile) return;
    const chiave = `regia-scadute-avvisate:${companyId}:${format(new Date(), "yyyy-MM-dd")}`;
    let giaAvvisato = false;
    try { giaAvvisato = sessionStorage.getItem(chiave) === "1"; } catch { /* storage non disponibile */ }
    if (stats.overdue > 0 && !giaAvvisato) {
      notifiedRef.current = true;
      try { sessionStorage.setItem(chiave, "1"); } catch { /* ignora */ }
      toast.warning(
        tr(stats.overdue === 1 ? "{n} attività scaduta" : "{n} attività scadute", { n: stats.overdue }),
        {
          description: tr("Clicca su \"Scadute\" per visualizzarle"),
          duration: 6000,
          action: { label: tr("Vedi"), onClick: () => { setActiveTab("all"); setFilterStatus("overdue"); } },
        }
      );
    }
  }, [tasks, stats.overdue, companyId, isMobile]);

  const handleStatFilterClick = useCallback((filter: "active" | "expiring" | "overdue" | "done") => {
    setActiveTab("all");
    if (filter === "done") {
      const chiuso = statusOptions.find((s) => s.stage === "done")?.value ?? "completata";
      setFilterStatus(chiuso);
      return;
    }
    setFilterStatus(filter);
  }, [statusOptions]);

  const filteredTasks = useMemo(() => {
    const now = startOfDay(new Date());
    const in48h = addHours(now, 48);
    return tasks.filter((t) => {
      const isDone = isTaskDoneStatus(t.status, statusOptions);
      if (filterStatus === "active" && isDone) return false;
      if (filterStatus === "overdue") {
        if (!isDashboardTaskOverdue(t, now, statusOptions)) return false;
      } else if (filterStatus === "expiring") {
        if (isDone || isTaskBlockedStatus(t.status, statusOptions) || !t.due_date) return false;
        const d = parseISO(t.due_date.slice(0, 10));
        if (isBefore(d, now) || !isBefore(d, in48h)) return false;
      } else if (filterStatus !== "all" && filterStatus !== "active" && t.status !== filterStatus) return false;
      if (filterPriority !== "all" && t.priority !== filterPriority) return false;
      if (filterCategory !== "all" && t.category !== filterCategory) return false;
      if (filterFonte === "marketing" && !MARKETING_CATEGORIES.includes(t.category)) return false;
      if (filterFonte === "cantieri" && MARKETING_CATEGORIES.includes(t.category)) return false;
      if (filterAssignee !== "all" && t.assigned_to !== filterAssignee) return false;
      if (debouncedSearch) {
        const q = debouncedSearch.toLowerCase();
        const assegnatario = t.assigned_profile ? `${t.assigned_profile.first_name ?? ""} ${t.assigned_profile.last_name ?? ""}`.toLowerCase() : "";
        const commessa = `${t.order?.order_code ?? ""} ${t.order?.description ?? ""}`.toLowerCase();
        if (!t.title?.toLowerCase().includes(q) && !t.notes?.toLowerCase().includes(q) && !assegnatario.includes(q) && !commessa.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, filterStatus, filterPriority, filterCategory, filterFonte, filterAssignee, debouncedSearch, statusOptions]);

  const selezioneVisibile = new Set(
    filteredTasks.filter((task) => selectedIds.has(task.id)).map((task) => task.id),
  );
  const tutteVisibiliSelezionate = filteredTasks.length > 0 && selezioneVisibile.size === filteredTasks.length;

  // Senza ordinamento per colonna resta attivo il trascinamento.
  const sortedTasks = useMemo(() => {
    if (!sort) return filteredTasks;
    const nome = (t: any) => t.assigned_profile ? `${t.assigned_profile.last_name ?? ""} ${t.assigned_profile.first_name ?? ""}`.trim().toLowerCase() : "";
    const ordineStato = (t: any) => statusOptions.find((s) => s.value === t.status)?.order ?? 999;
    const cmp = (a: any, b: any) => {
      switch (sort.col) {
        case "title": return (a.title ?? "").localeCompare(b.title ?? "", "it");
        case "assignee": return nome(a).localeCompare(nome(b), "it") || (nome(a) ? 0 : 1) - (nome(b) ? 0 : 1);
        case "priority": return PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority);
        case "due_date": {
          if (!a.due_date && !b.due_date) return 0;
          if (!a.due_date) return 1; // senza scadenza sempre in fondo
          if (!b.due_date) return -1;
          return String(a.due_date).localeCompare(String(b.due_date));
        }
        case "status": return ordineStato(a) - ordineStato(b);
        default: return 0;
      }
    };
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...filteredTasks].sort((a, b) => {
      const r = cmp(a, b);
      // le "senza scadenza" restano in fondo anche in ordine decrescente
      if (sort.col === "due_date" && (!a.due_date || !b.due_date)) return r;
      return r * dir;
    });
  }, [filteredTasks, sort, statusOptions]);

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
  const chiaviAttivita = colonneAttivita.colonne.map((c) => c.chiave);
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
  const isDragDisabled = filtriAttivi || !!debouncedSearch || !!sort;

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    // Reorder within the full task list so sort_order stays consistent across all tasks
    const oldIndex = tasks.findIndex((t) => t.id === active.id);
    const newIndex = tasks.findIndex((t) => t.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(tasks, oldIndex, newIndex);
    const updates = reordered.map((t, i) => ({ id: t.id, sort_order: i + 1 }));
    reorderMutation.mutate(updates, {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all }),
    });
  }, [tasks, reorderMutation, queryClient]);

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
  }, [openNewTask, user?.id]);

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
    if (nuovoStato === task.status) return;
    const updates = buildTaskStatusUpdate(nuovoStato, statusOptions);
    const scrittura = supabase.from("tasks").update(updates).eq("id", task.id);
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
    const { error } = await supabase.from("tasks").update(updates).eq("id", task.id);
    if (error) { toast.error(tr("Modifica non salvata"), { description: error.message }); return; }
    await logTaskActivity({
      companyId, userId: user?.id, taskId: task.id, taskTitle: task.title,
      eventType: "task_updated", description: `ha modificato ${campo}`,
      changes: updates, beforeSnapshot: task, afterSnapshot: { ...task, ...updates },
    });
    invalidaTask();
    toast.success(messaggio);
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
    const { error } = await supabase.from("tasks").delete().eq("id", task.id);
    if (error) { toast.error(tr("Eliminazione non riuscita"), { description: error.message }); return; }
    if (selectedTask?.id === task.id) setSelectedTask(null);
    invalidaTask();
    toast.success(tr("Attività eliminata"), { description: task.title });
  };

  const costruisciAzioni = (task: any): AzioniRiga => ({
    onChangeStatus: (status) => { void applicaStato(task, status); },
    onChangePriority: (priority) => { void aggiornaCampo(task, { priority }, tr("Priorità: {priorita}", { priorita: priority }), "la priorità"); },
    onChangeDueDate: (date) => { void aggiornaCampo(task, { due_date: date }, date ? tr("Scadenza: {data}", { data: format(parseISO(date), "d MMM yyyy", { locale: dateFnsCampo() }) }) : tr("Scadenza rimossa"), "la scadenza"); },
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
      const base = task.due_date ? parseISO(String(task.due_date).slice(0, 10)) : startOfDay(new Date());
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
            dice già la linguetta «Regia attività» qui sopra. */}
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
          {activeTab === "all" && (
            <TooltipProvider delayDuration={200}>
              <div className="flex rounded-md border overflow-hidden ml-auto" role="group" aria-label={tr("Vista")}>
                {VIEW_MODES.filter((m) => !isMobile || VISTE_MOBILE.includes(m.value)).map((m) => (
                  <Tooltip key={m.value}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => setViewMode(m.value)}
                        aria-label={tr("Vista {nome}", { nome: tr(m.label).toLowerCase() })}
                        aria-pressed={vista === m.value}
                        className={cn(
                        "tap-compact flex items-center gap-1.5 px-2.5 py-2 text-xs transition-colors",
                        vista === m.value ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted"
                        )}
                      >
                        <m.icon className="h-4 w-4" />
                        {/* Il nome della vista solo sugli schermi molto larghi:
                          con cinque nomi la riga dei filtri andava a capo. */}
                        <span className="hidden 2xl:inline">{tr(m.label)}</span>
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
                <DropdownMenuItem onSelect={esportaCsv}>
                  <Download className="mr-2 h-4 w-4" />{tr("Esporta in CSV (Excel)")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button size="sm" className="h-9 gap-2" disabled={solaLettura} title={creaTitle} onClick={() => openNewTask({ assignedTo: user?.id ?? null })}>
              <Plus className="h-4 w-4" />
              {tr("Nuova attività")}
            </Button>
          </div>
        </div>
      </div>

        <TabsContent value="myday">
          <MyDayView senzaSaluto={embedded} onNewTask={() => openNewTask({ assignedTo: user?.id ?? null })} />
        </TabsContent>

        <TabsContent value="all">
          <div className="space-y-3">
            {/* Su mobile restano ricerca e un bottone Filtri: l'aggiunta rapida
                doppia «Nuova», i cinque contatori e il conteggio sono da scrivania.
                Da tablet: filtri in una riga e contatori sotto, senza il riquadro
                a tre piani di prima; l'aggiunta rapida sta in cima alla lista. */}
            <div className="sm:space-y-2">
              <div className="flex items-center gap-2 sm:flex-wrap">
              <div className="relative min-w-0 flex-1 sm:min-w-[170px] sm:max-w-[240px]">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  ref={ricercaRef}
                  placeholder={isMobile ? tr("Cerca") : tr("Cerca attività...  (tasto /)")}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>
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
              <div className="hidden sm:contents">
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
                  {statusOptions.map((status) => (
                    <SelectItem key={status.value} value={status.value}>{tr(status.label)}</SelectItem>
                  ))}
                  <SelectItem value="expiring">{tr("In scadenza (48h)")}</SelectItem>
                  <SelectItem value="overdue">{tr("Scadute")}</SelectItem>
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
              {/* Le viste salvate accanto ai filtri che salvano (erano in testata),
                  col conteggio: sotto i numeri andava su una riga da solo.
                  «Le mie» non c'è più: era la tendina Assegnatario col proprio nome. */}
              <div className="ml-auto flex items-center gap-2">
                <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{isError ? tr("Dati non disponibili") : tr("{n} di {totale}", { n: filteredTasks.length, totale: tasks.length })}</span>
                {filtriAttivi && (
                  <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={azzeraFiltri}>
                    {tr("Azzera filtri")}
                  </Button>
                )}
                <VistiSalvate
                  companyId={companyId}
                  userId={user?.id}
                  filtriCorrenti={filtriCorrenti}
                  onApplica={applicaVista}
                />
              </div>
              </div>
              </div>
              <div className="hidden sm:block">
                {!isLoading && !isError && <TaskStatCards
                  {...stats}
                  onFilterClick={handleStatFilterClick}
                  onStatusClick={(status) => {
                    setActiveTab("all");
                    setFilterStatus(status);
                  }}
                />}
              </div>
            </div>

            {requestedTaskId && !isLoading && !isError && !requestedTask && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3 text-sm"><p>{tr("L’attività richiesta non è disponibile per questa azienda o per i tuoi permessi.")}</p><Button size="sm" variant="outline" onClick={clearRequestedTask}>{tr("Chiudi collegamento")}</Button></div>}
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
            ) : filteredTasks.length === 0 ? (
              <Card>
                <CardContent className="p-6 text-center">
                  <ListTodo className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
                  {tasks.length > 0 ? (
                    <>
                      <h3 className="text-lg font-medium mb-1">{tr("Nessuna attività con questi filtri")}</h3>
                      <p className="text-muted-foreground mb-4">{tr("Ce ne sono {n} in tutto: allarga i filtri o azzerali.", { n: tasks.length })}</p>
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
              <TaskStatsView tasks={filteredTasks} />
            ) : vista === "agenda" ? (
              <TaskAgendaView
                tasks={filteredTasks}
                onTaskSelect={openTask}
              />
            ) : vista === "calendar" ? (
              <TaskCalendarView
                tasks={filteredTasks}
                onTaskSelect={openTask}
                onNewTaskForDate={(date) => {
                  openNewTask({ assignedTo: user?.id ?? null, defaults: { due_date: date.toISOString().slice(0, 10) } });
                }}
              />
            ) : vista === "kanban" ? (
              <TaskKanbanBoard
                tasks={filteredTasks}
                statusOptions={statusOptions}
                onTaskSelect={openTask}
                onAddTaskToColumn={(status) => {
                  openNewTask({ assignedTo: user?.id ?? null, defaults: { status } });
                }}
              />
            ) : isMobile ? (
              <Card className="divide-y overflow-hidden">
                {sortedTasks.map((task) => (
                  <RigaAttivitaMobile
                    key={task.id}
                    task={task}
                    statusOptions={statusOptions}
                    onSelect={() => openTask(task)}
                    onToggleComplete={() => handleToggleComplete(task)}
                  />
                ))}
              </Card>
            ) : (
              <>
                <BulkActionsBar companyId={companyId} selectedIds={selezioneVisibile} onClear={() => setSelectedIds(new Set())} statusOptions={statusOptions} tasks={tasks} />
                <Card>
                  {/* Si scrive dove la riga finirà: in cima alla lista. */}
                  {!solaLettura && (
                    <div className="border-b p-2">
                      <TaskQuickAdd defaultAssignedTo={user?.id ?? null} />
                    </div>
                  )}
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                    {/* Sotto i 1280px niente colonne Collegamento e Categoria, niente
                        maniglia di trascinamento e celle più strette: a 1024 la tabella
                        da 800px scorreva di lato dentro una pagina di 736 e lo Stato
                        restava fuori. */}
                    <div className="flex justify-end px-3 pt-2"><SceltaColonne colonne={colonneAttivita} compatto /></div>
                    <div className="overflow-x-auto">
                      <Table className="min-w-[680px] xl:min-w-[860px] [&_td]:px-2 [&_th]:px-2 xl:[&_td]:px-4 xl:[&_th]:px-4">
                        <TableHeader>
                          <TableRow>
                            <TableHead className="hidden w-6 px-1 xl:table-cell" />
                            <TableHead className="w-10">
                              <Checkbox checked={tutteVisibiliSelezionate} onCheckedChange={toggleSelectAll} />
                            </TableHead>
                            {chiaviAttivita.map((k) => <Fragment key={k}>{({
                              titolo: <TableHead>{intestazione("title", tr("Titolo"))}</TableHead>,
                              assegnatario: <TableHead>{intestazione("assignee", tr("Assegnatario"))}</TableHead>,
                              collegamento: <TableHead className="hidden xl:table-cell">{tr("Collegamento")}</TableHead>,
                              categoria: <TableHead className="hidden xl:table-cell">{tr("Categoria")}</TableHead>,
                              priorita: <TableHead>{intestazione("priority", tr("Priorità"))}</TableHead>,
                              scadenza: <TableHead>{intestazione("due_date", tr("Scadenza"))}</TableHead>,
                              stato: <TableHead>{intestazione("status", tr("Stato"))}</TableHead>,
                            } as Record<string, ReactNode>)[k]}</Fragment>)}
                            <TableHead className="w-10" />
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          <SortableContext items={sortedTasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
                            {sortedTasks.map((task) => (
                              <SortableTaskRow
                                key={task.id}
                                task={task}
                                isSelected={selectedIds.has(task.id)}
                                onToggleSelect={() => toggleSelect(task.id)}
                                onSelect={() => openTask(task)}
                                onToggleComplete={() => handleToggleComplete(task)}
                                dragDisabled={isDragDisabled}
                                statusOptions={statusOptions}
                                azioni={costruisciAzioni(task)}
                                colonne={chiaviAttivita}
                              />
                            ))}
                          </SortableContext>
                        </TableBody>
                      </Table>
                    </div>
                  </DndContext>
                </Card>
              </>
            )}
          </div>
        </TabsContent>

      {/* Mobile: i filtri in un pannello dal basso, a scelte toccabili. Fonte e
          categoria restano sul desktop: su telefono bastano stato, priorità e chi. */}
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
          <div className="mt-6 flex gap-2">
            {filtriAttivi && (
              <Button variant="outline" className="h-11" onClick={azzeraFiltri}>{tr("Azzera")}</Button>
            )}
            <Button className="h-11 flex-1" onClick={() => setFiltriAperti(false)}>
              {tr("Mostra {n}", { n: filteredTasks.length })}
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

      <TaskDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        task={editingTask}
        onSaved={handleRefresh}
        defaultAssignedTo={dialogDefaultAssignedTo}
      />

      <TaskDetailPanel
        task={selectedTask}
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
function RigaAttivitaMobile({ task, statusOptions, onSelect, onToggleComplete }: {
  task: any;
  statusOptions: Parameters<typeof isTaskDoneStatus>[1];
  onSelect: () => void;
  onToggleComplete: () => void;
}) {
  const tr = useT();
  const fatta = isTaskDoneStatus(task.status, statusOptions);
  const oggi = format(new Date(), "yyyy-MM-dd");
  const domani = format(addDays(new Date(), 1), "yyyy-MM-dd");
  const scadenza = task.due_date ? String(task.due_date).slice(0, 10) : null;
  const scaduta = !fatta && !!scadenza && scadenza < oggi;
  const quando = !scadenza ? null
    : scadenza === oggi ? tr("Oggi")
    : scadenza === domani ? tr("Domani")
    : format(parseISO(scadenza), "d MMM", { locale: dateFnsCampo() });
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
