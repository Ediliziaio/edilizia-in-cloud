import { useViewPreference } from "@/hooks/useViewPreference";
import { describeTaskChanges, logTaskActivity } from "@/lib/taskActivityLog";
import { getTaskStatusEventType, getTaskStatusTransitionDescription } from "@/lib/taskStatuses";
import { TaskCorrelationPicker, type RelatedPatch } from "@/components/attivita/TaskCorrelationPicker";
import { useTaskMailbox } from "@/hooks/useTaskMailbox";
import {TaskWorkspaceDialog,TaskWindowTools} from "@/components/attivita/TaskWorkspaceDialog";
import { filtroScelto, segmento, taskViewButton, tendina } from "@/components/attivita/taskViewStyles";
import { useTaskDraft } from "@/lib/attivita/useTaskDraft";
import {TaskCommands} from "@/components/attivita/TaskCommands";
import { DivisorioColonne } from "@/components/attivita/DivisorioColonne";
import {useTaskRefresh} from "@/hooks/useTaskRefresh";
import {TaskExtras} from "@/components/attivita/TaskExtras";
import {TaskSection, taskRow} from "@/components/attivita/TaskSection";
import { useTaskRecord } from "@/components/attivita/taskRecord";
import type { TaskSection as PanelSection } from "@/components/attivita/TaskNavigation";
import "@/components/attivita/task-rows.css";
import { quickIntent } from "@/lib/attivita/quickIntent";
import { usePendingDelete } from "@/components/attivita/usePendingDelete";
import {TaskBranch} from "@/components/attivita/TaskBranch";
import { useTaskSignals } from "@/hooks/useTaskSignals";
import { GruppoScelte } from "@/components/attivita/GruppoScelte";
import { CampoMultiplo, opzioniPriorita, opzioniStato, PRIORITY_DOT } from "@/components/attivita/CampoRapido";
import { ElencoInArrivo, ErroreElenco } from "@/components/attivita/StatiElenco";
import { primaRiga } from "@/components/attivita/primaRiga";
import { useRitornoFuoco } from "@/components/attivita/useRitornoFuoco";
import { CellaPriorita, CellaScadenza, CellaStato } from "@/components/attivita/CelleAttivita";
import type { Field } from "@/lib/attivita/editSubtask";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { useCambioRapido } from "@/components/attivita/useCambioRapido";
import { TaskSignals } from "@/components/attivita/TaskSignals";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import type {Extra} from "@/components/attivita/TaskDocuments";
/**
 * AttivitaStaff — pagina unificata per admin e staff.
 * Accessibile da /azienda/attivita
 *
 * Le schede personali HR si aprono dalla barra in alto, anche dai vecchi link.
 */
import { ArrowDown, ArrowRight, ArrowUp, CalendarRange, Check, CircleDot, Columns3, Flag, FolderKanban, Link2, MessageSquare, Paperclip } from "lucide-react";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { Fragment, lazy, Suspense, useState, useMemo, useCallback, useRef, useEffect } from "react";
import { flushSync } from "react-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
  format, isToday, isBefore, startOfDay, addDays, differenceInCalendarDays,
  parseISO,
} from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  Clock, ClipboardCheck, CheckCircle2, PlayCircle,
  CheckCircle, Loader2, ExternalLink,
  CloudSun, ChevronRight, CalendarDays, Droplets,
  Plus, Pencil, Trash2, X, Search, SlidersHorizontal, Inbox,
  ArrowUpCircle, Circle, AlertCircle, MoreHorizontal, Tag, Users, User as UserIcon,
  CalendarClock, Sparkles, ListChecks, ChevronDown, ArrowUpDown, Layers,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { linkContatto, linkOpportunita } from "@/lib/marketing/linkCrm";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { CantieriTecniciLink } from "@/components/campo/CantieriTecniciLink";
import { CollegaAttivitaPicker, etichettaCollegamento, type CollegamentoAttivita } from "@/components/tasks/CollegaAttivitaPicker";
import { collegamentiAttivita } from "@/lib/attivita/collegamenti";
import { cn } from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import { Link } from "react-router-dom";
import {
  useWeatherForecast,
  weatherCodeToEmoji,
  type WeatherDay,
} from "@/hooks/useWeatherForecast";
import { TASK_CATEGORY_OPTIONS as CATEGORY_OPTIONS } from "@/lib/taskCategories";
import { PRIORITY_CONFIG, PRIORITY_ORDER, prioritaNota } from "@/lib/taskPriorities";
import { DashboardAgenda } from "@/components/attivita/DashboardAgenda";
import { useUfficiAttivi } from "@/hooks/useUffici";
import { TaskAssignmentFields } from "@/components/tasks/TaskAssignmentFields";
import { taskAssignment } from "@/lib/attivita/taskAssignment";
import { noteBody, withNoteBody } from "@/lib/attivita/noteFields";
import { TaskOrderLink } from "@/components/tasks/TaskOrderLink";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { useDashboardTasks } from "@/hooks/useDashboardTasks";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { teamWorkload } from "@/lib/attivita/teamWorkload";
import { dashboardDateKey, dashboardTasksForAssignee, dashboardTaskStats, dashboardTaskDateGroup, filterDashboardTasks, ordinaAttivita, pagineAGruppi, GRUPPI_DATA, type DashboardTask, type DashboardTaskFilter, type GruppoInPagina } from "@/lib/attivita/dashboardTasks";
import { buildTaskStatusUpdate, getNextTaskStatusForQuickAction, getTaskStatusDefinition, isTaskDoneStatus, isTaskBlockedStatus, TASK_STATUS_TONE_CLASSES } from "@/lib/taskStatuses";

import { ConfermaQuantita, useConfermaQuantita } from "@/components/shared/ConfermaQuantita";
import { DaApprovareCantieri, DaApprovareChip } from "@/components/campo/DaApprovareCantieri";
import { DocumentiDaConfermareBox } from "@/components/email-ai/DocumentiDaConfermareBox";
import { ScadenzeDittaBox } from "@/components/documentiAzienda/ScadenzeDittaBox";
import { EccezioniOperative } from "@/components/operazioni/EccezioniOperative";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { useConfirm } from "@/components/ui/confirm-dialog";
// Lazy load delle sotto-pagine
const TaskInbox=lazy(()=>import("@/components/attivita/TaskInbox"));
const TaskTags = lazy(() => import("@/components/attivita/TaskMore").then(m=>({default:m.TaskTags})));
const TaskMore = lazy(() => import("@/components/attivita/TaskMore"));
const TaskDiscussion=lazy(()=>import("@/components/attivita/TaskDiscussion"));
const TaskLinks=lazy(()=>import("@/components/attivita/TaskLinks").then(m=>({default:m.TaskLinks})));
const TaskContext=lazy(()=>import("@/components/attivita/TaskDocuments").then(m=>({default:m.TaskContext})));
const ProjectPicker=lazy(()=>import("@/components/attivita/ProgettiInterni").then(m=>({default:m.ProjectPicker})));
const caricaViste = () => import("@/components/attivita/VisteLavoro").then(m=>({default:m.VisteLavoro}));
const VisteLavoro = lazy(caricaViste);
const UnifiedTasks = lazy(() => import("@/pages/azienda/UnifiedTasks"));

// ─────────────────────────────────────────────────────────────────────────────
// Costanti
// ─────────────────────────────────────────────────────────────────────────────
/** Dalla più urgente: è l'ordine in cui si sceglie. */
const PRIORITA = [...PRIORITY_ORDER].reverse();

type TaskFilter = DashboardTaskFilter;
type AddTaskRequest = { date: string; requestId: number };

// ─────────────────────────────────────────────────────────────────────────────
// Hook: fetch coordinate azienda
// ─────────────────────────────────────────────────────────────────────────────
function useCompanyLocation() {
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;

  return useQuery({
    queryKey: ["company-location", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("operational_lat, operational_lng, operational_city, legal_city")
        .eq("id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return {
        lat: data?.operational_lat ?? 45.4654,
        lng: data?.operational_lng ?? 9.1859,
        city: data?.operational_city || data?.legal_city || "Milano",
      };
    },
    enabled: !!companyId,
    staleTime: 60 * 60 * 1000,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Header
// ─────────────────────────────────────────────────────────────────────────────
function AttivitaHeader() {
  const { profile } = useAuth();
  const t = useT();
  const oggi = format(new Date(), "EEEE d MMMM yyyy", { locale: dateFnsCampo() });
  const ora = new Date().getHours();
  const saluto = t(ora < 12 ? "Buongiorno, {nome}" : ora < 18 ? "Buon pomeriggio, {nome}" : "Buonasera, {nome}", { nome: profile?.first_name ?? "" });

  const isMobile = useIsMobile();
  // Su telefono niente data e saluto: la pagina parte dalle linguette.
  if (isMobile) return null;
  return (
    // Come le altre pagine (25/11/2026): titolo a 20px, la data accanto, piccola.
    <div className="flex flex-wrap items-baseline gap-x-2.5">
      <h1 className="text-xl font-bold leading-tight tracking-tight">
        {saluto}
      </h1>
      <p className="text-xs text-muted-foreground first-letter:uppercase">{oggi}</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Widget Meteo
// ─────────────────────────────────────────────────────────────────────────────
function MeteoWidget() {
  const t = useT();
  const { data: location, isLoading: loadingLoc } = useCompanyLocation();
  // ?? garantisce coordinate stabili dal primo render, evita cambio query key
  // quando location carica (che causava il "meteo sparisce" durante il refetch)
  const lat = location?.lat ?? 45.4654;
  const lng = location?.lng ?? 9.1859;
  const { data: weatherMap, isLoading: loadingWeather, isError: weatherError, refetch: refetchWeather } = useWeatherForecast(lat, lng);
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const todayWeather = weatherMap?.get(todayStr);

  const forecastDays: { date: string; weather: WeatherDay }[] = [];
  if (weatherMap) {
    for (const [date, weather] of weatherMap) {
      if (date !== todayStr) forecastDays.push({ date, weather });
      if (forecastDays.length === 3) break;
    }
  }

  // Mostra skeleton solo quando non abbiamo ancora nessun dato (primo caricamento).
  // Con keepPreviousData, weatherMap può avere dati placeholder anche quando
  // loadingWeather=true (chiave cambiata) — non nasconderli dietro uno skeleton.
  if (!weatherMap && (loadingLoc || loadingWeather)) {
    return <Skeleton className="h-9 w-full rounded-lg" />;
  }
  // Senza previsioni non serve un riquadro: una riga sottile, che non spinge giù le attività.
  if (!todayWeather) {
    return (
      <p className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
        <CloudSun className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
        {t("Meteo non disponibile")}
        {weatherError && (
          <button onClick={() => refetchWeather()} className="text-primary underline hover:no-underline">
            {t("Riprova")}
          </button>
        )}
      </p>
    );
  }

  // Una riga sola, senza riquadro: il meteo serve a decidere il cantiere di domani.
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground min-w-0">
      <span className="text-base leading-none">{weatherCodeToEmoji(todayWeather.code)}</span>
      <span className="font-semibold text-foreground tabular-nums">{todayWeather.maxTemp}°</span>
      <span className="tabular-nums">/{todayWeather.minTemp}°</span>
      <span className="truncate">{location?.city ?? "Milano"}</span>
      {todayWeather.precip > 0 && (
        <span className="flex items-center gap-0.5 text-blue-600 dark:text-blue-400 shrink-0">
          <Droplets className="h-3 w-3" />{todayWeather.precip}mm
        </span>
      )}
      {forecastDays.length > 0 && (
        <span className="ml-auto flex items-center gap-2 shrink-0">
          {forecastDays.map(({ date, weather }) => (
            <span key={date} className="flex items-center gap-0.5">
              <span className="capitalize">{format(new Date(date), "EEEEE", { locale: dateFnsCampo() })}</span>
              <span className="leading-none">{weatherCodeToEmoji(weather.code)}</span>
              <span className="tabular-nums text-foreground">{weather.maxTemp}°</span>
            </span>
          ))}
        </span>
      )}
    </div>
  );
}


// ─────────────────────────────────────────────────────────────────────────────
// Task Manager — Le mie Attività (stile Asana)
// Features: CRUD, multi-select + bulk actions, grouping, search, compact view
// ─────────────────────────────────────────────────────────────────────────────
type GroupBy = "order" | "status" | "assignee" | "none" | "priority" | "category" | "date";

/**
 * Il campo «Collegata a» e le colonne della riga: un'opportunità porta con sé
 * il suo contatto, così l'attività si vede anche nella scheda del cliente.
 */
function collegamentiDelModulo(c: CollegamentoAttivita | null | undefined) {
  const { contact_id, opportunity_id } = collegamentiAttivita(
    c?.tipo === "opportunita" ? { opportunityId: c.id } : { contactId: c?.id ?? null },
    c?.tipo === "opportunita" ? c.contactId : null,
  );
  return { contact_id, opportunity_id };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function collegamentoDelTask(t: any): CollegamentoAttivita | null {
  if (t?.opportunity_id) {
    return {
      tipo: "opportunita",
      id: t.opportunity_id,
      etichetta: t.opportunita?.name || t.opportunity?.name || "Opportunità",
      contactId: t.contact_id ?? null,
    };
  }
  if (t?.contact_id) {
    const nome = [(t.contatto ?? t.contact)?.first_name, (t.contatto ?? t.contact)?.last_name].filter(Boolean).join(" ");
    return { tipo: "contatto", id: t.contact_id, etichetta: nome || "Contatto" };
  }
  return null;
}

const ORDINI: [string, string][] = [["priority", "Ritardo e priorità"], ["due", "Scadenza"], ["order", "Commessa"], ["status", "Stato"], ["title", "Titolo"]];
const GROUP_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: "none", label: "Nessuno" },
  { value: "priority", label: "Priorità" },
  { value: "category", label: "Categoria" },
  { value: "date", label: "Data" },
  { value: "order", label: "Commessa" },
  { value: "status", label: "Stato" },
  { value: "assignee", label: "Assegnatario" },
];

// Una sola posizione, solo in memoria. Nessuna selezione o bozza viene ripristinata.
type PosizioneElenco = {
  key: string; id: string; areaView: string; ordering: string; searchQuery: string;
  priorityFilter: string; filter: TaskFilter; calendarDate?: string | null; page: number; compact: boolean; groupBy: GroupBy;
};
const ultimoElenco = new WeakMap<object, PosizioneElenco>();
function useRitornoElenco() {
  const { key } = useLocation();
  const client = useQueryClient();
  const { user, effectiveCompany, role, isImpersonating } = useAuth();
  const scope = JSON.stringify([key, effectiveCompany?.id, user?.id, role, isImpersonating]);
  const [initial] = useState(() => ultimoElenco.get(client));
  return { initial: initial?.key === scope ? initial : undefined, scope };
}


type EditorOptions = {
  filteredTasks: DashboardTask[];
  taskStatuses: ReturnType<typeof useTaskStatuses>["statuses"];
  ricorda?: (id: string) => void;
  busy?: boolean;
  external?: { onSaved?: () => void; task: any; messaggi?: boolean; onClose: () => void };
};

export function ExistingTaskEditor({ task, messaggi, onClose, onSaved }: NonNullable<EditorOptions["external"]>) {
  const { statuses } = useTaskStatuses(task.company_id, [task.status]);
  const { dialog } = useTaskEditor({filteredTasks: [], taskStatuses: statuses, external: {task, messaggi, onClose, onSaved}});
  return dialog;
}

/** Il campo data è disegnato come testo: un clic apre subito il calendario. */
const openPicker = (event: React.MouseEvent<HTMLInputElement>) => {
  try { event.currentTarget.showPicker?.(); } catch { /* il campo resta scrivibile */ }
};
const PANEL_KEY = "attivita.pannello-chiuso";
/** Gli stessi colori del pallino negli elenchi. */
const FLAG_TONE: Record<string, string> = { urgente: "text-destructive", alta: "text-amber-500", normale: "text-blue-500", bassa: "text-slate-400" };

function useTaskEditor({filteredTasks, taskStatuses, ricorda, busy, external}: EditorOptions) {
  const { user, effectiveCompany, role, isImpersonating } = useAuth();
  const tr = useT();
  const platform = effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID;
  const crmBase = platform ? "/admin/marketing" : "/azienda/marketing";
  const regia = platform ? "/admin/attivita?tab=regia" : "/azienda/attivita?tab=regia";
  const { isLoading: loadingAccess, canViewTeamTasks, solaLettura, canViewMarketingContacts, canViewMarketingOpportunities, canViewOrders: orders, canEditOrders, isAdmin: adminAccess } = usePermissions();
  const isAdmin = role === "company_admin" || (role === "super_admin" && (platform || isImpersonating) && adminAccess);
  const canViewOrders = !platform && (orders || isAdmin);
  const seesTeamTasks = isAdmin || canViewTeamTasks;
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  const [collaboration,setCollaboration]=useState(false);
  const [summaryTarget, setSummaryTarget] = useState<HTMLDivElement | null>(null);
  const [silvioTarget, setSilvioTarget] = useState<HTMLDivElement | null>(null);
  const [timerTarget, setTimerTarget] = useState<HTMLDivElement | null>(null);
  const [section, setSection] = useState<PanelSection>("messages");
  const [asked, setAsked] = useState(0);
  // La scelta di tenere chiuso il pannello laterale vale anche per la prossima scheda.
  const [panelClosed, setPanelClosed] = useState(() => {
    try { return localStorage.getItem(PANEL_KEY) === "1"; } catch { return false; }
  });
  const closePanel = (closed: boolean) => {
    setPanelClosed(closed);
    try { localStorage.setItem(PANEL_KEY, closed ? "1" : "0"); } catch { /* preferenza facoltativa */ }
  };
  const showSection = (next: PanelSection) => { setSection(next); setAsked(n => n + 1); setCollaboration(true); closePanel(false); };
  const [dialogExpanded,setExpanded]=useState(false);
  const [dialogOpen, setOpen] = useState(false);
  const closeExternal = external?.onClose;
  const setDialogOpen = useCallback((open: boolean) => {
    if (!open && closeExternal) closeExternal();
    else setOpen(open);
  }, [closeExternal]);
  const [editingTask, setEditingTask] = useState<any>(null);
  // ── Form state ──
  const [formTitle, setFormTitle] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formPriority, setFormPriority] = useState("normale");
  const [formDueDate, setFormDueDate] = useState("");
  const [formCategory, setFormCategory] = useState("altro");
  const [formStatus, setFormStatus] = useState("da_fare");
  const [formAssignedTo, setFormAssignedTo] = useState("");
  const [formOffice, setFormOffice] = useState("");
  const [extra,setExtra]=useState<Extra>({});
  const [internal,setInternal]=useState<string|undefined>();
  const [formOrder, setFormOrder] = useState("");
  const canLinkOrder = !platform && (isAdmin || canEditOrders);
  const taskSaveRef = useRef(false);
  const offices = useUfficiAttivi(companyId);
  const availableOffices = offices.data.filter(o => isAdmin || o.membri.includes(user?.id ?? ""));
  // A chi è attaccata l'attività: cliente o opportunità (23/09/2026).
  const [formCollegamento, setFormCollegamento] = useState<CollegamentoAttivita | null>(null);

  const { data: teamMembers = [] } = useCompanyStaffUsers(isAdmin ? companyId : null);
  const checkWrite = () => { if (loadingAccess || !companyId || !user?.id || solaLettura) throw new Error(tr("Non puoi modificare le attività in questo momento.")); };

  const invalidate = async () => {
    await Promise.all([invalidateOfficeWorkspace(queryClient),
      queryClient.invalidateQueries({queryKey:["task-mail", companyId]}),
      queryClient.invalidateQueries({queryKey:["task-children"]}),
      queryClient.invalidateQueries({queryKey:["task-activity-log",companyId]}),
    ]);
  };
  const confirm = useConfirm();
  const navigate = useNavigate();
  const [related, setRelated] = useState<RelatedPatch>({});
  const initialStatus = taskStatuses.find(v => v.stage === "todo")?.value ?? "da_fare";
  const createTask = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async (task: { requestId?: string; title: string; notes?: string; status?: string; priority: string; due_date?: string; category: string; assigned_to?: string; ufficio_id?: string; order_id?: string; internal_project_id?:string; extra?:Extra; collegamento?: CollegamentoAttivita | null }) => {
      checkWrite();
      if (task.order_id && !canLinkOrder) throw new Error(tr("Non puoi collegare attività a questa commessa."));
      const { data, error } = await supabase.from("tasks").insert({
        ...(task.requestId ? {id:task.requestId} : {}),
        company_id: companyId!, ...taskAssignment({ officeId: task.ufficio_id, assigneeId: task.assigned_to, userId: user!.id, offices: availableOffices, canAssignOthers: isAdmin }), created_by: user!.id,
        title: task.title, notes: task.notes || null,
        priority: task.priority, due_date: task.due_date || null,
        category: task.category, ...buildTaskStatusUpdate(task.status || initialStatus, taskStatuses),
        ...(isAdmin && task.internal_project_id && !task.order_id ? {internal_project_id:task.internal_project_id}:{}),
        order_id: task.order_id || null,
        activity_scope: task.order_id ? "ufficio" : "generale",
        ...(task.order_id ? { office_stage: "altro" } : {}),
        ...collegamentiDelModulo(task.collegamento),...task.extra,
      } as any).select("id").single();
      if (error?.code === "23505" && task.requestId) {
        // La risposta precedente potrebbe essersi persa dopo il commit.
        const existing = await supabase.from("tasks").select("id")
          .eq("company_id", companyId!).eq("created_by", user!.id).eq("id", task.requestId).maybeSingle();
        if (existing.data?.id === task.requestId) return existing.data;
      }
      if (error) throw error;
      if (!data?.id) throw new Error(tr("Creazione dell’attività non confermata."));
      return data;
    },
    onSuccess: () => {
      toast.success(tr("Attività creata"));
      // L'inserimento è confermato. Aggiornare le liste senza trattenere il modulo.
      void invalidate();
    },
    onSettled: () => { taskSaveRef.current = false; },
    onError: (err: any) => { toast.error(tr("Errore: {messaggio}", { messaggio: err.message ?? tr("Riprovare") })); void invalidate(); },
  });

  const record = useTaskRecord(companyId, dialogOpen ? editingTask?.id : undefined);
  const updateTask = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async ({ id, version, ...updates }: any) => {
      checkWrite();
      // L'elenco non porta pianificazione e ore: senza la scheda completa il registro non vedrebbe le cancellazioni.
      const source = editingTask?.id === id ? { ...editingTask, ...record.data } : null;
      if (source?.status === "in_attesa" && (source.bloccata_da_task_id || source.attende_fase_id)
          && updates.status && updates.status !== source.status) throw new Error(tr("Completa prima la dipendenza indicata."));
      let q = supabase.from("tasks").update(updates).eq("id", id).eq("company_id", companyId!);
      if (!isAdmin) q = q.eq("assigned_to", user!.id);

      if (version) q = q.eq("updated_at", version);
      const { error } = await q.select("id").single();
      // Nessuna riga: qualcun altro l'ha cambiata mentre la scheda era aperta.
      if (error?.code === "PGRST116") throw new Error(tr("Attività modificata o non più disponibile. Ricarica prima di riprovare."));
      if (error) throw error;
      if (source) {
        const changes = Object.fromEntries(Object.entries(updates as Record<string, import("@/integrations/supabase/types").Json>).filter(([field,value]) => (value ?? null) !== (source[field] ?? null)));
        const changed = source.status !== updates.status && !!updates.status;
        void logTaskActivity({
          companyId: companyId!, userId: user!.id, taskId: id, taskTitle: updates.title ?? source.title,
          eventType: changed ? getTaskStatusEventType(source.status,updates.status,taskStatuses) : "task_updated",
          description: changed ? getTaskStatusTransitionDescription(source.status,updates.status,taskStatuses) : describeTaskChanges(changes),
          changes, beforeSnapshot: Object.fromEntries(Object.keys(changes).map(key=>[key, source[key] ?? null])), afterSnapshot: changes,
        });
      }
    },
    onSuccess: async () => { toast.success(tr("Attività aggiornata")); await invalidate(); },
    onSettled: () => { taskSaveRef.current = false; },
    onError: (err: any) => { toast.error(tr("Errore: {messaggio}", { messaggio: err.message ?? tr("Riprovare") })); void invalidate(); },
  });

  const removeTask = useMutation({ meta: { avvisoProprio: true },
    mutationFn: async () => {
      checkWrite();
      if (!editingTask?.updated_at || !isAdmin) throw new Error(tr("Attività modificata o non più disponibile. Ricarica prima di riprovare."));
      const {error} = await supabase.from("tasks").delete().eq("company_id",companyId!)
        .eq("id",editingTask.id).eq("updated_at",editingTask.updated_at).select("id").single();
      if (error) throw error;
      await logTaskActivity({companyId:companyId!,userId:user!.id,taskId:editingTask.id,
        taskTitle:editingTask.title,eventType:"task_deleted",description:"ha eliminato l'attività",
        beforeSnapshot:editingTask,importance:"high"});
    },
    onSuccess: async () => {
      await invalidate();
      external?.onSaved?.();
      setDialogOpen(false);
    },
    onError: () => toast.error(tr("Attività modificata o non più disponibile. Ricarica prima di riprovare.")),
    onSettled: () => { taskSaveRef.current=false; },
  });
  const [moveTo,setMoveTo]=useState("");
  const moveTask=useMutation({ meta: { avvisoProprio: true },
    mutationFn:async () => {
      checkWrite();
      if(!isAdmin || !editingTask?.order_id || !moveTo || !editingTask.updated_at) throw new Error();
      const {data,error}=await supabase.rpc("attivita_sposta",{
        p_company:companyId,p_task:editingTask.id,p_from:editingTask.order_id,p_to:moveTo,p_version:editingTask.updated_at,
      });
      if(error || data!==editingTask.id) throw error ?? new Error();
    },
    onSuccess:async()=>{
      await invalidate();
      external?.onSaved?.();
      setDialogOpen(false);
      toast.success(tr("Attività aggiornata"));
    },
    onError:()=>toast.error(tr("Non puoi collegare attività a questa commessa.")),
    onSettled:()=>{taskSaveRef.current=false;},
  });
  const mutationBusy = moveTask.isPending || removeTask.isPending || !!busy || createTask.isPending || updateTask.isPending;
  const readOnlyDialog = loadingAccess || solaLettura || !!(editingTask && !isAdmin && (editingTask.assigned_to !== user?.id || editingTask.ufficio_id && editingTask.created_by !== user?.id));

  const defaultAssignee = user?.id;

  // ── Helpers ──
  const openCreate = useCallback((dueDate?: string) => {
    // In sola lettura la policy su tasks rifiuta l'inserimento: niente modulo.
    if (solaLettura) return;
    setEditingTask(null);
    setFormTitle(""); setFormNotes(""); setFormPriority("normale");
    setFormDueDate(dueDate ?? ""); setFormCategory("altro"); setFormStatus(initialStatus);
    setFormAssignedTo(defaultAssignee ?? "");
    setFormCollegamento(null);
    setFormOffice("");
    setMoveTo(""); setRelated({}); setExtra({});setInternal(undefined); setFormOrder("");
    setCollaboration(false); setSection("messages"); setExpanded(false);
    setDialogOpen(true);
  }, [solaLettura, defaultAssignee, initialStatus, setEditingTask, setFormTitle, setFormNotes, setFormPriority, setFormDueDate, setFormCategory, setFormStatus, setFormAssignedTo, setFormCollegamento, setFormOffice, setFormOrder, setDialogOpen]);

  /** Mette nei campi i valori dell'attività: all'apertura e quando la cambia un collega. */
  const riempi = useCallback((t: any) => {
    setEditingTask({ ...t, assignee: t.assignee ?? t.assigned_profile ?? t.assigned });
    setFormTitle(t.title); setFormNotes(t.notes ?? "");
    setFormPriority(prioritaNota(t.priority));
    setFormDueDate(t.due_date?.slice(0,10) ?? ""); setFormCategory(t.category ?? "altro");
    setFormStatus(t.status ?? "da_fare");
    setFormAssignedTo(t.assigned_to ?? "");
    setFormOffice(t.ufficio_id ?? "");
    setMoveTo(""); setRelated({}); setExtra({});setInternal(undefined); setFormOrder(t.order_id ?? "");
    setFormCollegamento(collegamentoDelTask(t));
  }, []);
  const openEdit = useCallback((t: any) => {
    riempi(t);
    setCollaboration(false); setSection("messages"); setExpanded(false);
    setDialogOpen(true);
  }, [riempi, setDialogOpen]);

  if (external && !editingTask) { openEdit(external.task); if (external.messaggi) setCollaboration(true); }
  const draftForm = () => document.querySelector<HTMLElement>(".task-workspace-body form[data-bozza]");
  /** Nota vocale in registrazione o registrata ma non ancora allegata. */
  const voiceDraft = () => document.querySelector<HTMLElement>(".task-workspace-body [data-nota-vocale]");
  const start = (extra.planned_start !== undefined ? extra.planned_start : record.data?.planned_start)?.slice(0, 10) ?? "";
  const wrongDates = !!start && !!formDueDate && start > formDueDate;
  const handleSave = () => {
    if (readOnlyDialog || mutationBusy || taskSaveRef.current) return;
    if (!formTitle.trim()) { toast.error(tr("Inserisci un titolo")); return; }
    if (formTitle.trim().length > 250) { toast.error(tr("Il titolo può contenere al massimo 250 caratteri")); return; }
    const assignmentChanged = !editingTask || (editingTask.assigned_to ?? "") !== formAssignedTo;
    if (assignmentChanged && (offices.isLoading || offices.isError)) { toast.error(tr("Attendi il caricamento delle aree o riprova.")); return; }
    if (assignmentChanged) {
      try { taskAssignment({ officeId: formOffice, assigneeId: formAssignedTo, userId: user!.id, offices: availableOffices, canAssignOthers: isAdmin }); }
      catch (error) { toast.error(error instanceof Error ? error.message : tr("Assegnazione non disponibile")); return; }
    }
    if (((extra.planned_start || formDueDate !== (editingTask?.due_date?.slice(0,10) ?? "")) && start && formDueDate && start>formDueDate)||[extra.estimated_hours,extra.actual_hours].some(x=>x!=null&&x<0)){toast.error(tr(wrongDates ? "La scadenza è prima dell’inizio" : "Controlla date e ore di lavoro"));return;}
    // Una delega scritta a metà non deve sparire insieme alla scheda che si salva e si chiude.
    if (draftForm()) { toast.error(tr("Prima conferma o annulla la delega che stai scrivendo.")); draftForm()?.scrollIntoView?.({ block: "nearest" }); return; }
    if (voiceDraft()) { toast.error(tr("Prima allega o scarta la nota vocale.")); voiceDraft()?.scrollIntoView?.({ block: "nearest" }); return; }
    taskSaveRef.current = true;
    if (editingTask) {
      const updates: any = { ...extra,...related,id: editingTask.id, version: editingTask.updated_at, title: formTitle.trim(), notes: formNotes.trim() || null, priority: formPriority, due_date: formDueDate || null, category: formCategory, status: formStatus, ...collegamentiDelModulo(formCollegamento) };
      if (isAdmin && (internal!==undefined || formOrder)) updates.internal_project_id=formOrder?null:internal||null;
      if (canLinkOrder && formOrder !== (editingTask.order_id ?? "")) Object.assign(updates, { order_id: formOrder || null, ...(formOrder ? { activity_scope: "ufficio" } : {}) });
      if (isAdmin && assignmentChanged) updates.assigned_to = formAssignedTo || null;
      if (formStatus !== editingTask.status) Object.assign(updates, buildTaskStatusUpdate(formStatus, taskStatuses));
      updateTask.mutate(updates, { onSuccess: () => { external?.onSaved?.(); setDialogOpen(false); } });
    } else {
      createTask.mutate({ extra:{...extra,...related},internal_project_id: internal, order_id: formOrder || undefined, ufficio_id: formOffice || undefined, title: formTitle.trim(), notes: formNotes.trim(), status: formStatus, priority: formPriority, due_date: formDueDate || undefined, category: formCategory, assigned_to: formOffice ? formAssignedTo || undefined : isAdmin ? formAssignedTo : undefined, collegamento: formCollegamento }, { onSuccess: () => setDialogOpen(false) });
    }
  };
  const taskBase = platform ? "/admin/attivita" : "/azienda/attivita";
  async function copyTaskLink(id: string) {
    const url = new URL(taskBase, window.location.origin);
    url.searchParams.set("tab", "posta");
    url.searchParams.set("scheda", id);
    try {
      await navigator.clipboard.writeText(url.href);
      toast.success(tr("Link copiato"));
    } catch {
      toast.error(tr("Impossibile copiare il link"));
    }
  }
  const dirty=!!editingTask && (formTitle!==editingTask.title || formNotes!==(editingTask.notes??"") ||
      formPriority!==prioritaNota(editingTask.priority) || formStatus!==editingTask.status ||
      formDueDate!==(editingTask.due_date?.slice(0,10)??"") || formOrder!==(editingTask.order_id??"") ||
      formOffice!==(editingTask.ufficio_id??"") || formAssignedTo!==(editingTask.assigned_to??"") ||
      formCategory!==(editingTask.category??"altro") || Object.keys(related).length>0 || Object.keys(extra).length>0 || internal!==undefined ||
      JSON.stringify(formCollegamento)!==JSON.stringify(collegamentoDelTask(editingTask)));
  const position=filteredTasks.findIndex(r=>r.id===editingTask?.id);
  // Finché qui non si è toccato niente, la scheda aperta segue quello che cambiano i colleghi: chi salva dopo non trova un conflitto.
  const viva=external ? external.task : filteredTasks[position];
  if (editingTask && viva?.id===editingTask.id && !dirty && !mutationBusy && viva.updated_at && viva.updated_at>(editingTask.updated_at??"")) riempi(viva);
  // Il commento a metà resta salvato da solo: si chiede solo per ciò che andrebbe perso.
  async function leave(go: () => void) {
    if (taskSaveRef.current || mutationBusy) return;
    const unsaved = !readOnlyDialog && (editingTask ? dirty || !!draftForm() || !!voiceDraft() : !!(formTitle.trim() || noteBody(formNotes).trim()));
    if (unsaved && !await confirm({ title: tr("Uscire senza salvare?"), description: tr("Le modifiche che hai fatto andranno perse."),
      confirmLabel: tr("Esci senza salvare"), cancelLabel: tr("Continua a modificare"), variant: "destructive" })) return;
    go();
  }
  const closeDialog = () => { void leave(() => setDialogOpen(false)); };
  const leaveTo = (event: React.MouseEvent, to: string) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    void leave(() => { setDialogOpen(false); navigate(to); });
  };
  function stepTask(step:number){
    const target=filteredTasks[position+step];
    if(target&&editingTask) void leave(() => openEdit(target));
  }
  const getAssigneeName = (t: any) => {
    if (!seesTeamTasks || t.assigned_to === user?.id) return null;
    const a = t.assignee ?? teamMembers.find(member=>member.id===t.assigned_to);
    return a ? `${a.first_name || ""} ${a.last_name || ""}`.trim() : null;
  };

  const late = !!editingTask && !!formDueDate && !isTaskDoneStatus(formStatus, taskStatuses) && formDueDate < format(new Date(), "yyyy-MM-dd");
  // Il riassunto accanto al titolo dice cosa c'è dentro senza aprire la sezione.
  const plan = { ...record.data, ...extra };
  const planHint = [!editingTask && start && dataBreve(start), plan.estimated_hours != null && plan.estimated_hours + " h"].filter(Boolean).join(" · ");
  const born = record.data?.created_at ?? editingTask?.created_at;
  const created = born ? format(parseISO(born), "d MMM yyyy", { locale: dateFnsCampo() }) : "";
  const definizione = getTaskStatusDefinition(formStatus, taskStatuses), stage = definizione.stage;
  const doneStatus = taskStatuses.find(v => v.stage === "done")?.value;
  const openStatus = editingTask && !isTaskDoneStatus(editingTask.status, taskStatuses) ? editingTask.status : taskStatuses.find(v => v.stage === "todo")?.value;
  const canDelete = !!editingTask?.updated_at && isAdmin && !readOnlyDialog;
  const canSeeTeam = !!editingTask && !!ricorda && seesTeamTasks;
  const quickDates = <div className="flex flex-wrap gap-1">
    {[0, 1, 7].map(offset => {
      const due = format(addDays(new Date(), offset), "yyyy-MM-dd");
      return <Button key={offset} type="button" className="h-7 rounded-full px-2 text-xs font-normal" aria-pressed={formDueDate === due}
        variant={formDueDate === due ? "scelta" : "outline"} onClick={() => setFormDueDate(formDueDate === due ? "" : due)}>
        {offset === 0 ? tr("Oggi") : offset === 1 ? tr("Domani") : format(addDays(new Date(), 7), "EEE d MMM", { locale: dateFnsCampo() })}
      </Button>;
    })}
  </div>;
  const priorityOptions = PRIORITA.map(value => ({ value, label:
    <span className="flex items-center gap-2"><Flag size={15} aria-hidden fill="currentColor" className={FLAG_TONE[value]} />{tr(PRIORITY_CONFIG[value].label)}</span> }));
  const linkHint = [formOrder && formOrder === editingTask?.order_id && editingTask.order?.order_code, formCollegamento?.etichetta].filter(Boolean).join(" · ");

  const notesField = <div className="space-y-1.5">
    <Label className="sr-only" htmlFor="task-notes">{tr("Descrizione")} · {tr("Note")}</Label>
    <Textarea id="task-notes" placeholder={readOnlyDialog ? tr("Nessuna descrizione") : tr("Aggiungi dettagli, link, note...")} value={noteBody(formNotes)} onChange={e => setFormNotes(withNoteBody(formNotes, e.target.value))} rows={2}
      className="resize-none border-transparent bg-transparent px-2 shadow-none hover:border-input disabled:cursor-default disabled:opacity-100" />
  </div>;
  const categoryField = <div className={editingTask ? "task-line" : "task-pill"}>
    <Label className={editingTask ? undefined : "sr-only"} htmlFor="task-category">{editingTask && <CircleDot size={15} aria-hidden className="task-line-icon" />}{tr("Categoria")}</Label>
    <OfficeSelect id="task-category" label={tr("Categoria")} value={formCategory} onValueChange={setFormCategory}
      options={CATEGORY_OPTIONS.map(c => ({ value: c.value, label: editingTask ? tr(c.label) : <span className="flex items-center gap-2"><CircleDot size={14} aria-hidden className="text-muted-foreground" />{c.value === "altro" && tr("Categoria") + " · "}{tr(c.label)}</span> }))} />
  </div>;
  const assignment = <TaskAssignmentFields offices={availableOffices}
              people={[
                ...(user ? [{ id: user.id, name: tr("Me stesso") }] : []),
                ...teamMembers.filter(m => m.id !== user?.id).map(m => ({ id: m.id, name: [m.first_name, m.last_name].filter(Boolean).join(" ") || tr("Nome non disponibile") })),
                ...(editingTask?.assigned_to && editingTask.assigned_to !== user?.id && !teamMembers.some(m => m.id === editingTask.assigned_to)
                  ? [{ id: editingTask.assigned_to as string, name: [editingTask.assignee?.first_name, editingTask.assignee?.last_name].filter(Boolean).join(" ") || tr("Responsabile assegnato") }] : []),
              ]}
              manageOffices={isAdmin && !platform} userId={user?.id} officeId={formOffice} assigneeId={formAssignedTo}
              onOfficeChange={office => { setFormOffice(office); setFormAssignedTo(office ? "" : user?.id ?? ""); }}
              onAssigneeChange={setFormAssignedTo} icons={!!editingTask} pills={!editingTask} officeDisabled={!!editingTask}
              canAssignOthers={isAdmin} loading={offices.isLoading} error={offices.isError}
              onRetry={() => { void offices.refetch(); }} />;

  const dialog = (
      <TaskWorkspaceDialog create open={dialogOpen} editing={!!editingTask} expanded={dialogExpanded} chat={collaboration} closed={panelClosed}
        onOpenChange={next => { if (!next) closeDialog(); }}>
          <DialogHeader className={editingTask ? "sr-only" : undefined}>
            <DialogTitle>{readOnlyDialog ? tr("Dettagli attività") : editingTask ? tr("Modifica attività") : tr("Nuova attività")}</DialogTitle>
            <DialogDescription className="sr-only">{readOnlyDialog ? tr("Consulta assegnazione, scadenza e collegamenti dell’attività.") : editingTask ? tr("Aggiorna dettagli, responsabile e scadenza dell’attività.") : tr("Organizza il lavoro, scegli l’area e il responsabile.")}</DialogDescription>
          </DialogHeader>
          {editingTask&&<div className="task-topbar flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            {position>=0 && filteredTasks.length>1 && <div className="flex items-center text-muted-foreground">
              <button type="button" disabled={!position||mutationBusy} className="grid size-8 place-items-center rounded-lg hover:bg-muted disabled:opacity-30" aria-label={tr("Attività precedente")} title={`${position+1} / ${filteredTasks.length}`} onClick={()=>stepTask(-1)}><ArrowUp size={16} aria-hidden /></button>
              <button type="button" disabled={position===filteredTasks.length-1||mutationBusy} className="grid size-8 place-items-center rounded-lg hover:bg-muted disabled:opacity-30" aria-label={tr("Attività successiva")} title={`${position+1} / ${filteredTasks.length}`} onClick={()=>stepTask(1)}><ArrowDown size={16} aria-hidden /></button>
              <span className="px-1 text-xs tabular-nums">{position+1}/{filteredTasks.length}</span>
            </div>}
            <div className="me-auto min-w-0 text-[13px] text-muted-foreground">
              {tr("Attività")}
              {(editingTask.order?.order_code || formCollegamento?.etichetta) && <> <span aria-hidden>/</span> <span className="font-medium text-foreground">{editingTask.order?.order_code || formCollegamento?.etichetta}</span></>}
              {collaboration && <strong className="mt-1 block break-words text-sm text-foreground lg:hidden">{formTitle}</strong>}
            </div>
            {/* Stato, responsabile e data sono già campi della scheda: il riepilogo serve solo dove i campi non si vedono. */}
            <div className={cn("min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px]", collaboration ? "flex lg:hidden" : "hidden")}>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                <span aria-hidden className={cn("size-1.5 rounded-full", editingTask.completed_at ? "bg-emerald-500" : "bg-slate-400")} />
                {tr(getTaskStatusDefinition(editingTask.status,taskStatuses).label)}
              </span>
              <span className="flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere]">
                <UserIcon size={15} aria-hidden className="shrink-0 text-muted-foreground" />
                {editingTask.assigned_to===user?.id?tr("Io"):getAssigneeName(editingTask) || (editingTask.assigned_to ? tr("Responsabile assegnato") : tr("Da assegnare"))}
              </span>
              <span className={cn("inline-flex items-center gap-1.5 tabular-nums", editingTask.due_date && !isTaskDoneStatus(editingTask.status,taskStatuses) && editingTask.due_date.slice(0,10) < format(new Date(), "yyyy-MM-dd") && "font-medium text-destructive")}>
                <CalendarDays size={15} aria-hidden className="text-muted-foreground" />
                {editingTask.due_date?.slice(0,10).split("-").reverse().join("/")??tr("Senza data")}
              </span>
            </div>
            <TaskWindowTools onCopy={()=>void copyTaskLink(editingTask.id)} menu={(canDelete || canSeeTeam) && <DropdownMenu>
              <DropdownMenuTrigger asChild><button type="button" aria-label={tr("Altre azioni")} title={tr("Altre azioni")} disabled={mutationBusy}
                className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><MoreHorizontal size={17} aria-hidden /></button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canSeeTeam && <DropdownMenuItem asChild><Link to={`${regia}&attivita=${encodeURIComponent(editingTask.id)}`} onClick={e => { ricorda?.(editingTask.id); leaveTo(e, `${regia}&attivita=${encodeURIComponent(editingTask.id)}`); }}><ExternalLink className="me-2 size-4" />{tr("Apri {nome}", { nome: tr("Attività del team") })}</Link></DropdownMenuItem>}
                {canDelete && <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={async () => {
                  if (!taskSaveRef.current && await confirm({ title: tr("Eliminare l’attività?"), description: editingTask.title, confirmLabel: tr("Elimina"), variant: "destructive" })) {
                    taskSaveRef.current=true;
                    removeTask.mutate();
                  }
                }}><Trash2 className="me-2 size-4" />{tr("Elimina")}</DropdownMenuItem>}
              </DropdownMenuContent>
            </DropdownMenu>} {...{dialogExpanded,setExpanded,collaboration,setCollaboration}}/>
          </div>}
          <div className={cn(editingTask?"task-workspace-body":"space-y-4",editingTask&&collaboration&&"show-collaboration")}>
          <div className="task-editor-main min-w-0"><form className="min-w-0 space-y-3" id="attivita-modulo"
            onKeyDown={event => {
              if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
              event.preventDefault();
              const submit = event.currentTarget.ownerDocument.querySelector<HTMLButtonElement>('button[form="attivita-modulo"][type="submit"]');
              if (submit && !submit.disabled) submit.click();
            }} onSubmit={e => { e.preventDefault(); handleSave(); }}>
          <fieldset disabled={readOnlyDialog || mutationBusy} aria-busy={mutationBusy} className="min-w-0 space-y-3">
            {editingTask && <span className="ms-2 inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium">
              <CircleDot size={13} aria-hidden className="text-muted-foreground" />
              {tr(CATEGORY_OPTIONS.find(c => c.value === formCategory && c.value !== "altro")?.label ?? "Attività")}
            </span>}
            <div className="space-y-1.5">
              <Label className="sr-only" htmlFor="task-title">{tr("Titolo *")}</Label>
              {editingTask ? (
                <Textarea id="task-title" rows={1} required maxLength={250} value={formTitle}
                  className="border-transparent bg-transparent px-2 py-1 font-bold tracking-tight shadow-none hover:border-input disabled:cursor-default disabled:opacity-100"
                  onChange={e => setFormTitle(e.target.value.replace(/[\r\n]+/g, " "))}
                  onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); document.getElementById("task-notes")?.focus(); } }} />
              ) : (
                <Input className="task-create-title border-transparent bg-transparent px-2 font-bold tracking-tight shadow-none focus-visible:ring-1 focus-visible:ring-primary/50 focus-visible:ring-offset-0" id="task-title" placeholder={tr("Es. Confermare l’ordine al fornitore")} required maxLength={250} value={formTitle} onChange={e => setFormTitle(e.target.value)} autoFocus />
              )}
            </div>
            {!editingTask && notesField}
            {!editingTask && <div className="task-pills">
              {assignment}
              <div className="task-pill task-due-pill">
                <CalendarDays size={15} aria-hidden className="shrink-0 text-muted-foreground" />
                <div className="task-dates"><label className={cn(!formDueDate && "is-empty")}><span>{tr("Scadenza")}</span>
                  <input id="task-due" type="date" aria-label={tr("Scadenza")} value={formDueDate} onClick={openPicker} onChange={e => setFormDueDate(e.target.value)} />
                </label></div>
                {formDueDate
                  ? <button type="button" aria-label={tr("Senza data")} title={tr("Senza data")} onClick={() => setFormDueDate("")} className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted"><X size={14} aria-hidden /></button>
                  : quickDates}
              </div>
              {/* Lo stato si chiede solo quando la si crea da una colonna della bacheca. */}
              {formStatus !== initialStatus && <div className="task-pill">
                <Label className="sr-only" htmlFor="task-status">{tr("Stato")}</Label>
                <OfficeSelect id="task-status" label={tr("Stato")} value={formStatus} onValueChange={setFormStatus} options={taskStatuses.filter(v => v.stage !== "blocked").map(v => ({ value: v.value, label: tr(v.label) }))} />
              </div>}
              <div className="task-pill">
                <Label className="sr-only" htmlFor="task-priority">{tr("Priorità")}</Label>
                <OfficeSelect id="task-priority" label={tr("Priorità")} value={formPriority} onValueChange={setFormPriority} options={priorityOptions} />
              </div>
              {categoryField}
            </div>}
            </fieldset>
            {editingTask && <>
              <div ref={setSilvioTarget} />
              <div className="task-props">
                <fieldset disabled={readOnlyDialog || mutationBusy} className="contents">
                  <div className="task-prop">
                    <Label htmlFor="task-status"><CircleDot size={16} aria-hidden />{tr("Stato")}</Label>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <OfficeSelect id="task-status" label={tr("Stato")} disabled={isTaskBlockedStatus(editingTask.status, taskStatuses)}
                        className={cn("task-status-pill", TASK_STATUS_TONE_CLASSES[definizione.tone].badge)}
                        value={formStatus} onValueChange={setFormStatus} options={taskStatuses.map(v => ({ value: v.value, label: tr(v.label) }))} />
                      {doneStatus && openStatus && !readOnlyDialog && !isTaskBlockedStatus(editingTask.status, taskStatuses) &&
                        <button type="button" aria-label={stage === "done" ? tr("Riapri") : tr("Completa")} title={stage === "done" ? tr("Riapri") : tr("Completa")}
                          aria-pressed={stage === "done"} onClick={() => setFormStatus(stage === "done" ? openStatus : doneStatus)}
                          className="grid size-7 shrink-0 place-items-center rounded-md bg-muted text-muted-foreground hover:bg-emerald-100 hover:text-emerald-700 aria-pressed:bg-emerald-600 aria-pressed:text-white">
                          <Check size={15} aria-hidden />
                        </button>}
                    </div>
                  </div>
                  {assignment}
                  <div className="task-prop order-3">
                    <Label htmlFor="task-due"><CalendarDays size={16} aria-hidden />{tr("Date")}</Label>
                    <div className="min-w-0">
                      <div className="task-dates">
                        <label className={cn(!start && "is-empty")}><span>{tr("Inizio")}</span>
                          <input type="date" aria-label={tr("Inizio previsto")} disabled={!record.isSuccess} aria-invalid={wrongDates || undefined} value={start} onClick={openPicker}
                            onChange={e => setExtra({ ...extra, planned_start: e.target.value || null })} />
                        </label>
                        <ArrowRight size={13} aria-hidden className="shrink-0 text-muted-foreground rtl:rotate-180" />
                        <label className={cn(!formDueDate && "is-empty", late && "font-medium text-destructive")}><span>{tr("Scadenza")}</span>
                          <input id="task-due" type="date" aria-label={tr("Scadenza")} value={formDueDate} onClick={openPicker} onChange={e => setFormDueDate(e.target.value)} />
                        </label>
                      </div>
                      {wrongDates && <p role="alert" className="px-2 text-xs text-destructive">{tr("La scadenza è prima dell’inizio")}</p>}
                      {!readOnlyDialog && (!formDueDate || late) && quickDates}
                    </div>
                  </div>
                  <div className="task-prop order-4">
                    <Label htmlFor="task-priority"><Flag size={16} aria-hidden />{tr("Priorità")}</Label>
                    <OfficeSelect id="task-priority" label={tr("Priorità")} value={formPriority} onValueChange={setFormPriority} options={priorityOptions} />
                  </div>
                </fieldset>
                {editingTask.assigned_to === user?.id && <div className="task-prop order-5">
                  <span><Clock size={16} aria-hidden />{tr("Tempo")}</span>
                  <div ref={setTimerTarget} className="flex min-w-0 items-center px-2" />
                </div>}
                {companyId && dialogOpen && !readOnlyDialog && <div className="task-prop order-6">
                  <span><Tag size={16} aria-hidden />{tr("Etichette")}</span>
                  <Suspense fallback={null}><TaskTags key={editingTask.id} task={editingTask} companyId={companyId} /></Suspense>
                </div>}
              </div>
              <fieldset disabled={readOnlyDialog || mutationBusy} className="task-notes-block min-w-0">{notesField}</fieldset>
            </>}
            <fieldset disabled={readOnlyDialog || mutationBusy} className={"min-w-0"}>
            <TaskSection icon={CalendarClock} title={tr("Pianificazione")} hint={planHint} onInvalidCapture={e => { e.currentTarget.open = true; }}>
              {companyId&&dialogOpen&&<Suspense fallback={null}><TaskContext key={editingTask?.id??"new"} company={companyId} taskId={editingTask?.id} patch={extra} change={setExtra} due={formDueDate} hideStart={!!editingTask}/></Suspense>}
            </TaskSection>
            <TaskSection open={!editingTask && !!(internal || formOrder || formCollegamento)} icon={Link2} title={tr("Collegamenti e organizzazione")} hint={linkHint}>
            <section className="task-lines" aria-label={tr("Collegamenti e organizzazione")}>
              {isAdmin && companyId && user && !formOrder && dialogOpen && <Suspense fallback={null}><ProjectPicker companyId={companyId} userId={user.id} taskId={editingTask?.id} value={internal} onChange={setInternal}/></Suspense>}
              {canViewOrders && <div>
                <TaskOrderLink companyId={companyId} value={formOrder} fixed={!!editingTask?.order_id}
                  disabled={!canLinkOrder} onChange={order => { setFormOrder(order); if (order && formCategory === "altro") setFormCategory("ordini"); }} />
                {isAdmin && editingTask?.order_id && editingTask.activity_scope==="ufficio" && !readOnlyDialog &&
                  <details key={editingTask.id} className="px-3 pb-3 text-xs">
                    <summary className="cursor-pointer text-primary">{tr("Sposta in un’altra commessa")}</summary>
                    <p className="my-2 text-muted-foreground">{tr("Solo per attività autonome senza dipendenze o documenti. Salva prima eventuali modifiche.")}</p>
                    <TaskOrderLink companyId={companyId} value={moveTo} disabled={dirty} onChange={setMoveTo}/>
                    <Button type="button" className="mt-2" size="sm" variant="outline" disabled={dirty||!moveTo||moveTo===editingTask.order_id}
                      onClick={async()=>{
                        if(!taskSaveRef.current && await confirm({title:tr("Spostare subito l’attività nella commessa selezionata?"),confirmLabel:tr("Sposta")})){
                          taskSaveRef.current=true;
                          moveTask.mutate();
                        }
                      }}>{tr("Sposta")}</Button>
                  </details>}
              </div>}
            {/* Senza questo campo l'attività nasceva slegata: non si vedeva né
                nella scheda del cliente né in quella dell'opportunità. */}
            <div className="task-line">
              <Label htmlFor="task-link"><UserIcon size={15} aria-hidden className="task-line-icon" />{tr("Cliente / Opportunità")}</Label>
              <CollegaAttivitaPicker id="task-link" companyId={companyId} valore={formCollegamento} allowContacts={isAdmin || canViewMarketingContacts} allowOpportunities={isAdmin || canViewMarketingOpportunities} onChange={setFormCollegamento} />
              {formCollegamento?.tipo === "opportunita" && canViewMarketingOpportunities && (
                <Link to={linkOpportunita(crmBase, formCollegamento.id)} onClick={e => leaveTo(e, linkOpportunita(crmBase, formCollegamento.id))} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  <ExternalLink className="h-3 w-3" />
                  {tr("Apri l'opportunità")}
                </Link>
              )}
              {formCollegamento?.tipo === "contatto" && canViewMarketingContacts && (
                <Link to={linkContatto(crmBase, formCollegamento.id)} onClick={e => leaveTo(e, linkContatto(crmBase, formCollegamento.id))} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  <ExternalLink className="h-3 w-3" />
                  {tr("Apri il contatto")}
                </Link>
              )}
            </div>
              {editingTask && categoryField}
              {companyId && !platform && dialogOpen && <TaskCorrelationPicker key={editingTask?.id??"new"} company={companyId} taskId={editingTask?.id}
                patch={related} onChange={setRelated} disabled={readOnlyDialog || mutationBusy}>
                {(free, open) => <Suspense fallback={null}><TaskLinks company={companyId} taskId={editingTask?.id} patch={extra} change={setExtra}
                  direct={free} openDirect={open} readOnly={readOnlyDialog}/></Suspense>}
              </TaskCorrelationPicker>}
            </section>
            </TaskSection>
            {companyId&&user&&<TaskExtras readOnly={readOnlyDialog} key={[companyId,user.id,formCategory,editingTask?.id].join(":")} scope={companyId+":"+user.id} category={formCategory} notes={formNotes} setNotes={setFormNotes}/>}
          </fieldset>
          </form>
          {editingTask && dialogOpen && !readOnlyDialog && companyId && <Suspense fallback={null}>
            <TaskMore key={editingTask.id} task={editingTask} companyId={companyId}/>
          </Suspense>}
          {editingTask && <>
            <div ref={setSummaryTarget} />
            <button type="button" className={taskRow} onClick={() => showSection("checklist")}><ListChecks size={16} aria-hidden className="shrink-0 text-muted-foreground" />{tr("Checklist")}{!readOnlyDialog && <Plus size={15} aria-hidden className="ms-auto shrink-0 text-eic-orange-deep dark:text-orange-300" />}</button>
            <button type="button" className={taskRow} onClick={() => showSection("files")}><Paperclip size={16} aria-hidden className="shrink-0 text-muted-foreground" />{readOnlyDialog ? tr("Allegati") : <>{tr("Allega file")}<Plus size={15} aria-hidden className="ms-auto shrink-0 text-eic-orange-deep dark:text-orange-300" /></>}</button>
          </>}
          </div>

          {editingTask&&companyId&&dialogOpen&&<Suspense fallback={<TabFallback/>}><TaskDiscussion
            panel={{section, asked, setSection, closed:panelClosed, setClosed:closePanel, created, nascita:born?{quando:born,chi:record.data?.created_by??editingTask.created_by??null}:undefined, silvio:silvioTarget, timer:timerTarget, activity:!readOnlyDialog}}
            summary={{target:summaryTarget, base:taskBase}} completed={isTaskDoneStatus(editingTask.status,taskStatuses)} orderId={editingTask.order_id} estimate={extra.estimated_hours??editingTask.estimated_hours} disabled={!!editingTask.completed_at||isTaskDoneStatus(editingTask.status,taskStatuses)||isTaskBlockedStatus(editingTask.status,taskStatuses)} key={editingTask.id} id={editingTask.id} company={companyId} title={editingTask.title} assignee={editingTask.assigned_to} name={getAssigneeName(editingTask)||tr("assegnatario")} readOnly={readOnlyDialog} commentsReadOnly={external ? !!solaLettura : readOnlyDialog}/></Suspense>}
          </div>
          <DialogFooter className="gap-2">
            {dirty && !readOnlyDialog && <p role="status" className="flex items-center gap-2 text-xs text-muted-foreground max-sm:!basis-full sm:me-auto">
              <span aria-hidden className="size-1.5 rounded-full bg-amber-500" />{tr("Modifiche non salvate")}</p>}
            <Button type="button" variant="outline" disabled={mutationBusy} onClick={closeDialog}>{readOnlyDialog ? tr("Chiudi") : tr("Annulla")}</Button>
            {!readOnlyDialog && <Button type="submit" className={editingTask ? undefined : "bg-eic-orange-deep text-white hover:bg-orange-700"} aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl / ⌘ + Invio" form="attivita-modulo" disabled={!formTitle.trim() || mutationBusy || (!editingTask && (offices.isLoading || offices.isError))}>
              {(createTask.isPending || updateTask.isPending) && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {editingTask ? tr("Salva modifiche") : tr("Crea attività")}
            </Button>}
          </DialogFooter>
      </TaskWorkspaceDialog>
  );
  return { dialog, openCreate, openEdit, mutationBusy, createTask, updateTask, setCollaboration,
    setFormDueDate, setFormTitle, setFormNotes, setFormOrder, setFormCategory, setInternal,
    setFormAssignedTo, setFormPriority, setFormStatus, taskSaveRef, defaultAssignee, copyTaskLink };
}

export function MieAttivita({ calendarDrag, teamScope = false, focusRequest, vista, initialDueDate, calendarDate, onCalendarDateClear, openTaskRequest, filter: controlledFilter, onFilterChange }: { calendarDrag?: React.MutableRefObject<((date: string) => void) | null>; teamScope?: boolean; focusRequest?: number; vista?: "elenco"|"progetti"|"pipeline"|"gantt"|"agenda"|"squadra"; initialDueDate?: AddTaskRequest | null; calendarDate?: string | null; onCalendarDateClear?: () => void; openTaskRequest?: { id: string; requestId: number } | null; filter?: TaskFilter; onFilterChange?: (filter: TaskFilter) => void }) {
  const { user, effectiveCompany, role, isImpersonating } = useAuth();
  const tr = useT();
  const platform = effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID;
  const crmBase = platform ? "/admin/marketing" : "/azienda/marketing";
  const { isLoading: loadingAccess, canViewTeamTasks, solaLettura, canViewMarketingContacts, canViewMarketingOpportunities, canViewOrders, canEditOrders, isAdmin: adminAccess } = usePermissions();
  const isAdmin = role === "company_admin" || (role === "super_admin" && (platform || isImpersonating) && adminAccess);
  const creaTitle = solaLettura ? tr("Sei in sola lettura") : undefined;
  // La lista è sempre personale. Il permesso team abilita il passaggio alla
  // Regia, dove la lettura segue i permessi e la visibilità assegnata.
  const seesTeamTasks = isAdmin || canViewTeamTasks;
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  const { initial, scope } = useRitornoElenco();
  const [localFilter, setLocalFilter] = useState<TaskFilter>(initial?.filter ?? "tutte");
  const filter = controlledFilter ?? localFilter;
  const setFilter = (next: TaskFilter) => { setLocalFilter(next); onFilterChange?.(next); };

  const quickAddRef = useRef<HTMLInputElement>(null);
  const elencoRef = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  // Mobile: la riga «Aggiungi attività…» non sta fissa sopra la lista, la apre
  // «Nuova» in testata e si richiude quando resta vuota.
  const [aggiuntaAperta, setAggiuntaAperta] = useState(false);
  const apriAggiunta = () => {
    // flushSync: il focus deve partire dentro il tocco, se no iOS non apre la tastiera.
    flushSync(() => setAggiuntaAperta(true));
    quickAddRef.current?.focus();
  };
  const [priorityFilter, setPriorityFilter] = useViewPreference<string>("agenda.priority", "all", undefined, initial?.priorityFilter);
  const [searchQuery, setSearchQuery] = useState(initial?.searchQuery ?? "");
  const [taskToDelete, setTaskToDelete] = useState<{ id: string; updated_at?: string } | null>(null);
  const [bulkConfirmOpen, setBulkConfirmOpen] = useState(false);

  const [compact, setCompact] = useViewPreference<boolean>("agenda.compact", vista === "elenco" || vista==="agenda", undefined, initial?.compact);
  // Modalità selezione multipla: di default la card mostra SOLO il cerchio
  // "completa"; il checkbox di selezione compare unicamente in questa modalità,
  // così l'utente non vede mai due controlli (cerchio + quadrato) insieme.
  const [selectionMode, setSelectionMode] = useState(false);
  const [groupBy, setGroupBy] = useViewPreference<GroupBy>("agenda.group", "none", GROUP_OPTIONS.map(g => g.value), initial?.groupBy);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  // Mobile: le opzioni di raggruppamento stanno in un pannello.
  const [filtriAperti, setFiltriAperti] = useState(false);

  const canLinkOrder = !platform && (isAdmin || canEditOrders);

  const [areaView, setAreaView] = useViewPreference<string>("agenda.area", "all", undefined, initial?.areaView);
  const draft = useTaskDraft(JSON.stringify([scope,areaView,calendarDate,solaLettura]));
  const {text:quickAddTitle, edit:setQuickAddTitle} = draft;
  const [ordering, setOrdering] = useViewPreference<string>("agenda.order", "priority", ["priority","due","order"], initial?.ordering);
  const [lastFocus, setLastFocus] = useState(focusRequest);
  if (lastFocus !== focusRequest) {
    setLastFocus(focusRequest);
    setAreaView("all");
    setPriorityFilter("all");
    setSearchQuery("");
    setCollapsedGroups(new Set());
  }
  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null);
  const offices = useUfficiAttivi(companyId);
  const availableOffices = offices.data.filter(o => isAdmin || o.membri.includes(user?.id ?? ""));


  const { data: allTasks = [], isLoading, isError, refetch } = useDashboardTasks();
  const observedStatuses = useMemo(() => [...new Set(allTasks.map(t => t.status))], [allTasks]);
  const { statuses: taskStatuses } = useTaskStatuses(companyId, observedStatuses);
  const oggi = format(new Date(), "yyyy-MM-dd");
  const today = useMemo(() => parseISO(oggi), [oggi]);
  const tasksDiChi = useMemo(() => dashboardTasksForAssignee(allTasks, "me", user?.id).filter(t => areaView === "all" || (areaView === "personal" ? !t.ufficio_id : areaView === "direct" ? t.assigned_to === user?.id : t.ufficio_id === areaView)), [allTasks, user?.id, areaView]);
  const priorityTasks = useMemo(() => priorityFilter === "all" ? tasksDiChi :
    tasksDiChi.filter(task => (task.priority ?? "normale") === priorityFilter), [tasksDiChi, priorityFilter]);
  const resetList = () => {
    onCalendarDateClear?.();
    setAreaView("all");
    setFilter("tutte");
    setSearchQuery("");
    setPriorityFilter("all");
    setSelectedIds(new Set());
  };
  const filteredTasks = useMemo(() => {
    const result = filterDashboardTasks(priorityTasks, filter, today, searchQuery, calendarDate, taskStatuses);
    return ordinaAttivita(result, ordering, taskStatuses);
  }, [priorityTasks, filter, today, searchQuery, calendarDate, taskStatuses, ordering]);
  const filterTotal = searchQuery.trim() || priorityFilter !== "all" ? filterDashboardTasks(tasksDiChi,filter,today,"",calendarDate,taskStatuses).length : filteredTasks.length;
  const selectedOffice = availableOffices.find(o => o.id === areaView);
  const stats = useMemo(() => dashboardTaskStats(priorityTasks, today, taskStatuses), [priorityTasks, today, taskStatuses]);
  const filterKey = JSON.stringify([companyId, user?.id, role, isAdmin, solaLettura, seesTeamTasks,
    loadingAccess, vista, areaView, priorityFilter, ordering, filter, searchQuery, calendarDate]);
  const [pagination, setPagination] = useState({ key: filterKey, page: initial?.page ?? 1 });
  if (pagination.key !== filterKey) setPagination({ key: filterKey, page: 1 });
  const page = pagination.key === filterKey ? pagination.page : 1;
  const setPage = (next: number) => setPagination({ key: filterKey, page: next });
  // Senza un ordine o un gruppo scelto l'elenco è già diviso per scadenza.
  const perScadenza = groupBy === "none" && ordering === "priority" && filter === "tutte" && !calendarDate;
  const pagine = useMemo(() => {
    if (groupBy === "none" && !perScadenza) return null;
    const gruppoDi = (t: DashboardTask) => groupBy === "priority" ? (PRIORITY_CONFIG[t.priority ?? "normale"] ?? PRIORITY_CONFIG.normale).label
      : groupBy === "category" ? CATEGORY_OPTIONS.find(c => c.value === t.category)?.label ?? "Altro"
        : groupBy === "order" ? t.order?.order_code || "Senza commessa"
          : groupBy === "status" ? getTaskStatusDefinition(t.status, taskStatuses).label
            : groupBy === "assignee" ? [t.assignee?.first_name, t.assignee?.last_name].filter(Boolean).join(" ") || "Da assegnare"
              : dashboardTaskDateGroup(t, today, taskStatuses);
    return pagineAGruppi(filteredTasks, gruppoDi, {
      chiusi: collapsedGroups,
      ordine: groupBy === "priority" ? PRIORITA.map(p => PRIORITY_CONFIG[p].label) : groupBy === "status" ? taskStatuses.map(s => s.label) : groupBy === "date" || perScadenza ? GRUPPI_DATA : [],
      ultimo: groupBy === "category" ? "Altro" : groupBy === "order" ? "Senza commessa" : groupBy === "assignee" ? "Da assegnare" : undefined,
    });
  }, [filteredTasks, groupBy, perScadenza, collapsedGroups, today, taskStatuses]);
  const pageCount = Math.max(1, pagine ? pagine.length : Math.ceil(filteredTasks.length / 20));
  const currentPage = Math.min(page, pageCount);
  const gruppi = pagine?.[currentPage - 1];
  const visibleTasks = pagine ? (gruppi ?? []).flatMap(g => g.righe) : filteredTasks.slice((currentPage - 1) * 20, currentPage * 20);
  const cambiaPagina = (next: number) => { setPage(next); setSelectedIds(new Set()); primaRiga(elencoRef.current); };

  const ricorda = (id: string) => ultimoElenco.set(queryClient, {
    key: scope, id, areaView, priorityFilter, ordering, searchQuery, filter, calendarDate, page: currentPage, compact, groupBy,
  });
  const ritornoRef = useRef<HTMLButtonElement>(null);
  const restored = useRef(false);
  useEffect(() => {
    if (!initial || restored.current || isLoading || loadingAccess) return;
    restored.current = true;
    if (ultimoElenco.get(queryClient) === initial) ultimoElenco.delete(queryClient);
    ritornoRef.current?.focus();
    ritornoRef.current?.scrollIntoView({block:"nearest"});
  }, [initial, isLoading, loadingAccess, queryClient]);

  // Una modifica del perimetro invalida l’intera selezione, anche tornando indietro.
  const selectable: DashboardTask[] = loadingAccess || isLoading || isError || solaLettura || !companyId || !user
    ? [] : visibleTasks.filter(t => !isTaskBlockedStatus(t.status, taskStatuses) && (isAdmin || t.assigned_to === user.id));
  const selectionKey = JSON.stringify([filterKey, currentPage, groupBy,
    selectable.map(t => [t.id, t.updated_at, t.status, t.assigned_to])]);
  const [selection, setSelection] = useState({ key: selectionKey, ids: new Set<string>() });
  if (selection.key !== selectionKey) {
    setSelection({ key: selectionKey, ids: new Set() });
    if (bulkConfirmOpen) setBulkConfirmOpen(false);
  }
  const selectedIds = selection.key === selectionKey ? selection.ids : new Set<string>();
  const setSelectedIds = (next: Set<string> | ((ids: Set<string>) => Set<string>)) =>
    setSelection(prev => ({ key: selectionKey, ids: typeof next === "function"
      ? next(prev.key === selectionKey ? prev.ids : new Set<string>()) : next }));
  const allSelected = selectable.length > 0 && selectable.every(t => selectedIds.has(t.id));
  const confermaBulk = useConfermaQuantita(selectedIds.size, bulkConfirmOpen);
  const dopoElimina = useRitornoFuoco(!!taskToDelete);
  const dopoEliminaTutte = useRitornoFuoco(bulkConfirmOpen);
  const dopoFiltri = useRitornoFuoco(filtriAperti);
  const checkSelection = (ids: string[]) => {
    checkWrite();
    if (!ids.length || ids.length !== selectedIds.size || new Set(ids).size !== ids.length ||
      ids.some(id => !selectedIds.has(id) || !selectable.some(t => t.id === id))) {
      throw new Error(tr("Selezione cambiata. Seleziona di nuovo le attività."));
    }
  };

  // ── Mutations ──
  // Anche i cambi di stato e le azioni multiple possono coinvolgere più commesse.
  const invalidate = () => invalidateOfficeWorkspace(queryClient);
  const claimAreaTask = async (id: string, release: boolean) => {
    if (claimingTaskId) return;
    setClaimingTaskId(id);
    try {
      const { error } = await supabase.rpc("attivita_prendi_in_carico" as never, { p_task: id, p_rilascia: release } as never);
      if (error) throw error;
      toast.success(release ? tr("Attività restituita all’area") : tr("Presa in carico confermata"));
    } catch (error) { toast.error(messaggioErrore(error, tr("Presa in carico non confermata"))); }
    finally { setClaimingTaskId(null); await invalidate(); }
  };
  const checkWrite = () => { if (loadingAccess || !companyId || !user?.id || solaLettura) throw new Error(tr("Non puoi modificare le attività in questo momento.")); };


  const deleteTask = useMutation({
    mutationFn: async ({ id: taskId, updated_at: version }: { id: string; updated_at?: string }) => {
      checkWrite();
      let q = supabase.from("tasks").delete().eq("id", taskId).eq("company_id", companyId!);
      if (!isAdmin) q = q.eq("assigned_to", user!.id);

      if (version) q = q.eq("updated_at", version);
      const { error } = await q.select("id").single();
      if (error) throw error;
    },
    onSuccess: async () => { toast.success(tr("Attività eliminata")); await invalidate(); },
    onError: (err: any) => { toast.error(tr("Errore: {messaggio}", { messaggio: err.message ?? tr("Riprovare") })); void invalidate(); },
  });

  // Bulk update mutation
  const bulkDelete = useMutation({
    mutationFn: async (ids: string[]) => {
      checkSelection(ids);
      let q = supabase.from("tasks").delete().in("id", ids).eq("company_id", companyId!);
      if (!isAdmin) q = q.eq("assigned_to", user!.id);

      const { data, error } = await q.select("id");
      if (error) throw error;
      if (data?.length !== new Set(ids).size) throw new Error(tr("Alcune attività non sono più modificabili. Aggiorna la lista prima di riprovare."));
    },
    onSuccess: async (_, ids) => {
      toast.success(tr("{n} attività eliminate", { n: ids.length }));
      setSelectedIds(new Set());
      await invalidate();
    },
    onError: (err: any) => { toast.error(tr("Errore: {messaggio}", { messaggio: err.message ?? tr("Riprovare") })); void invalidate(); },
  });

  // Chi ha solo la visione team vede le attività altrui in sola lettura.
  const gestibile = (t: { assigned_to?: string | null; status: string }) =>
    !loadingAccess && !!companyId && !!user?.id && !solaLettura && (isAdmin || t.assigned_to === user.id) && !isTaskBlockedStatus(t.status, taskStatuses);
  const { applicaStato, cambia, cambiaMolte, inCorso } = useCambioRapido({ companyId, userId: user?.id, admin: isAdmin, statuses: taskStatuses, puo: gestibile, aggiorna: invalidate });

  // La data di un'attività d'area la cambia solo chi l'ha creata.
  const dataModificabile = (t: DashboardTask) => isAdmin || !t.ufficio_id || t.created_by === user?.id;
  const cambiaSelezione = async (field: "status" | "priority" | "due_date", value: string) => {
    const ids = [...selectedIds];
    try { checkSelection(ids); } catch (err) {
      toast.error(err instanceof Error ? err.message : tr("Riprovare"));
      void invalidate();
      return;
    }
    if (await cambiaMolte(selectable.filter(t => selectedIds.has(t.id)), field, value)) setSelectedIds(new Set());
  };

  const { dialog, openCreate, openEdit, mutationBusy, createTask, setCollaboration,
    setFormTitle, setFormNotes, setFormOrder, setFormCategory, setInternal,
    setFormAssignedTo, setFormPriority, setFormStatus, taskSaveRef, defaultAssignee, copyTaskLink } = useTaskEditor({
      filteredTasks, taskStatuses, ricorda,
      busy: deleteTask.isPending || bulkDelete.isPending || inCorso,
    });

  const openedRequest = useRef<number | null>(null);
  useEffect(() => {
    if (!openTaskRequest || openedRequest.current === openTaskRequest.requestId) return;
    const task = tasksDiChi.find(t => t.id === openTaskRequest.id);
    if (!task) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) { openedRequest.current = openTaskRequest.requestId; openEdit(task); } });
    return () => { cancelled = true; };
  }, [openTaskRequest, tasksDiChi, openEdit]);
  useEffect(() => {
    if (!initialDueDate?.date) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) openCreate(initialDueDate.date); });
    return () => { cancelled = true; };
  }, [initialDueDate, openCreate]);


  const pendingDelete = usePendingDelete(JSON.stringify([companyId,user?.id,role,solaLettura]));
  const {literal,setLiteral}=draft;
  const intent=quickIntent(quickAddTitle,format(today,"yyyy-MM-dd"),literal);
  const quickDate=intent.due || calendarDate;
  const handleQuickAdd = () => {
    if (!quickAddTitle.trim() || solaLettura || mutationBusy || taskSaveRef.current) return;
    if (!["all","direct","personal"].includes(areaView) && !selectedOffice) {
      toast.error(tr("Area non disponibile"));
      return;
    }
    const key = JSON.stringify([companyId, user?.id, selectedOffice?.id, intent.title,intent.priority,quickDate]);
    const requestId = draft.request(key);
    taskSaveRef.current = true;
    createTask.mutate({
      requestId, ufficio_id: selectedOffice?.id, title: intent.title,
      priority: intent.priority, category: "altro", due_date: quickDate || undefined, assigned_to: defaultAssignee,
    }, {onSuccess: () => {
      draft.clear(requestId);
      if (isMobile) setAggiuntaAperta(false);
    }});
  };

  // La stessa avanzata di stato della Regia: rispetta revisione e attività in attesa.
  const markDone = (t: any) => {
    if (solaLettura || mutationBusy || isTaskBlockedStatus(t.status, taskStatuses)) return;
    const next = getNextTaskStatusForQuickAction(t.status, taskStatuses);
    void applicaStato(t, next.value);
  };

  const toggleSelect = (id: string) => {
    const task = allTasks.find(t => t.id === id);
    if (solaLettura || mutationBusy || !task || isTaskBlockedStatus(task.status, taskStatuses) || (!isAdmin && task.assigned_to !== user?.id)) return;
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    // Solo le task gestibili: chi ha la visione team (non admin) vede anche
    // task altrui in sola lettura — selezionarle gonfierebbe i conteggi bulk
    // mentre le mutation (assigned_to = me) le salterebbero in silenzio.
    setSelectedIds(allSelected ? new Set() : new Set(selectable.map(t => t.id)));
  };

  const toggleGroup = (key: string) => {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  };

  const hasSelection = selectedIds.size > 0;
  const sceltaAttiva = hasSelection && !solaLettura && !mutationBusy;
  const dateScelte = visibleTasks.every(t => !selectedIds.has(t.id) || dataModificabile(t));
  const statoFatto = (taskStatuses.find(s => s.value === "completata") ?? taskStatuses.find(s => isTaskDoneStatus(s.value, taskStatuses)))?.value ?? "completata";

  // ── Render task card ──
  const preferenceKey="attivita:colonne:"+companyId+":"+user?.id;
  const [columns,setColumns]=useState(()=>{
    const defaults={order:true,status:true,priority:true,activity:true,width:160};
    try{
      const data=JSON.parse(localStorage.getItem(preferenceKey)??"null");
      if(data&&["order","status","priority","activity"].every(k=>typeof data[k]==="boolean")&&Number.isFinite(data.width))
        return {...defaults,order:!!data.order,status:!!data.status,priority:!!data.priority,activity:!!data.activity,width:Math.max(90,Math.min(250,Number(data.width)))};
    }catch{ /* Preferenze locali facoltative */ }
    return defaults;
  });
  const saveColumns=(c:typeof columns)=>{
    setColumns(c);
    try{localStorage.setItem(preferenceKey,JSON.stringify(c))}catch{ /* navigazione privata */ }
  };
  const signals=useTaskSignals(companyId,user?.id,JSON.stringify([role,seesTeamTasks,solaLettura]),visibleTasks.map(t=>t.id),
    columns.activity&&!platform&&!loadingAccess&&!isError&&!isLoading&&(vista==="elenco"||vista==="agenda"));
  // Nell'agenda personale è quasi sempre «Io»: la colonna c'è solo se in pagina compare qualcun altro.
  const colonnaPersona = visibleTasks.some(t => t.assigned_to !== user?.id);
  const renderTask=(t:DashboardTask)=><TaskBranch key={t.id} company={companyId??""} scope={JSON.stringify([user?.id,role,seesTeamTasks,solaLettura])} row={signals.get(t.id)} inRiga>{incarichi=>renderRow(t,incarichi)}</TaskBranch>;
  // Raggruppate per commessa, il codice è già nel titolo del gruppo.
  const colonnaCommessa = columns.order && groupBy !== "order";
  const renderRow = (t: any, incarichi: React.ReactNode) => {
    const indicators=<TaskSignals inRiga row={signals.get(t.id)} open={()=>{openEdit(t);setCollaboration(true)}}/>;
    const cfg = PRIORITY_CONFIG[t.priority ?? "normale"] ?? PRIORITY_CONFIG.normale;
    const pallino = PRIORITY_DOT[t.priority ?? "normale"] ?? PRIORITY_DOT.normale;
    const definition = getTaskStatusDefinition(t.status, taskStatuses);
    const stCfg = { label: definition.label, className: TASK_STATUS_TONE_CLASSES[definition.tone].badge };
    const blocked = isTaskBlockedStatus(t.status, taskStatuses);
    const nextStatus = getNextTaskStatusForQuickAction(t.status, taskStatuses);
    const scaduta = t.due_date && !isTaskDoneStatus(t.status, taskStatuses) && !blocked && isBefore(parseISO(t.due_date.slice(0, 10)), today) && !isToday(parseISO(t.due_date.slice(0, 10)));
    const isDone = isTaskDoneStatus(t.status, taskStatuses);
    const isSelected = selectedIds.has(t.id);
    // Chi ha solo la visione team (non admin) vede le task altrui in sola
    // lettura: le mutation lato client filtrano già assigned_to = me.
    const canManage = !loadingAccess && !solaLettura && !mutationBusy && (isAdmin || t.assigned_to === user?.id);

    const assigneeName = getAssigneeName(t);
    // A chi è attaccata: si legge dalla riga, senza aprirla, e si apre con un clic se si può vedere quella pagina.
    const collegata = etichettaCollegamento(t);
    const hrefCollegata = collegata?.icona === "opportunita"
      ? (t.opportunity_id && canViewMarketingOpportunities ? linkOpportunita(crmBase, t.opportunity_id) : null)
      : collegata && t.contact_id && canViewMarketingContacts ? linkContatto(crmBase, t.contact_id) : null;

    const lateDays = !isDone && t.due_date ? differenceInCalendarDays(today,parseISO(t.due_date.slice(0,10))) : 0;
    const delay = lateDays > 0 ? tr("Giorni di ritardo · {n}", {n:lateDays}) : null;
    // Nella tabella stato, priorità e scadenza si cambiano dalla loro casella: qui non si ripetono.
    const inTabella = compact && !isMobile;
    const spostabile = !isDone && !blocked && dataModificabile(t);
    const cambiaRiga = (field: Field, value: string) => { void cambia(t, field, value); };
    const azioni = canManage && <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative z-10 h-8 w-8 shrink-0 text-muted-foreground md:h-7 md:w-7" aria-label={tr("Azioni attività")}><MoreHorizontal className="h-4 w-4" /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {/* Sul telefono «Modifica» è il tocco sulla riga e «Passa a…» il cerchio. */}
        {!isMobile && <DropdownMenuItem onClick={() => openEdit(t)}><Pencil className="me-2 size-4" />{tr("Modifica")}</DropdownMenuItem>}
        <DropdownMenuItem onSelect={() => { openEdit(t); setCollaboration(true); }}><MessageSquare className="me-2 size-4" />{tr("Messaggi")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void copyTaskLink(t.id)}><Link2 className="me-2 size-4" />{tr("Copia link")}</DropdownMenuItem>
        {!inTabella && !isDone && !blocked && <>
          <DropdownMenuSeparator />
          {!isMobile && <DropdownMenuItem onClick={() => markDone(t)}><CheckCircle2 className="me-2 size-4" />{tr("Passa a {stato}", { stato: tr(nextStatus.label) })}</DropdownMenuItem>}
          {t.status === "da_fare" && <DropdownMenuItem onClick={() => void applicaStato(t, "in_corso")}><PlayCircle className="me-2 size-4" />{tr("Inizia (In corso)")}</DropdownMenuItem>}
          {spostabile && <DropdownMenuItem onClick={() => void cambia(t, "due_date", format(addDays(today, 1), "yyyy-MM-dd"))}><CalendarClock className="me-2 size-4" />{tr("Scadenza")} · {tr("Domani")}</DropdownMenuItem>}
          {spostabile && scaduta && <DropdownMenuItem onClick={() => void cambia(t, "due_date", format(addDays(today, 7), "yyyy-MM-dd"))}><CalendarClock className="me-2 size-4" />{tr("Posticipa +7 giorni")}</DropdownMenuItem>}
        </>}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setTaskToDelete({ id: t.id, updated_at: t.updated_at })}><Trash2 className="me-2 size-4" />{tr("Elimina")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>;
    if (inTabella) {
      // Vista compatta — riga singola
      return (
        <div key={t.id} className={cn("riga-attivita group flex min-h-11 items-center gap-3 px-3 py-1 text-sm transition-colors", isDone && "text-muted-foreground", isSelected ? "bg-primary/5" : "hover:bg-muted/40")}>
          {/* Un solo controllo a sinistra: in modalità selezione il checkbox,
              altrimenti il cerchio "completa". Mai entrambi insieme. */}
          {selectionMode && canManage ? (
            <input
              type="checkbox"
              checked={isSelected}
              disabled={blocked || mutationBusy}
              onChange={() => toggleSelect(t.id)}
              className="h-4 w-4 rounded border-muted-foreground/40 accent-primary shrink-0"
              aria-label={isSelected ? tr("Deseleziona attività") : tr("Seleziona attività")}
            />
          ) : (
            <button
              onClick={() => !isDone && !blocked && canManage && markDone(t)}
              disabled={isDone || blocked || !canManage}
              className={`shrink-0 transition-colors ${isDone ? "text-emerald-600" : canManage ? "text-muted-foreground/60 hover:text-emerald-600" : "text-muted-foreground/30"}`}
              aria-label={`${isDone ? tr("Attività completata") : blocked ? tr("Attività in attesa") : tr("Passa a {stato}", { stato: tr(nextStatus.label) })}: ${t.title}`}
              title={isDone ? tr("Completata") : blocked ? tr("In attesa dell’attività precedente") : canManage ? tr("Passa a {stato}", { stato: tr(nextStatus.label) }) : tr("Attività in sola lettura")}
            >
              {isDone ? <CheckCircle className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
            </button>
          )}
          {!columns.priority && <span role="img" aria-label={tr("Priorità")+" · "+tr(cfg.label)} title={tr(cfg.label)} className={cn("size-2 shrink-0 rounded-full",pallino)} />}
          {/* Una riga sola (24/12/2026): il titolo si taglia (intero al passaggio del mouse), il resto gli sta accanto. */}
          <div className="riga-attivita-titolo flex min-w-0 items-center gap-2">
          <button draggable={!!calendarDrag && canManage && spostabile}
            onDragStart={event => {
              if (!calendarDrag || !event.currentTarget.draggable) return;
              event.dataTransfer.setData("application/x-eic-task", "date");
              event.dataTransfer.effectAllowed = "move";
              calendarDrag.current = newDate => {
                if (newDate !== t.due_date?.slice(0, 10)) void cambia(t, "due_date", newDate);
              };
            }}
            onDragEnd={() => { if (calendarDrag) calendarDrag.current = null; }}
            ref={initial?.id === t.id ? ritornoRef : undefined} type="button" dir="auto" title={t.title} className={`min-w-0 truncate text-left leading-snug hover:text-primary ${isDone ? "line-through text-muted-foreground" : ""}`} onClick={() => openEdit(t)}>{t.title}</button>
          {/* Incarichi, messaggi, cliente collegato o area, quando ci sono. */}
          <div className="flex min-w-0 max-w-[55%] shrink-0 items-center gap-x-2 whitespace-nowrap text-xs text-muted-foreground empty:hidden">
            {incarichi}
            {indicators}
            {colonnaCommessa && t.order_id && <span className="task-under-order max-w-full truncate">{t.order?.order_code || tr("Commessa")}</span>}
            {!t.ufficio_id && t.assigned_to !== user?.id && <span className="task-under-person max-w-full truncate">{assigneeName || (t.assigned_to ? tr("Responsabile assegnato") : tr("Da assegnare"))}</span>}
            {collegata && (hrefCollegata ? (
              <Link to={hrefCollegata} onClick={e => { e.stopPropagation(); ricorda(t.id); }}
                className="max-w-full truncate font-medium text-primary hover:underline" title={collegata.testo}>
                {collegata.testo}
              </Link>
            ) : <span className="max-w-full truncate" title={collegata.testo}>{collegata.testo}</span>)}
            {t.ufficio_id && <span>{(offices.data ?? []).find(o => o.id === t.ufficio_id)?.nome ?? tr("Area")} · {t.assignee ? [t.assignee.first_name,t.assignee.last_name].filter(Boolean).join(" ") : tr("Da prendere in carico")}</span>}
            {t.ufficio_id && !solaLettura && !isDone && (!t.assigned_to || t.assigned_to === user?.id) &&
              <Button variant="outline" size="sm" className="h-7 px-2 text-xs" disabled={claimingTaskId !== null} onClick={() => void claimAreaTask(t.id, !!t.assigned_to)}>{t.assigned_to ? tr("Rilascia all’area") : tr("Me ne occupo io")}</Button>}
          </div>
          </div>
          {colonnaCommessa&&<span style={{width:columns.width}} className="task-col-order shrink-0 truncate text-xs text-muted-foreground" title={t.order?.order_code}>{t.order?.order_code || (t.order_id ? tr("Commessa") : "—")}</span>}
          {colonnaPersona && <span className="task-col-person w-24 shrink-0 truncate text-xs" title={assigneeName ?? undefined}>{assigneeName || (t.assigned_to === user?.id ? tr("Io") : t.assigned_to ? "—" : tr("Da assegnare"))}</span>}
          {columns.status&&<span className="task-col-status flex w-24 shrink-0"><CellaStato task={t} statuses={taskStatuses} attivo={canManage && !blocked} cambia={cambiaRiga} /></span>}
          {columns.priority&&<span className="task-col-priority flex w-20 shrink-0"><CellaPriorita task={t} attivo={canManage && !blocked} cambia={cambiaRiga} /></span>}
          <span className="flex w-28 shrink-0"><CellaScadenza task={t} statuses={taskStatuses} attivo={canManage && spostabile} cambia={cambiaRiga} inRiga /></span>
          <div className="flex w-7 shrink-0 justify-end">{azioni}</div>
        </div>
      );
    }

    // Telefono e vista a schede: titolo e una riga sola sotto. Stato e priorità si scrivono solo quando non sono quelli normali.
    const oggi = !!t.due_date && isToday(parseISO(t.due_date.slice(0, 10)));
    const rigaInfo = <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
      <span role="img" aria-label={tr("Priorità") + " · " + tr(cfg.label)} className={cn("size-2 shrink-0 rounded-full", pallino)} />
      {(t.priority === "urgente" || t.priority === "alta") && <span className="shrink-0">{tr(cfg.label)}</span>}
      {t.due_date && <span className={cn("shrink-0 tabular-nums", scaduta ? "font-medium text-destructive" : oggi && !isDone && "font-medium text-amber-700 dark:text-amber-400")}>
        {oggi ? tr("Oggi") : dataBreve(t.due_date)}
        {delay && <><span aria-hidden> −{lateDays} {tr("gg")}</span><span className="sr-only"> {delay}</span></>}
      </span>}
      {definition.stage !== "todo" && !isDone && <span className={cn("shrink-0 rounded border px-1", stCfg.className)}>{tr(stCfg.label)}</span>}
      {incarichi}
      {t.order?.order_code && groupBy !== "order" && !t.title.includes(t.order.order_code) && (!platform && canViewOrders && t.order_id
        ? <Link to={`/azienda/ordini/${t.order_id}`} onClick={() => ricorda(t.id)} className="relative z-10 -my-1.5 !min-h-0 min-w-0 truncate py-1.5">{t.order.order_code}</Link>
        : <span className="min-w-0 truncate">{t.order.order_code}</span>)}
      {collegata && (hrefCollegata
        ? <Link to={hrefCollegata} onClick={() => ricorda(t.id)} className="relative z-10 -my-1.5 !min-h-0 min-w-0 truncate py-1.5 text-foreground/70">{collegata.testo}</Link>
        : <span className="min-w-0 truncate text-foreground/70">{collegata.testo}</span>)}
      {t.ufficio_id
        ? <span className="min-w-0 truncate">{(offices.data ?? []).find(o => o.id === t.ufficio_id)?.nome ?? tr("Area")} · {t.assignee ? [t.assignee.first_name, t.assignee.last_name].filter(Boolean).join(" ") : tr("Da prendere in carico")}</span>
        : assigneeName ? <span className="min-w-0 truncate">{assigneeName}</span>
          : !t.assigned_to && <span className="min-w-0 truncate">{tr("Da assegnare")}</span>}
    </div>;

    // Vista normale — card
    return (
      <div key={t.id} className={`group flex transition-all ${isMobile ? "relative items-center gap-2 py-1.5 pl-3 pr-1" : "items-start gap-2.5 rounded-lg border bg-card px-3 py-2 hover:border-primary/30"} ${isDone ? "opacity-50" : ""} ${isSelected ? isMobile ? "bg-primary/5" : "ring-2 ring-primary/40 bg-primary/5" : ""}`}>
        {/* Un solo controllo a sinistra: checkbox in modalità selezione,
            altrimenti il cerchio "completa" (gesto to-do naturale). Niente più
            cerchio + quadrato impilati. */}
        <div className={isMobile ? "relative z-10 shrink-0" : "mt-0.5 shrink-0"}>
          {selectionMode && canManage ? (
            <input
              type="checkbox"
              checked={isSelected}
              disabled={blocked || mutationBusy}
              onChange={() => toggleSelect(t.id)}
              className="h-[18px] w-[18px] rounded border-muted-foreground/40 accent-primary"
              aria-label={isSelected ? tr("Deseleziona attività") : tr("Seleziona attività")}
            />
          ) : (
            <button
              onClick={() => !isDone && !blocked && canManage && markDone(t)}
              disabled={isDone || blocked || !canManage}
              className={`inline-flex size-11 -m-3 items-center justify-center transition-colors ${isDone ? "text-emerald-600" : canManage ? "text-muted-foreground/60 hover:text-emerald-600" : "text-muted-foreground/30"}`}
              aria-label={`${isDone ? tr("Attività completata") : blocked ? tr("Attività in attesa") : tr("Passa a {stato}", { stato: tr(nextStatus.label) })}: ${t.title}`}
              title={isDone ? tr("Completata") : blocked ? tr("In attesa dell’attività precedente") : canManage ? tr("Passa a {stato}", { stato: tr(nextStatus.label) }) : tr("Attività in sola lettura")}
            >
              {isDone ? <CheckCircle className="h-5 w-5" /> : <Circle className="h-5 w-5" />}
            </button>
          )}
        </div>

        {/* Content — titolo leggibile su TUTTA la larghezza (fino a 2 righe) +
            una sola riga meta. La priorità è un pallino colorato: non ruba
            spazio al titolo e alleggerisce il testo. */}
        <div className="flex-1 min-w-0">
          <button ref={initial?.id === t.id ? ritornoRef : undefined} type="button" dir="auto" onClick={() => openEdit(t)} className={`w-full text-left font-medium text-[13px] leading-snug line-clamp-2 ${isMobile ? "!min-h-0 after:absolute after:inset-0" : ""} ${isDone ? "line-through text-muted-foreground" : ""}`}>{t.title}</button>
          {rigaInfo}
          {t.ufficio_id && !solaLettura && !isDone && (!t.assigned_to || t.assigned_to === user?.id) &&
            <Button variant="outline" size="sm" className="relative z-10 mt-1 h-8 px-2 text-xs" disabled={claimingTaskId !== null} onClick={() => void claimAreaTask(t.id, !!t.assigned_to)}>{t.assigned_to ? tr("Rilascia all’area") : tr("Me ne occupo io")}</Button>}
        </div>
        {indicators}

        {azioni}
      </div>
    );
  };

  const table = compact && !isMobile;
  const righe = table ? "divide-y" : isMobile ? "divide-y overflow-hidden rounded-lg border bg-card" : "space-y-2";
  // Clic: crescente, poi al contrario, poi si torna a «Ritardo e priorità».
  const ordinaPer = (colonna: string) => setOrdering(ordering === colonna ? "-" + colonna : ordering === "-" + colonna ? "priority" : colonna);
  const testa = (colonna: string, label: string) => {
    const attiva = ordering === colonna || ordering === "-" + colonna;
    const Freccia = ordering.startsWith("-") ? ArrowDown : ArrowUp;
    return <button type="button" aria-pressed={attiva} title={tr("Ordina per") + " · " + tr(label)} onClick={() => ordinaPer(colonna)}
      className={cn("inline-flex max-w-full items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", attiva && "font-semibold text-foreground")}>
      <span className="truncate">{tr(label)}</span>{attiva && <Freccia aria-hidden className="size-3 shrink-0" />}</button>;
  };
  const tableHead = <div role="group" aria-label={tr("Ordina per")} className="riga-attivita testata-righe sticky top-0 z-10 flex min-h-9 items-center gap-3 border-b bg-muted px-3 text-xs font-medium text-muted-foreground">
    <span aria-hidden className="w-4 shrink-0" />
    <span className="riga-attivita-titolo flex min-w-0">{testa("title", "Attività")}</span>
    {colonnaCommessa && <span style={{width:columns.width}} className="task-col-order shrink-0">{testa("order", "Commessa")}</span>}
    {colonnaPersona && <span aria-hidden className="task-col-person w-24 shrink-0">{tr("Responsabile")}</span>}
    {columns.status && <span className="task-col-status w-24 shrink-0">{testa("status", "Stato")}</span>}
    {columns.priority && <span aria-hidden className="task-col-priority w-20 shrink-0"><span>{tr("Priorità")}</span></span>}
    <span className="w-28 shrink-0">{testa("due", "Scadenza")}</span>
    <span aria-hidden className="w-7 shrink-0" />
  </div>;

  // Render grouped section
  const renderGroup = ({ nome, totale, righe: rows }: GruppoInPagina<DashboardTask>) => {
    const conta = <span className="text-xs font-normal tabular-nums text-muted-foreground">{totale}</span>;
    if (perScadenza) return <section key={nome} className={table ? undefined : isMobile ? "space-y-1" : "space-y-2"} aria-label={tr(nome)}>
      <h3 className={cn("flex items-center gap-2 text-xs font-semibold", table ? "border-b bg-muted/30 px-3 py-1.5" : "text-muted-foreground", nome === "Scadute" && "text-destructive")}>{tr(nome)}{conta}</h3>
      <div className={righe}>{rows.map(renderTask)}</div>
    </section>;
    const isCollapsed = collapsedGroups.has(nome);
    return (
      <div key={nome} className={table ? undefined : "space-y-1.5"}>
        <button aria-expanded={!isCollapsed} onClick={() => toggleGroup(nome)} className={cn("flex w-full items-center gap-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", table ? "min-h-9 bg-muted/30 px-3 hover:bg-muted/60" : "rounded py-1 hover:bg-muted/30")}>
          <ChevronRight className={cn("size-3.5 text-muted-foreground transition-transform", !isCollapsed && "rotate-90")} />
          <span className="truncate text-xs font-semibold">{tr(nome)}</span>{conta}
        </button>
        {!isCollapsed && <div className={righe}>{rows.map(renderTask)}</div>}
      </div>
    );
  };

  const vuoto = cn("px-4 py-10 text-center", !table && "rounded-lg border border-dashed bg-muted/20");
  const comandi = window.location.pathname.includes("/attivita");
  const aggiuntaRapida = <div className={cn("flex flex-wrap items-center gap-x-3 px-3 focus-within:bg-primary/5", isMobile ? "min-h-11" : "min-h-10")}>
    <Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
    <input ref={quickAddRef} aria-label={tr("Titolo della nuova attività rapida")} placeholder={solaLettura ? tr("Sei in sola lettura") : tr("Aggiungi attività…")} value={quickAddTitle}
      disabled={solaLettura || mutationBusy}
      onBlur={() => { if (isMobile && !quickAddTitle.trim()) setAggiuntaAperta(false); }}
      onChange={e => setQuickAddTitle(e.target.value)}
      onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !createTask.isPending) handleQuickAdd(); if (e.key === "Escape") { setQuickAddTitle(""); quickAddRef.current?.blur(); } }}
      className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
    {/* Quello che si è capito dal testo («domani», «urgente»), prima di salvare. */}
    {quickAddTitle.trim() && <p role="status" className="max-w-full truncate text-xs text-muted-foreground max-sm:order-last max-sm:basis-full max-sm:pb-2 sm:max-w-[45%]">
      {tr("Assegnata a me")} · {selectedOffice?.nome ?? tr("Senza area")} · {quickDate ? format(parseISO(quickDate), "d MMM", { locale: dateFnsCampo() }) : tr("Senza data")} · {tr(PRIORITY_CONFIG[intent.priority].label)}
      {intent.parsed && <button type="button" className="ms-2 text-primary underline" onClick={()=>setLiteral(true)}>{tr("Annulla")}</button>}
    </p>}
    <div className={cn("flex shrink-0 items-center gap-1", !quickAddTitle && "invisible")}>
      <button type="button" aria-label={tr("Cancella il titolo della nuova attività")} onClick={() => setQuickAddTitle("")} className="tap-compact grid size-7 place-items-center rounded text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
      <Button type="button" variant="outline" size="sm" className="h-7 px-2.5 text-xs" aria-label={tr("Aggiungi attività rapida")} onClick={handleQuickAdd} disabled={solaLettura || !quickAddTitle.trim() || mutationBusy} title={creaTitle}>
        {createTask.isPending ? <Loader2 className="size-3.5 animate-spin" /> : tr("Aggiungi")}
      </Button>
    </div>
  </div>;

  // Helper: get assignee name
  const getAssigneeName = (t: any) => {
    if (!seesTeamTasks || t.assigned_to === user?.id) return null;
    const a = t.assignee as any;
    return a ? `${a.first_name || ""} ${a.last_name || ""}`.trim() : null;
  };

  return (
    <>
      {(vista === "progetti" || vista === "pipeline" || ((vista==="squadra"||vista==="gantt") && seesTeamTasks)) && companyId && user ? <Suspense fallback={<TabFallback/>}>
        <VisteLavoro search={searchQuery} setSearch={setSearchQuery} suspendedScope={priorityFilter !== "all" || areaView !== "all" || filter !== "tutte" || !!calendarDate} key={companyId+user.id} mode={vista} companyId={companyId} userId={user.id}
          admin={isAdmin} team={teamScope && seesTeamTasks && !loadingAccess} readOnly={solaLettura} busy={mutationBusy} canOpenOffice={!platform && (isAdmin || canViewOrders)} canLink={canLinkOrder && canViewOrders}
          cambia={(row,field,value)=>void cambia(row,field,value)}
          sposta={isAdmin&&canLinkOrder&&!solaLettura&&!mutationBusy?(row,order)=>{openEdit(row);setFormOrder(order);setInternal("");setFormCategory("ordini")}:undefined}
          substitute={isAdmin&&!solaLettura&&!mutationBusy?(row,owner)=>{openEdit(row);setFormAssignedTo(owner)}:undefined}
          open={(row,messaggi)=>{openEdit(row);if(messaggi)setCollaboration(true)}} create={(id,who,title,date,notes,stato)=>{openCreate(date);if(stato)setFormStatus(stato);if(title)setFormTitle(title);if(notes)setFormNotes(notes);if(isAdmin&&who)setFormAssignedTo(who);if(id.startsWith("internal:"))setInternal(id.slice(9));else if(id){setFormOrder(id);setFormCategory("ordini");}}}/>
      </Suspense> : <Card data-testid="dashboard-task-manager" role="region" aria-label={tr("Gestione delle attività")}>
        <CardHeader className="gap-2.5 space-y-0 p-3 sm:p-4 sm:pb-3">
          {/* Il nome della pagina è già sulla linguetta qui sopra. */}
          <h2 className="sr-only">{tr("Le mie attività")}</h2>
          {/* Una riga sola: cerca, filtra, crea. Sul telefono i filtri stanno nel pannello «Filtri». */}
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1 sm:max-w-md">
              <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                aria-label={tr("Cerca attività")} placeholder={tr("Cerca attività...")}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className={cn("h-9 text-ellipsis ps-8 sm:h-8 md:text-xs", !comandi ? "pe-9" : searchQuery ? "pe-9 sm:pe-[4.75rem]" : "pe-9 sm:pe-12")}
              />
              <div className="absolute inset-y-0 end-1 flex items-center gap-0.5">
                {searchQuery && <button type="button" onClick={() => setSearchQuery("")} className="tap-compact grid size-7 place-items-center rounded text-muted-foreground hover:text-foreground" aria-label={tr("Pulisci ricerca")}><X className="size-3.5" /></button>}
                {comandi && <TaskCommands soloTasti className="min-h-6 rounded border-0 bg-muted px-1.5 text-[11px] text-muted-foreground max-sm:hidden" rows={allTasks} open={openEdit}
                  describe={r=>[getAssigneeName(r),r.order?.order_code].filter(Boolean).join(" · ")}
                  create={solaLettura||mutationBusy?undefined:text=>{const parsed=quickIntent(text,format(today,"yyyy-MM-dd"));openCreate(parsed.due||undefined);setFormTitle(parsed.title);setFormPriority(parsed.priority)}}/>}
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2 max-sm:hidden">
              <select aria-label={tr("Filtro priorità")} value={priorityFilter}
                onChange={e => setPriorityFilter(e.target.value)}
                className={cn(tendina, "h-8 min-w-0 rounded-md border bg-background px-2 text-xs", priorityFilter !== "all" && filtroScelto)}>
                <option value="all">{tr("Priorità")} · {tr("Tutte")}</option>
                {PRIORITA.map(key => <option key={key} value={key}>{tr(PRIORITY_CONFIG[key].label)}</option>)}
              </select>
              <Select value={areaView} onValueChange={setAreaView}>
                <SelectTrigger aria-label={tr("Ambito attività")} className={cn("h-8 w-auto min-w-0 max-w-[140px] gap-1 text-xs min-[1400px]:max-w-[170px] [&>span]:truncate", areaView !== "all" && filtroScelto)}><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">{tr("Mie e delle mie aree")}</SelectItem><SelectItem value="direct">{tr("Assegnate a me")}</SelectItem><SelectItem value="personal">{tr("Senza area")}</SelectItem>
                  {(offices.data ?? []).filter(o => o.membri.includes(user?.id ?? "")).map(o => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
                </SelectContent>
              </Select>
              {/* Ordine, gruppi, colonne e selezione multipla si usano di rado: stanno in un menu.
                  Il pallino dice che l'elenco non è quello di base. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="relative h-8 w-8 shrink-0 p-0" aria-label={tr("Opzioni della lista")} title={tr("Opzioni della lista")}>
                    <MoreHorizontal className="h-4 w-4" />
                    {(groupBy !== "none" || ordering !== "priority" || !compact) && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  <DropdownMenuItem onClick={() => setSelectionMode(v => { if (v) setSelectedIds(new Set()); return !v; })}>
                    <ListChecks className="me-2 size-4" />{selectionMode ? tr("Esci dalla selezione") : tr("Seleziona più attività")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {/* Ogni voce dice già la scelta corrente: si apre solo per cambiarla. */}
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="gap-2"><ArrowUpDown className="size-4 shrink-0" /><span className="flex-1 whitespace-nowrap">{tr("Ordina per")}</span>
                      <span className="max-w-28 truncate text-xs text-muted-foreground">{tr(ORDINI.find(([v]) => v === ordering.replace(/^-/, ""))?.[1] ?? "")}</span></DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <DropdownMenuRadioGroup value={ordering.replace(/^-/, "")} onValueChange={setOrdering}>
                        {ORDINI.map(([value, label]) => <DropdownMenuRadioItem key={value} value={value}>{tr(label)}</DropdownMenuRadioItem>)}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="gap-2"><Layers className="size-4 shrink-0" /><span className="flex-1 whitespace-nowrap">{tr("Raggruppa per")}</span>
                      {groupBy !== "none" && <span className="max-w-28 truncate text-xs text-muted-foreground">{tr(GROUP_OPTIONS.find(g => g.value === groupBy)?.label ?? "")}</span>}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      <DropdownMenuRadioGroup value={groupBy} onValueChange={v => { setGroupBy(v as GroupBy); setCollapsedGroups(new Set()); }}>
                        {GROUP_OPTIONS.map(g => <DropdownMenuRadioItem key={g.value} value={g.value}>{g.value === "none" ? tr("Nessun gruppo") : tr(g.label)}</DropdownMenuRadioItem>)}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  {compact && <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="gap-2"><Columns3 className="size-4 shrink-0" /><span className="flex-1">{tr("Colonne")}</span></DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-52">
                    {([["order","Commessa"],["status","Stato"],["priority","Priorità"],["activity","Collaborazione"]] as const).map(([field,label])=><DropdownMenuCheckboxItem key={field} checked={columns[field]} onSelect={e=>e.preventDefault()} onCheckedChange={v=>saveColumns({...columns,[field]:v===true})}>{tr(label==="Collaborazione"?"Collaborazione ·":label).replace(/ ·$/, "")}</DropdownMenuCheckboxItem>)}
                    {columns.order&&<label className="block p-2 text-xs">{tr("Larghezza commessa")}<input type="range" className="w-full accent-primary" min={90} max={250} step={10} value={columns.width} onChange={e=>saveColumns({...columns,width:Number(e.target.value)})}/></label>}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>}
                  <DropdownMenuSeparator />
                  <DropdownMenuCheckboxItem checked={compact} onCheckedChange={v => setCompact(v === true)}>{tr("Vista compatta")}</DropdownMenuCheckboxItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => setFiltriAperti(true)} className="relative size-9 shrink-0 p-0 sm:hidden" aria-label={tr("Filtri attività")}>
              <SlidersHorizontal className="size-4" />
              {(groupBy !== "none" || areaView !== "all" || priorityFilter !== "all" || ordering !== "priority") && <span className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-primary" aria-hidden />}
            </Button>
            <div className="ms-auto flex shrink-0 items-center gap-1.5">
              <Button type="button" variant="outline" size="sm" className="size-8 p-0 text-primary max-sm:hidden" title={tr("Chiedi a Silvio come prioritizzare")} aria-label={tr("Chiedi a Silvio come prioritizzare")}
                onClick={() => {
                  const active = filteredTasks.filter(row => !isTaskDoneStatus(row.status, taskStatuses));
                  const urgent = active.filter(row => row.priority === "urgente").length;
                  const overdue = active.filter(row => row.due_date && row.due_date.slice(0,10) < format(today,"yyyy-MM-dd")).length;
                  const undated = active.filter(row => !row.due_date).length;
                  const draft = `Nella selezione ho ${active.length} attività aperte, di cui ${overdue} scadute, ${urgent} urgenti e ${undated} senza data. Le categorie possono sovrapporsi. Proponi tre passi per organizzare oggi, evidenzia cosa verificare prima di delegare e quali scadenze rivedere. Solo suggerimenti, senza eseguire azioni.`;
                  window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft } }));
                }}>
                <Sparkles className="size-4" />
              </Button>
              {/* Computer: «Nuova» apre la scheda completa. Telefono: apre la riga di aggiunta
                  veloce (titolo e invio). Silvio ha già il bottone centrale in basso. */}
              <Button size="sm" className={cn(BOTTONE_NUOVO, "hidden sm:inline-flex")} disabled={solaLettura || mutationBusy} title={creaTitle} onClick={() => openCreate(calendarDate || undefined)}>
                <Plus className="h-3.5 w-3.5" />{tr("Nuova")}
              </Button>
              <Button size="sm" className={cn(BOTTONE_NUOVO, "h-9 sm:hidden")} disabled={solaLettura} title={creaTitle} onClick={apriAggiunta}>
                <Plus className="h-4 w-4" />{tr("Nuova")}
              </Button>
            </div>
          </div>

          {/* «Quando». Da tablet le pillole vanno a capo: col mouse di lato non si scorre. */}
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide sm:flex-wrap sm:gap-1 sm:overflow-visible">
            {([
              { key: "tutte", label: "Aperte", count: stats.total },
              { key: "oggi", label: "Oggi", count: stats.today },
              { key: "scadute", label: "Scadute", count: stats.overdue },
              { key: "revisione", label: "In revisione", count: filterDashboardTasks(priorityTasks,"revisione",today,"",null,taskStatuses).length },
              { key: "attesa", label: "In attesa", count: priorityTasks.filter(t => isTaskBlockedStatus(t.status,taskStatuses)).length },
              { key: "settimana", label: "7 giorni", count: stats.week },
              { key: "senza-data", label: "Senza data", count: stats.undated },
              { key: "completate", label: "Completate", count: stats.completed },
            ] as const).map(f => {
              const attivo = !calendarDate && filter === f.key;
              return <button type="button" key={f.key} aria-pressed={attivo} onClick={() => { onCalendarDateClear?.(); setFilter(f.key); setSelectedIds(new Set()); }}
                className={cn("tap-compact inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition-colors sm:px-2.5 md:h-7",
                  attivo ? filtroScelto : "border-transparent bg-muted/60 text-muted-foreground hover:bg-muted")}>
                {tr(f.label)}
                {/* Da tablet il totale è già sulla linguetta «Agenda personale». */}
                {f.count > 0 && <span className={cn("tabular-nums opacity-80", f.key === "tutte" && "sm:hidden")}>{f.count}</span>}
              </button>;
            })}
          </div>

          {(searchQuery.trim() || priorityFilter !== "all" || areaView !== "all" || calendarDate) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              {calendarDate && (
                <button type="button" onClick={() => onCalendarDateClear?.()} title={tr("Rimuovi filtro data")}
                  className={cn("tap-compact inline-flex h-7 items-center gap-1 rounded-full border px-2.5 font-medium", filtroScelto)}>
                  <CalendarDays className="size-3" />
                  {dataBreve(calendarDate)}
                  <X className="size-3 opacity-60" />
                </button>
              )}
              <span role="status" className="tabular-nums text-muted-foreground">{tr(filteredTasks.length === 1 ? "{n} risultato su {totale}" : "{n} risultati su {totale}", {n:filteredTasks.length, totale:filterTotal})}</span>
              <button type="button" className="min-h-7 font-medium text-primary hover:underline" onClick={resetList}>{tr("Azzera filtri")}</button>
            </div>
          )}
        </CardHeader>

        <CardContent className="p-3 pt-0 sm:p-4 sm:pt-0">
          {/* Sul telefono la scelta «di chi» sta nel pannello «Opzioni»: qui era una riga intera
              in più tra la ricerca e l'elenco. */}
          {/* Bulk action bar — visibile in modalità selezione o quando c'è già
              una selezione; su mobile wrap, su desktop 1 riga */}
          {(hasSelection || selectionMode) && (
            <div className="flex flex-wrap items-center gap-2 mb-3 p-2 rounded-lg bg-primary/5 border border-primary/20">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <input type="checkbox" checked={allSelected} disabled={mutationBusy || !selectable.length} onChange={selectAll} className="h-4 w-4 accent-primary shrink-0" aria-label={tr("Seleziona le attività gestibili di questa pagina")} />
                <span className="text-xs font-medium truncate">
                  {selectedIds.size > 0
                    ? tr(selectedIds.size === 1 ? "{n} selezionata" : "{n} selezionate", { n: selectedIds.size })
                    : tr("Tocca le attività da selezionare")}
                </span>
                <button onClick={() => { setSelectedIds(new Set()); setSelectionMode(false); }} className="p-1 text-muted-foreground hover:text-foreground ml-auto sm:hidden" aria-label={tr("Chiudi selezione")}><X className="h-4 w-4" /></button>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap w-full sm:w-auto">
                <Button size="sm" variant="outline" disabled={!sceltaAttiva} className="h-8 text-xs gap-1 flex-1 sm:flex-none" onClick={() => void cambiaSelezione("status", statoFatto)}>
                  <CheckCircle className="h-3.5 w-3.5" />{tr("Fatte")}
                </Button>
                <CampoMultiplo field="status" quante={selectedIds.size} opzioni={opzioniStato(taskStatuses, tr)} attivo={sceltaAttiva} salva={value => void cambiaSelezione("status", value)} />
                <CampoMultiplo field="due_date" quante={selectedIds.size} attivo={sceltaAttiva && dateScelte} salva={value => void cambiaSelezione("due_date", value)}
                  hint={sceltaAttiva && !dateScelte ? tr("La scadenza di un’attività d’area la cambia chi l’ha creata.") : undefined} />
                <CampoMultiplo field="priority" quante={selectedIds.size} opzioni={opzioniPriorita(tr)} attivo={sceltaAttiva} salva={value => void cambiaSelezione("priority", value)} />
                <Button size="sm" variant="outline" disabled={!sceltaAttiva} className="h-8 text-xs gap-1 flex-1 sm:flex-none text-destructive hover:text-destructive" onClick={() => setBulkConfirmOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5" />{tr("Elimina")}
                </Button>
                <button onClick={() => { setSelectedIds(new Set()); setSelectionMode(false); }} className="hidden sm:inline-flex p-1 text-muted-foreground hover:text-foreground ml-1" aria-label={tr("Chiudi selezione")}><X className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          )}

          {isError ? (
            <ErroreElenco riprova={() => { void refetch(); }} />
          ) : isLoading ? (
            <ElencoInArrivo />
          ) : (
            <div className="space-y-4">
              {/* Aggiunta veloce: in tabella è la prima riga; sul telefono compare con «Nuova». */}
              {!table && (!isMobile || aggiuntaAperta || quickAddTitle) && <div className="rounded-lg border">{aggiuntaRapida}</div>}
              {/* Solo la tabella scorre da sé, sotto la sua testata; da telefono scorre la pagina. */}
              <div ref={elencoRef} className={table ? "task-rows max-h-[max(560px,calc(100dvh-15rem))] overflow-y-auto rounded-xl border bg-card" : "scroll-mt-20 space-y-4"} aria-label={tr("Elenco attività")}>
              {table && visibleTasks.length > 0 && tableHead}
              {table && !solaLettura && <div className={visibleTasks.length > 0 ? "border-b" : undefined}>{aggiuntaRapida}</div>}
              {gruppi ? (
                <div className={table ? "divide-y" : groupBy === "none" ? "space-y-4" : "space-y-3"}>{gruppi.map(renderGroup)}</div>
              ) : filteredTasks.length === 0 ? (
                <div className={vuoto}>
                  <p className="text-sm text-muted-foreground">
                    {(() => {
                      // Messaggio contestuale: dice ESATTAMENTE quale combinazione
                      // di filtri è vuota (es. "Nessuna attività scaduta di Mario
                      // Bianchi"), invece del generico "per questo filtro".
                      // Frasi intere, una per combinazione: si traducono senza incollare pezzi.
                      if (filter === "attesa" || filter === "revisione") return tr("Nessuna attività con questi filtri");
                      if (searchQuery) {
                        const q = searchQuery;
                        return filter === "scadute" ? tr("Nessuna attività scaduta assegnata a te per «{q}»", { q })
                          : filter === "oggi" ? tr("Nessuna attività per oggi assegnata a te per «{q}»", { q })
                            : filter === "settimana" ? tr("Nessuna attività questa settimana assegnata a te per «{q}»", { q })
                              : filter === "completate" ? tr("Nessuna attività completata assegnata a te per «{q}»", { q })
                                : tr("Nessuna attività assegnata a te per «{q}»", { q });
                      }
                      return filter === "scadute" ? tr("Nessuna attività scaduta assegnata a te")
                        : filter === "oggi" ? tr("Nessuna attività per oggi assegnata a te")
                          : filter === "settimana" ? tr("Nessuna attività questa settimana assegnata a te")
                            : filter === "completate" ? tr("Nessuna attività completata assegnata a te")
                              : tr("Nessuna attività assegnata a te");
                    })()}
                  </p>
                  {(filter !== "tutte" || !!searchQuery) && (
                    <button
                      type="button"
                      onClick={resetList}
                      className="mt-2 text-xs font-semibold text-primary hover:underline"
                    >
                      {tr("Mostra tutte le mie attività")}
                    </button>
                  )}
                </div>
              ) : (
                <div className={righe}>{visibleTasks.map(renderTask)}</div>
              )}
              </div>
              {pageCount > 1 && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><p role="status" className="text-xs text-muted-foreground">{collapsedGroups.size && groupBy !== "none" ? tr("Pagina {n} di {totale}", { n: currentPage, totale: pageCount }) : tr("{da}–{a} di {totale} attività", { da: (currentPage - 1) * 20 + 1, a: Math.min(currentPage * 20, filteredTasks.length), totale: filteredTasks.length })}</p><div className="flex gap-1"><Button variant="outline" size="sm" className="h-8 text-xs" disabled={currentPage === 1} onClick={() => cambiaPagina(currentPage - 1)}>{tr("Precedenti")}</Button><Button variant="outline" size="sm" className="h-8 text-xs" disabled={currentPage === pageCount} onClick={() => cambiaPagina(currentPage + 1)}>{tr("Successive")}</Button></div></div>}
            </div>
          )}
        </CardContent>
      </Card>}

      {dialog}

      {/* ── Conferma eliminazione singola ── */}
      <AlertDialog open={!!taskToDelete} onOpenChange={(o) => !o && setTaskToDelete(null)}>
        <AlertDialogContent {...dopoElimina}>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare questa attività?")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("L'azione è irreversibile.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (taskToDelete) pendingDelete(taskToDelete.id,()=>deleteTask.mutate(taskToDelete));
                setTaskToDelete(null);
              }}
            >
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Conferma eliminazione multipla ── */}
      <AlertDialog open={bulkConfirmOpen} onOpenChange={setBulkConfirmOpen}>
        <AlertDialogContent {...dopoEliminaTutte}>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare {n} attività?", { n: selectedIds.size })}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Stai per eliminare {n} attività. L'azione è irreversibile.", { n: selectedIds.size })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ConfermaQuantita stato={confermaBulk} cosa="attività" />
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={!confermaBulk.valida}
              onClick={(e) => {
                if (!confermaBulk.valida) { e.preventDefault(); return; }
                bulkDelete.mutate([...selectedIds]);
                setBulkConfirmOpen(false);
              }}
            >
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Le opzioni cambiano il raggruppamento, mai la visibilità personale. */}
      <Sheet open={filtriAperti} onOpenChange={setFiltriAperti}>
        <SheetContent {...dopoFiltri} side="bottom" className="rounded-t-2xl max-sm:rounded-none px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[80dvh] max-sm:max-h-none overflow-y-auto">
          <SheetHeader className="text-left">
            <SheetTitle>{tr("Filtri")}</SheetTitle>
            <SheetDescription>{tr("Quali attività vedere e come raggrupparle.")}</SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-5">
            <GruppoScelte titolo={tr("Quali")} valore={areaView} scegli={setAreaView} scelte={[
              { value: "all", label: tr("Mie e delle mie aree") }, { value: "direct", label: tr("Assegnate a me") }, { value: "personal", label: tr("Senza area") },
              ...(offices.data ?? []).filter(o => o.membri.includes(user?.id ?? "")).map(o => ({ value: o.id, label: o.nome })),
            ]} />
            <GruppoScelte titolo={tr("Priorità")} valore={priorityFilter} scegli={setPriorityFilter}
              scelte={[{ value: "all", label: tr("Tutte") }, ...PRIORITA.map(key => ({ value: key, label: tr(PRIORITY_CONFIG[key].label) }))]} />
            <GruppoScelte titolo={tr("Ordina per")} valore={ordering.replace(/^-/, "")} scegli={setOrdering} scelte={ORDINI.map(([value, label]) => ({ value, label: tr(label) }))} />
            <GruppoScelte titolo={tr("Raggruppa per")} valore={groupBy} scegli={v => { setGroupBy(v as GroupBy); setCollapsedGroups(new Set()); }}
              scelte={GROUP_OPTIONS.map(g => ({ value: g.value, label: tr(g.value === "none" ? "Nessun gruppo" : g.label) }))} />
            <Button className="w-full h-11" onClick={() => setFiltriAperti(false)}>{tr("Fatto")}</Button>
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Tab content — Attività (Dashboard Widget)
// ─────────────────────────────────────────────────────────────────────────────
const VISTE_PROGETTI = ["progetti", "pipeline", "gantt"];
export function TabAttivita({ openTeam, teamContent }: {
  openTeam?: () => void;
  teamContent?: React.ReactNode;
} = {}) {
  const { initial } = useRitornoElenco();
  const [focusRequest, setFocusRequest] = useState(0);
  const { user, effectiveCompany } = useAuth();
  const tr = useT();
  const [addTaskDate, setAddTaskDate] = useState<AddTaskRequest | null>(null);
  const [calendarDate, setCalendarDate] = useState<string | null>(initial?.calendarDate ?? null);
  const [taskFilter, setTaskFilter] = useViewPreference<TaskFilter>("agenda.filter", "tutte", ["tutte","oggi","scadute","settimana","senza-data","completate","attesa","revisione"], initial?.filter);
  const [openTaskRequest, setOpenTaskRequest] = useState<{ id: string; requestId: number } | null>(null);
  const [paramsVista, cambiaVista] = useSearchParams();
  const viste = [
    ["agenda","Agenda personale",CalendarDays],
    ["progetti","Progetti",FolderKanban],
    ["team","Attività del team",Users],
    ["pipeline","Bacheca",Columns3],
  ] as const;
  const teamActive = !!openTeam && !!teamContent;
  const calendarDrag = useRef<((date: string) => void) | null>(null);
  const teamProjects = teamActive && !paramsVista.has("attivita") && VISTE_PROGETTI.includes(paramsVista.get("vista") ?? "");
  // Nei progetti la vista dice come guardarli, «Di chi» quali: le mie o quelle di tutto il team.
  const diTutti = teamProjects && paramsVista.get("di") !== "me";
  const apriProgetti = (mode: string, tutti: boolean) => {
    const next = new URLSearchParams(paramsVista);
    if (tutti !== diTutti) next.delete("progetto");
    // Il cronoprogramma sta nello spazio del team anche quando mostra solo le mie.
    if (tutti || mode === "gantt") next.set("tab", "regia"); else next.delete("tab");
    if (mode === "gantt" && !tutti) next.set("di", "me"); else next.delete("di");
    next.set("vista", mode);
    cambiaVista(next);
  };
  // Larghezza e apertura del calendario restano a ogni persona, azienda per azienda; 0 vuol dire chiuso.
  const [calendarWidth, setCalendarWidth] = useViewPreference<number>("agenda.width", 34, n => n === 0 || (n >= 30 && n <= 48));
  const [lastWidth, setLastWidth] = useViewPreference<number>("agenda.lastWidth", 34, n => n >= 30 && n <= 48);
  // Dove il calendario sta sopra l'elenco (telefono e tablet) nasce chiuso: prima le attività.
  const [mobileAgenda, setMobileAgenda] = useViewPreference<boolean>("agenda.mobile", false);
  const [approvareAperto, setApprovareAperto] = useState(false);
  const requestSequence = useRef(0);
  const taskQuery = useDashboardTasks();
  const observedStatuses = useMemo(() => [...new Set((taskQuery.data ?? []).map(t => t.status))], [taskQuery.data]);
  const { statuses } = useTaskStatuses(effectiveCompany?.id, observedStatuses);
  const agendaTasks = dashboardTasksForAssignee(taskQuery.data ?? [], "me", user?.id);
  const vista = teamActive ? "team" : viste.find(([key]) => key !== "team" && key === paramsVista.get("vista"))?.[0] ?? "agenda";
  const preparaVista = useCallback((key: string) => {
    if (key === "progetti" || key === "pipeline") void caricaViste().catch((): void => {});
  }, []);
  useEffect(() => { preparaVista(vista); }, [vista, preparaVista]);

  // Striscia «focus del giorno»: colpo d'occhio su cosa fare, con le attività
  // dell'utente. Toccare un numero porta all'elenco giusto.
  const focus = dashboardTaskStats(agendaTasks, new Date(), statuses);
  const vaiAlleAttivita = () => document.getElementById("le-mie-attivita")?.scrollIntoView({ behavior: "smooth", block: "start" });
  const mostraAttivita = (filter: TaskFilter) => {
    setCalendarDate(null);
    setFocusRequest(n => n + 1);
    setTaskFilter(filter);
    vaiAlleAttivita();
  };
  const focusTiles = [
    ...(focus.overdue > 0 ? [{ key: "scadute" as TaskFilter, n: focus.overdue, label: "Scadute" }] : []),
    { key: "oggi" as TaskFilter, n: focus.today, label: "Oggi" },
    { key: "settimana" as TaskFilter, n: focus.week, label: "in 7 giorni" },
  ];

  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap items-center gap-1 border-b max-sm:flex-nowrap max-sm:[&>button]:px-2.5 max-sm:[&>button>svg]:hidden" aria-label={tr("Attività")}>
        {viste.filter(([key]) => key !== "pipeline" && (key !== "team" || openTeam)).map(([key,label,Icon])=><button type="button" key={key} aria-label={tr(label)} aria-pressed={teamProjects ? key === "progetti" : vista===key || (key==="progetti" && vista==="pipeline")}
          onPointerEnter={() => preparaVista(key)} onFocus={() => preparaVista(key)}
          onClick={()=>{
          if (key === "team") {
            if (teamProjects) {
              const next = new URLSearchParams(paramsVista);
              next.set("tab","regia");
              next.delete("vista");
              next.delete("progetto");
              cambiaVista(next);
            } else if (!teamActive) openTeam?.();
            return;
          }
          preparaVista(key);
          const next = new URLSearchParams(paramsVista);
          if (teamActive) {
            next.delete("tab");
            next.delete("attivita");
            next.delete("progetto");
            next.delete("commenti");
            next.delete("vistaRegia");
            next.delete("di");
          }
          next.set("vista", key);
          cambiaVista(next);
          setCalendarDate(null);
          setMobileAgenda(false);
        }} className={taskViewButton}>
          <Icon className="size-4"/>
          {key === "progetti" ? tr(label) : <><span className="max-sm:hidden">{tr(label)}</span><span className="sm:hidden" aria-hidden>{tr(key === "agenda" ? "Agenda" : "Team")}</span></>}
          {key==="agenda"&&taskQuery.isSuccess&&<span className="rounded-full bg-primary/10 px-2 text-xs text-primary">{focus.total}</span>}
        </button>)}
        {/* Largo: il calendario sta accanto all'elenco. Tablet e telefono: si apre sopra. */}
        {vista === "agenda" && <>
          <button type="button" className={cn(taskViewButton, "ms-auto hidden xl:inline-flex")} aria-expanded={calendarWidth > 0}
            onClick={() => setCalendarWidth(w => w ? 0 : lastWidth)}><CalendarDays className="size-4"/>{tr("Calendario")}</button>
          <button type="button" className={cn(taskViewButton, "ms-auto gap-1 max-sm:[&>svg]:!block xl:hidden")} aria-label={tr("Calendario")} aria-expanded={mobileAgenda}
            onClick={() => setMobileAgenda(v => !v)}><CalendarDays className="size-4"/><span className="max-sm:hidden">{tr("Calendario")}</span><ChevronDown className={cn("size-3.5 transition-transform", mobileAgenda && "rotate-180")}/></button>
        </>}
      </nav>
      {(vista === "progetti" || vista === "pipeline" || teamProjects) && (() => {
        const scelta = teamProjects ? paramsVista.get("vista") : vista;
        return <div className="flex flex-wrap items-center gap-x-1 gap-y-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label={tr("Vista")}>
            {/* Sul telefono due viste bastano: il cronoprogramma compare solo se ci si arriva da un link. */}
            {([["progetti","Elenco",ListChecks],["pipeline","Bacheca",Columns3],["gantt","Cronoprogramma",CalendarRange]] as const)
              .filter(([mode]) => openTeam || mode !== "gantt")
              .map(([mode,label,Icon]) => <button key={mode} type="button" aria-pressed={scelta === mode} onClick={() => apriProgetti(mode, diTutti)}
                className={cn(taskViewButton, "py-2 max-sm:[&>svg]:hidden", mode === "gantt" && scelta !== "gantt" && "max-sm:hidden")}><Icon aria-hidden className="size-4"/>{tr(label)}</button>)}
          </div>
          {openTeam && <div role="group" aria-label={tr("Di chi")} className="ms-auto flex shrink-0 items-center gap-0.5 rounded-lg border bg-background p-0.5">
            {([[false,"Mie"],[true,"Tutto il team"]] as const).map(([tutti,label]) => <button key={label} type="button" className={segmento} aria-pressed={diTutti === tutti}
              onClick={() => { if (tutti !== diTutti) apriProgetti(scelta ?? "progetti", tutti); }}>{tr(label)}</button>)}
          </div>}
        </div>;
      })()}
      {vista === "team" ? teamContent : <>
      {/* La timbratura è nella barra in alto (TimbraHeaderButton), raggiungibile
          da ogni pagina, non più qui nel corpo di Attività. */}

      {/* Focus del giorno: cosa aspetta l'utente, in un colpo d'occhio. */}
      {/* Sul telefono una riga sola (decisione del founder, 23/11/2026, come nel calendario):
          i tre riquadri ripetevano le pillole «Scadute · Oggi · 7 giorni» dell'elenco qui sotto. */}
      <p hidden={vista!=="agenda"} className={cn("flex-wrap items-center gap-x-1 text-[13px] text-muted-foreground sm:hidden",vista==="agenda"?"flex":"hidden")} aria-busy={taskQuery.isLoading}>
        {taskQuery.isLoading || taskQuery.isError ? tr("Attività") + "…" : focusTiles.map((t, i) => (
          <Fragment key={t.key}>
            {i > 0 && <span aria-hidden="true">·</span>}
            <button type="button" onClick={() => mostraAttivita(t.key)} className={cn("underline-offset-2 hover:underline", t.key === "scadute" && "font-semibold text-destructive")}>
              {t.n} {tr(t.label).toLowerCase()}
            </button>
          </Fragment>
        ))}
      </p>
      {/* «Da sistemare» (25/11/2026): cantieri, approvazioni, documenti e carte della ditta
          in UNA riga di pastiglie. Prima erano quattro riquadri impilati, più tre riquadri
          «Scadute · Oggi · 7 giorni» che ripetevano le pillole dell'elenco qui sotto: la
          lista cominciava a metà schermo. Ogni pastiglia si nasconde da sola se non c'è niente;
          senza nessuna, la riga sparisce (empty:hidden). Le approvazioni si aprono qui sotto. */}
      {vista === "agenda" && effectiveCompany?.id !== PLATFORM_ADMIN_COMPANY_ID && <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
        <DaApprovareChip aperto={approvareAperto} onToggle={() => setApprovareAperto(v => !v)} />
        <DocumentiDaConfermareBox compatto />
        <ScadenzeDittaBox compatto />
        <CantieriTecniciLink compatto />
      </div>}
      {vista === "agenda" && approvareAperto && <DaApprovareCantieri />}

      {/* Sinistra: Meteo + Calendario (integrati) · Destra: le mie attività.
          Da tablet due colonne con le attività a larghezza fissa: a un terzo
          di pagina, a 1024px, il pannello restava di 210px e tagliava
          ricerca e filtri; sotto i 1024 finiva in fondo, dopo il calendario. */}
      <div className={cn("grid grid-cols-1 items-start gap-4",vista==="agenda" && calendarWidth > 0 && "xl:grid-cols-[minmax(0,1fr)_1rem_minmax(340px,var(--agenda-width))] xl:gap-x-0")} style={{"--agenda-width":calendarWidth+"%"} as React.CSSProperties}>
        {/* Primaria: le mie attività — è quello che si usa ogni giorno, quindi in colonna larga. */}
        <div id="le-mie-attivita" className="min-w-0 space-y-4 scroll-mt-20">
          <MieAttivita calendarDrag={calendarWidth ? calendarDrag : undefined} vista={vista} focusRequest={focusRequest}
            filter={taskFilter}
            onFilterChange={setTaskFilter}
            initialDueDate={addTaskDate}
            calendarDate={calendarDate}
            onCalendarDateClear={() => setCalendarDate(null)}
            openTaskRequest={openTaskRequest}
          />
        </div>
        {vista==="agenda" && calendarWidth > 0 && <DivisorioColonne className="hidden xl:flex" etichetta={tr("Larghezza calendario")}
          valore={calendarWidth} min={30} max={48} base={34} onChange={misura => { setCalendarWidth(misura); setLastWidth(misura); }} />}
        {vista==="agenda" && <aside className={cn("min-w-0 space-y-3 max-xl:order-first xl:sticky xl:top-4 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto", !mobileAgenda && "max-xl:hidden", !calendarWidth && "xl:hidden")}>
          <DashboardAgenda
            onTaskDrop={date => {
              const reschedule = calendarDrag.current;
              calendarDrag.current = null;
              reschedule?.(date);
            }}
            tasks={agendaTasks} tasksLoading={taskQuery.isLoading} tasksError={taskQuery.isError} onTasksRetry={() => taskQuery.refetch()}
            statuses={statuses} selectedDate={calendarDate} onDateSelect={setCalendarDate}
            onAddTask={date => setAddTaskDate({ date, requestId: ++requestSequence.current })}
            onTaskOpen={id => setOpenTaskRequest({ id, requestId: ++requestSequence.current })}
          />
          <div className="hidden xl:block"><MeteoWidget /></div>
        </aside>}
      </div>
      </>}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Priorità del team — lettura solo con il permesso dedicato
// ─────────────────────────────────────────────────────────────────────────────
export function TeamTaskPulse({ compact = false }: { compact?: boolean }) {
  const { effectiveCompany } = useAuth();
  const regia = effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID ? "/admin/attivita?tab=regia" : "/azienda/attivita?tab=regia";
  const t = useT();
  const companyId = effectiveCompany?.id;

  const permissions = usePermissions();
  const seesTeam = !permissions.isLoading && (permissions.isAdmin || permissions.canViewTeamTasks);
  const { data: pulseTasks = [], isLoading, isError, refetch } = useDashboardTasks("team");
  const observed = useMemo(() => [...new Set(pulseTasks.map(t => t.status))], [pulseTasks]);
  const { statuses } = useTaskStatuses(companyId, observed);
  const oggi = format(new Date(), "yyyy-MM-dd");
  const pulse = useMemo(() => {
    const openTasks = pulseTasks.filter(task => task.status !== "completata" && !isTaskDoneStatus(task.status, statuses) && !isTaskBlockedStatus(task.status, statuses));
    const overdue = openTasks.filter(task => {
      const scadenza = dashboardDateKey(task.due_date);
      return scadenza && scadenza < oggi;
    });
    const dueToday = openTasks.filter(task => dashboardDateKey(task.due_date) === oggi);
    const urgent = openTasks.filter(task => task.priority === "urgente");
    const unassigned = openTasks.filter(task => !task.assigned_to);
    const unique = new Map([...overdue, ...urgent, ...dueToday, ...unassigned].map(task => [task.id, task]));

    return {
      overdue,
      dueToday,
      urgent,
      unassigned,
      priorities: Array.from(unique.values()).slice(0, 6),
      workload: teamWorkload(pulseTasks, oggi, statuses),
      openCount: openTasks.length,
    };
  }, [pulseTasks, statuses, oggi]);

  const metrics = [
    { label: "Scadute", value: pulse.overdue.length },
    { label: "Urgenti", value: pulse.urgent.length },
    { label: "Oggi", value: pulse.dueToday.length },
    { label: "Senza assegnatario", value: pulse.unassigned.length },
  ];

  if (!seesTeam) return null;

  return (
    <Card role="region" aria-label={t("Priorità del team")}>
      {/* Telefono: il titolo c'è già sul bottone che apre il riquadro; qui resta solo «Apri Attività del team». */}
      <CardHeader className="pb-3 max-sm:p-3 max-sm:pb-0">
        <div className="flex flex-wrap items-center justify-between gap-3 max-sm:justify-end">
          <CardTitle className="flex items-center gap-2 text-base max-sm:hidden">
            <ArrowUpCircle className="h-4 w-4" />{t("Priorità del team")}
          </CardTitle>
          <Button variant="outline" size="sm" className="h-8 gap-1.5" asChild>
            <Link to={regia}>
              {t("Apri {nome}", { nome: t("Attività del team") })} <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="max-sm:p-3">
        {isError ? (
          <ErroreElenco riprova={() => { void refetch(); }} />
        ) : isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : pulse.workload.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Nessuna attività aperta da gestire")}</p>
        ) : (
          <div className="space-y-4 max-sm:space-y-3">
            {/* I numeri in una riga (solo quelli diversi da zero), anche da computer (25/11/2026):
                i quattro riquadri colorati alti 80px erano altri quattro «allarmi» nella colonna. */}
            <p className="text-[13px] leading-snug text-muted-foreground">
              {metrics.filter((m) => m.value > 0).map((m, i) => (
                <Fragment key={m.label}>{i > 0 && " · "}<span className={cn("font-semibold tabular-nums", m.label === "Scadute" ? "text-destructive" : "text-foreground")}>{m.value}</span> {t(m.label).toLowerCase()}</Fragment>
              ))}
            </p>
            <details className="rounded-lg border px-3">
              <summary className="cursor-pointer py-3 text-sm font-medium">{t("Carico delle attività aperte")}</summary>
              <ul className="max-h-80 divide-y overflow-y-auto">
                {pulse.workload.map(row => (
                  <li key={row.id ?? "none"} className="py-3 text-sm">
                    <p className="break-words font-medium">{row.id ? row.name || t("Nome non disponibile") : t("Senza assegnatario")}</p>
                    <dl className="mt-1 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                      {[
                        [t("Aperte"), row.open], [t("Scadute"), row.overdue], [t("In attesa"), row.blocked],
                        [t("Ore previste"), row.planned?.toLocaleString() ?? "—"],
                        [t("Ore registrate"), row.actual?.toLocaleString() ?? "—"],
                        [t("Senza stima"), row.missing],
                        [t("Prossima scadenza"), row.next ? format(parseISO(row.next), "dd/MM/yyyy") : "—"],
                      ].map(([label, value]) => (
                        <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{value}</dd></div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            </details>
            {/* Lista senza riquadro proprio: stava in una cornice dentro la
                card, dentro la pagina. */}
            <div>
              <div className="flex items-center justify-between pb-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("Priorità da guardare")}</p>
                <span className="text-xs tabular-nums text-muted-foreground">{t("{n} aperte", { n: pulse.openCount })}</span>
              </div>
              {pulse.priorities.length === 0 ? (
                <p className="py-3 text-sm text-muted-foreground">{t("Nessuna criticità immediata.")}</p>
              ) : (
                <div className="divide-y border-y">
                  {pulse.priorities.slice(0, compact ? 3 : 6).map(task => {
                    const pallino = PRIORITY_DOT[task.priority ?? "normale"] ?? PRIORITY_DOT.normale;
                    const dueDate = task.due_date ? parseISO(task.due_date) : null;
                    const scaduta = dueDate && isBefore(dueDate, startOfDay(new Date())) && !isToday(dueDate);
                    const assigneeName = [task.assignee?.first_name, task.assignee?.last_name].filter(Boolean).join(" ") || t("Non assegnata");

                    return (
                      compact ? (
                        // Compatto: pallino accanto al titolo (prima stava da solo su una riga), sotto una
                        // riga di testo «chi · area · scadenza» al posto di due etichette.
                        <div key={task.id} className="flex items-start gap-2 px-1 py-2 text-sm">
                          <div className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${pallino}`} />
                          <div className="min-w-0 flex-1">
                            <Link to={`${regia}&attivita=${encodeURIComponent(task.id)}`} className="line-clamp-2 font-medium text-primary hover:underline">{task.title}</Link>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              {assigneeName}
                              {task.category && <> · {CATEGORY_OPTIONS.find(c => c.value === task.category)?.label || task.category}</>}
                              {dueDate && <> · <span className={cn(scaduta ? "font-medium text-destructive" : isToday(dueDate) && "font-medium text-amber-700")}>{scaduta ? t("scaduta il {dueDate}", { dueDate: format(dueDate, "d MMM", { locale: dateFnsCampo() }) }) : isToday(dueDate) ? t("oggi") : format(dueDate, "d MMM", { locale: dateFnsCampo() })}</span></>}
                            </p>
                          </div>
                        </div>
                      ) : (
                      <div key={task.id} className="flex flex-wrap items-center gap-2 px-1 py-2 text-sm">
                        <div className={`h-2 w-2 shrink-0 rounded-full ${pallino}`} />
                        <Link to={`${regia}&attivita=${encodeURIComponent(task.id)}`} className="min-w-[180px] flex-1 truncate font-medium text-primary hover:underline">{task.title}</Link>
                        <span className="text-xs text-muted-foreground">{assigneeName}</span>
                        {task.category && <Badge variant="outline" className="text-[10px]">{t(CATEGORY_OPTIONS.find(c => c.value === task.category)?.label || task.category)}</Badge>}
                        {dueDate && (
                          <Badge variant="outline" className={`text-[10px] ${scaduta ? "border-destructive/30 text-destructive" : isToday(dueDate) ? "border-amber-200 bg-amber-50 text-amber-700" : ""}`}>
                            {scaduta ? t("Scaduta") : isToday(dueDate) ? t("Oggi") : format(dueDate, "d MMM", { locale: dateFnsCampo() })}
                          </Badge>
                        )}
                      </div>
                      )
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Fallback loading
// ─────────────────────────────────────────────────────────────────────────────
function TabFallback() {
  return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
}

// ─────────────────────────────────────────────────────────────────────────────
// Pagina principale con Tabs
// ─────────────────────────────────────────────────────────────────────────────
export default function AttivitaStaff() {
  const { effectiveCompany, user, role, isImpersonating } = useAuth();
  const t = useT();
  if (!user?.id) return <p role="status">{t("Caricamento attività…")}</p>;
  if (!effectiveCompany?.id) return <Card><CardContent className="p-4">{t("Seleziona un’azienda per consultare le attività.")}</CardContent></Card>;
  return <AttivitaAzienda key={`${effectiveCompany.id}:${user.id}:${role}:${isImpersonating}`} companyId={effectiveCompany.id} />;
}

const RegistroGiornata = lazy(() => import("@/components/attivita/RegistroGiornata"));

function PostaBadge() {
  const { list } = useTaskMailbox();
  const t = useT();
  const count = list.isSuccess ? list.data[0]?.total : 0;
  return count ? <span aria-live="polite" className="rounded-full bg-primary px-1.5 text-[11px] font-semibold leading-5 tabular-nums text-primary-foreground">
    {count}<span className="sr-only"> {t("da leggere")}</span>
  </span> : null;
}

function AttivitaAzienda({ companyId }: { companyId: string }) {
  const { role, user } = useAuth();
  const t = useT();
  useTaskRefresh(companyId,user?.id);
  const isAdmin = role === "company_admin";
  // La Regia è lo strumento "di team": la vede l'admin e chi ha il permesso
  // esplicito "Attività del team" (che già vedeva i filtri per persona nella
  // Dashboard ma non aveva la pagina per lavorarci). La RLS resta il confine.
  const { canViewTeamTasks, canViewOrders, canManageSuppliers, canManagePayments, isLoading: permessiInCaricamento } = usePermissions();
  const seesRegia = isAdmin || (!permessiInCaricamento && canViewTeamTasks);
  const vedeEccezioni = isAdmin || (!permessiInCaricamento && (canViewOrders || canManageSuppliers || canManagePayments));
  const [searchParams, setSearchParams] = useSearchParams();
  useOperationalViewMemory("attivita", [
    "tab", "vista", "di", "vistaPersonale", "vistaRegia", "attivita", "commenti", "scheda", "progetto", "persona", "giorno",
  ], { nonRicordare: ["attivita", "commenti", "scheda", "progetto", "persona", "giorno"] });
  const accesso = useQuery({
    queryKey: ["registro-accesso", companyId, user?.id, role],
    enabled: role === "company_staff" && !!user?.id,
    gcTime: 0, retry: false, refetchInterval: 60000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("registro_accesso", { p_company: companyId });
      return !error && data === true;
    },
  });
  const delegato = role === "company_staff" && accesso.data === true && !accesso.isError;
  const teamMode = searchParams.get("vista");
  const legacyTeam = (!searchParams.has("tab") || searchParams.get("tab")==="attivita") && (teamMode === "squadra" || teamMode === "gantt");
  const requestedTab = legacyTeam && seesRegia ? "regia" : searchParams.get("tab") || "attivita";
  const allowedTabs = ["attivita","posta"];
  if (seesRegia) allowedTabs.push("regia");
  if (isAdmin || delegato) allowedTabs.push("registro");
  if (vedeEccezioni) allowedTabs.push("eccezioni");
  const activeTab = allowedTabs.includes(requestedTab) ? requestedTab : "attivita";
  useEffect(() => {
    if (requestedTab==="regia" && permessiInCaricamento) return;
    if ((requestedTab === "registro" && !isAdmin && (!role || accesso.isFetching)) || requestedTab === activeTab || (requestedTab === "eccezioni" && permessiInCaricamento)) return;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (requestedTab === "timbrature") next.set("stato", "ore");
      if (requestedTab === "ferie" || requestedTab === "cedolini") next.set("stato", requestedTab);
      if (activeTab === "attivita") next.delete("tab");
      else next.set("tab", activeTab);
      return next;
    }, { replace: true });
  }, [activeTab, requestedTab, accesso.isFetching, role, isAdmin, permessiInCaricamento, setSearchParams]);

  const handleTabChange = (tab: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      // Mantieni distinta la vista personale da quella del team.
      if (activeTab === "attivita" || activeTab === "regia") {
        const saved = activeTab === "attivita" ? "vistaPersonale" : "vistaRegia";
        if (prev.has("vista")) next.set(saved, prev.get("vista")!);
        else next.delete(saved);
        next.delete("vista");
      }
      if (tab === "attivita" || tab === "regia") {
        const saved = tab === "attivita" ? "vistaPersonale" : "vistaRegia";
        if (next.has(saved)) next.set("vista", next.get(saved)!);
        else next.delete("vista");
        next.delete(saved);
      }
      if (tab !== "regia") next.delete("attivita");
      if(tab!=="posta")next.delete("scheda");
      if (activeTab === "registro" && tab !== "registro") {
        for (const key of ["persona", "periodo", "inizioRegistro", "giorno", "riepilogo"]) next.delete(key);
      }
      if (tab !== activeTab) {
        next.delete("commenti");
        next.delete("progetto");
      }
      if (tab === "attivita") next.delete("tab");
      else next.set("tab", tab);
      return next;
    }, { replace: true });
  };

  return (
    // Il margine lo da' gia' <main> (12px su telefono, 24 da tablet): un
    // padding anche qui lo raddoppiava, 48px per lato sul desktop.
    <div>
      <Tabs value={activeTab === "regia" ? "attivita" : activeTab} onValueChange={handleTabChange}>
        {/* Saluto e linguette su una riga quando ci stanno: sotto il saluto
            restava una fascia vuota larga quanto la pagina. Su telefono il
            saluto non c'e' e restano le linguette da sole. */}
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <AttivitaHeader />
          {/* Sul telefono solo le parole: con le icone l'ultima linguetta restava tagliata. */}
          <TabsList className="flex h-auto max-w-full justify-start gap-1 overflow-x-auto rounded-xl bg-muted/60 p-1 [&>button]:min-h-9 [&>button]:shrink-0 [&>button]:rounded-lg [&>button[data-state=active]]:text-primary max-sm:[&>button]:px-2.5 max-sm:[&>button>svg]:hidden">
            <TabsTrigger value="attivita" className="gap-1.5 text-xs"><ClipboardCheck className="h-4 w-4" />{t("Attività")}</TabsTrigger>
            <TabsTrigger value="posta" className="gap-1.5 text-xs"><Inbox className="h-4 w-4"/>{t("Posta")}<PostaBadge/></TabsTrigger>
            {vedeEccezioni && <TabsTrigger value="eccezioni" className="gap-1.5 text-xs"><AlertCircle className="h-4 w-4" />{t("Eccezioni")}</TabsTrigger>}
            {(isAdmin || delegato) && <TabsTrigger value="registro" className="gap-1.5 text-xs"><Clock className="h-4 w-4" />{t("Report")}</TabsTrigger>}
          </TabsList>
        </div>
        <TabsContent value="posta" className="mt-4"><Suspense fallback={<TabFallback/>}><TaskInbox key={companyId+user?.id}/></Suspense></TabsContent>
        <TabsContent value="attivita" className="mt-3 sm:mt-4">
          {(activeTab === "attivita" || activeTab === "regia") && <TabAttivita
            openTeam={seesRegia ? () => handleTabChange("regia") : undefined}
            teamContent={activeTab === "regia" && seesRegia ? (
            <Suspense fallback={<TabFallback />}>
              {!searchParams.has("attivita") && VISTE_PROGETTI.includes(teamMode ?? "")
                ? <MieAttivita teamScope={searchParams.get("di") !== "me"} vista={teamMode as "progetti" | "pipeline" | "gantt"} />
                : <UnifiedTasks embedded initialTab="all" teamView={<MieAttivita teamScope vista="squadra" />} />}
            </Suspense>
          ) : null} />}
        </TabsContent>
        {vedeEccezioni && (
          <TabsContent value="eccezioni" className="mt-3 sm:mt-4">
            <EccezioniOperative companyId={companyId} senzaTitolo />
          </TabsContent>
        )}
        {(isAdmin || delegato) && (
          <TabsContent value="registro" className="mt-4">
            <Suspense fallback={<TabFallback />}><RegistroGiornata canOpenTeam={seesRegia} canOpenOrders={isAdmin || canViewOrders} key={companyId + user?.id} companyId={companyId} /></Suspense>
          </TabsContent>
        )}

      </Tabs>
    </div>
  );
}
