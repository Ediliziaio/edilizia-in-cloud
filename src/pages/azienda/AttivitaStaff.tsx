import { useViewPreference } from "@/hooks/useViewPreference";
import { describeTaskChanges, logTaskActivity } from "@/lib/taskActivityLog";
import { getTaskStatusEventType, getTaskStatusTransitionDescription } from "@/lib/taskStatuses";
import { TaskCorrelationPicker, type RelatedPatch } from "@/components/attivita/TaskCorrelationPicker";
import { useTaskMailbox } from "@/hooks/useTaskMailbox";
import {TaskWorkspaceDialog,TaskWindowTools} from "@/components/attivita/TaskWorkspaceDialog";
import { taskViewButton } from "@/components/attivita/taskViewStyles";
import { useTaskDraft } from "@/lib/attivita/useTaskDraft";
import {TaskCommands} from "@/components/attivita/TaskCommands";
import {useTaskRefresh} from "@/hooks/useTaskRefresh";
import {TaskExtras} from "@/components/attivita/TaskExtras";
import { quickIntent } from "@/lib/attivita/quickIntent";
import { usePendingDelete } from "@/components/attivita/usePendingDelete";
import {TaskBranch} from "@/components/attivita/TaskBranch";
import { useTaskSignals } from "@/hooks/useTaskSignals";
import { TaskSignals } from "@/components/attivita/TaskSignals";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import type {Extra} from "@/components/attivita/TaskDocuments";
/**
 * AttivitaStaff — pagina unificata per admin e staff.
 * Accessibile da /azienda/attivita
 *
 * Le schede personali HR si aprono dalla barra in alto, anche dai vecchi link.
 */
import { FolderKanban, Columns3, Link2, MessageSquare } from "lucide-react";
import { BOTTONE_NUOVO } from "@/components/orders/TestataScheda";
import { Fragment, lazy, Suspense, useState, useMemo, useCallback, useRef, useEffect } from "react";
import { flushSync } from "react-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useOperationalViewMemory } from "@/hooks/useOperationalViewMemory";
import { useLocation, useSearchParams } from "react-router-dom";
import {
  format, isToday, isBefore, startOfDay, addDays, differenceInCalendarDays,
  parseISO,
} from "date-fns";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  Clock, ClipboardCheck, CheckCircle2, PlayCircle,
  CheckCircle, Loader2, ExternalLink,
  CloudSun, ChevronRight, CalendarDays, Droplets,
  MapPin, Plus, Pencil, Trash2, X, Filter, Inbox,
  ArrowUpCircle, Circle, AlertCircle, MoreHorizontal, Tag, Users, Target, User as UserIcon,
  CalendarClock, Sparkles, ListChecks, ChevronDown,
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
  DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import { Link } from "react-router-dom";
import {
  useWeatherForecast,
  weatherCodeToEmoji,
  weatherCodeToLabel,
  type WeatherDay,
} from "@/hooks/useWeatherForecast";
import { TASK_CATEGORY_OPTIONS as CATEGORY_OPTIONS } from "@/lib/taskCategories";
import { DashboardAgenda } from "@/components/attivita/DashboardAgenda";
import { useUfficiAttivi } from "@/hooks/useUffici";
import { TaskAssignmentFields } from "@/components/tasks/TaskAssignmentFields";
import { taskAssignment } from "@/lib/attivita/taskAssignment";
import { TaskOrderLink } from "@/components/tasks/TaskOrderLink";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { useDashboardTasks } from "@/hooks/useDashboardTasks";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { teamWorkload } from "@/lib/attivita/teamWorkload";
import { dashboardDateKey, dashboardTasksForAssignee, dashboardTaskStats, dashboardTaskDateGroup, filterDashboardTasks, type DashboardTask, type DashboardTaskFilter } from "@/lib/attivita/dashboardTasks";
import { buildTaskStatusUpdate, getNextTaskStatusForQuickAction, getTaskStatusDefinition, getTaskStatusLabel, isTaskDoneStatus, isTaskBlockedStatus, TASK_STATUS_TONE_CLASSES } from "@/lib/taskStatuses";

import { ConfermaQuantita, useConfermaQuantita } from "@/components/shared/ConfermaQuantita";
import { DaApprovareCantieri, DaApprovareChip } from "@/components/campo/DaApprovareCantieri";
import { DocumentiDaConfermareBox } from "@/components/email-ai/DocumentiDaConfermareBox";
import { ScadenzeDittaBox } from "@/components/documentiAzienda/ScadenzeDittaBox";
import { EccezioniOperative } from "@/components/operazioni/EccezioniOperative";
import { messaggioErrore } from "@/lib/messaggioErrore";
// Lazy load delle sotto-pagine
const TaskInbox=lazy(()=>import("@/components/attivita/TaskInbox"));
const TaskChangeLog = lazy(() => import("@/components/attivita/TaskMore").then(m=>({default:m.TaskChangeLog})));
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
const PRIORITY_CONFIG: Record<string, { label: string; dotClass: string; badgeClass: string; icon: typeof Circle }> = {
  urgente: { label: "Urgente", dotClass: "bg-red-500", badgeClass: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400", icon: AlertCircle },
  alta:    { label: "Alta",    dotClass: "bg-amber-500", badgeClass: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400", icon: ArrowUpCircle },
  normale: { label: "Normale", dotClass: "bg-blue-500", badgeClass: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400", icon: Circle },
  bassa:   { label: "Bassa",   dotClass: "bg-slate-400", badgeClass: "bg-muted text-muted-foreground", icon: Circle },
};

type TaskFilter = DashboardTaskFilter;
type AddTaskRequest = { date: string; requestId: number };

function InlineLoadError({
  title,
  description,
  onRetry,
}: {
  title: string;
  description?: string;
  onRetry: () => void;
}) {
  const t = useT();
  return (
    <div className="rounded-lg border border-red-200 bg-red-50/70 p-4 text-sm text-red-900">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{title}</p>
          {description && <p className="mt-1 text-xs text-red-800">{description}</p>}
        </div>
        <Button variant="outline" size="sm" className="h-7 border-red-200 bg-white text-red-700 hover:bg-red-100" onClick={onRetry}>
          {t("Riprova")}
        </Button>
      </div>
    </div>
  );
}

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
      <p className="text-xs text-muted-foreground capitalize">{oggi}</p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Widget Meteo
// ─────────────────────────────────────────────────────────────────────────────
function MeteoWidget({ compatto = false }: { compatto?: boolean }) {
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

  // Mobile: una riga sola, senza riquadro. Il meteo serve a decidere il
  // cantiere di domani, non a occupare un sesto dello schermo prima delle
  // attivita'.
  if (compatto) {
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

  return (
    <Card className="overflow-hidden">
      <CardContent className="bg-gradient-to-br from-blue-50 to-sky-50 dark:from-blue-950/30 dark:to-sky-950/30 p-2.5">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="text-2xl leading-none">{weatherCodeToEmoji(todayWeather.code)}</span>
          <div className="min-w-0">
            <p className="text-lg font-bold leading-none">
              {todayWeather.maxTemp}°<span className="text-xs font-normal text-muted-foreground"> / {todayWeather.minTemp}°</span>
            </p>
            <p className="text-[10px] text-muted-foreground leading-none mt-0.5 flex items-center gap-1 truncate">
              <MapPin className="h-2.5 w-2.5 shrink-0" />{location?.city ?? "Milano"} · {t(weatherCodeToLabel(todayWeather.code))}
            </p>
          </div>
          {todayWeather.precip > 0 && (
            <span className="flex items-center gap-0.5 text-[11px] text-blue-600 dark:text-blue-400">
              <Droplets className="h-3 w-3" />{todayWeather.precip}mm
            </span>
          )}
          {forecastDays.length > 0 && (
            <div className="ml-auto flex items-center gap-3">
              {forecastDays.map(({ date, weather }) => (
                <div key={date} className="flex items-center gap-1 text-[10px]">
                  <span className="capitalize text-muted-foreground">{format(new Date(date), "EEE", { locale: dateFnsCampo() })}</span>
                  <span className="text-base leading-none">{weatherCodeToEmoji(weather.code)}</span>
                  <span className="font-medium tabular-nums">{weather.maxTemp}°</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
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
  external?: { onSaved?: () => void; task: any; onClose: () => void };
};

export function ExistingTaskEditor({ task, onClose, onSaved }: NonNullable<EditorOptions["external"]>) {
  const { statuses } = useTaskStatuses(task.company_id, [task.status]);
  const { dialog } = useTaskEditor({filteredTasks: [], taskStatuses: statuses, external: {task, onClose, onSaved}});
  return dialog;
}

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
  const [related, setRelated] = useState<RelatedPatch>({});
  const createTask = useMutation({
    mutationFn: async (task: { requestId?: string; title: string; notes?: string; priority: string; due_date?: string; category: string; assigned_to?: string; ufficio_id?: string; order_id?: string; internal_project_id?:string; extra?:Extra; collegamento?: CollegamentoAttivita | null }) => {
      checkWrite();
      if (task.order_id && !canLinkOrder) throw new Error(tr("Non puoi collegare attività a questa commessa."));
      const { data, error } = await supabase.from("tasks").insert({
        ...(task.requestId ? {id:task.requestId} : {}),
        company_id: companyId!, ...taskAssignment({ officeId: task.ufficio_id, assigneeId: task.assigned_to, userId: user!.id, offices: availableOffices, canAssignOthers: isAdmin }), created_by: user!.id,
        title: task.title, notes: task.notes || null,
        priority: task.priority, due_date: task.due_date || null,
        category: task.category, status: "da_fare",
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

  const updateTask = useMutation({
    mutationFn: async ({ id, version, ...updates }: any) => {
      checkWrite();
      const source = editingTask?.id === id ? editingTask : null;
      if (source?.status === "in_attesa" && (source.bloccata_da_task_id || source.attende_fase_id)
          && updates.status && updates.status !== source.status) throw new Error(tr("Completa prima la dipendenza indicata."));
      let q = supabase.from("tasks").update(updates).eq("id", id).eq("company_id", companyId!);
      if (!isAdmin) q = q.eq("assigned_to", user!.id);

      if (version) q = q.eq("updated_at", version);
      const { error } = await q.select("id").single();
      if (error) throw error;
      if (source) {
        const changes = Object.fromEntries(Object.entries(updates as Record<string, import("@/integrations/supabase/types").Json>).filter(([field,value]) => value !== source[field]));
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

  const removeTask = useMutation({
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
  const moveTask=useMutation({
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
    setFormDueDate(dueDate ?? ""); setFormCategory("altro"); setFormStatus("da_fare");
    setFormAssignedTo(defaultAssignee ?? "");
    setFormCollegamento(null);
    setFormOffice("");
    setMoveTo(""); setRelated({}); setExtra({});setInternal(undefined); setFormOrder("");
    setCollaboration(false); setExpanded(false);
    setDialogOpen(true);
  }, [solaLettura, defaultAssignee, setEditingTask, setFormTitle, setFormNotes, setFormPriority, setFormDueDate, setFormCategory, setFormStatus, setFormAssignedTo, setFormCollegamento, setFormOffice, setFormOrder, setDialogOpen]);

  const openEdit = useCallback((t: any) => {
    setEditingTask({ ...t, assignee: t.assignee ?? t.assigned_profile ?? t.assigned });
    setFormTitle(t.title); setFormNotes(t.notes ?? "");
    setFormPriority(t.priority ?? "normale");
    setFormDueDate(t.due_date?.slice(0,10) ?? ""); setFormCategory(t.category ?? "altro");
    setFormStatus(t.status ?? "da_fare");
    setFormAssignedTo(t.assigned_to ?? "");
    setFormOffice(t.ufficio_id ?? "");
    setMoveTo(""); setRelated({}); setExtra({});setInternal(undefined); setFormOrder(t.order_id ?? "");
    setFormCollegamento(collegamentoDelTask(t));
    setCollaboration(false); setExpanded(false);
    setDialogOpen(true);
  }, [setEditingTask, setFormTitle, setFormNotes, setFormPriority, setFormDueDate, setFormCategory, setFormStatus, setFormAssignedTo, setFormCollegamento, setFormOffice, setFormOrder, setDialogOpen]);

  if (external && !editingTask) openEdit(external.task);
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
    if ((extra.planned_start && formDueDate && extra.planned_start>formDueDate)||[extra.estimated_hours,extra.actual_hours].some(x=>x!=null&&x<0)){toast.error("Controlla date e ore di lavoro");return;}
    taskSaveRef.current = true;
    if (editingTask) {
      const updates: any = { ...extra,...related,id: editingTask.id, version: editingTask.updated_at, title: formTitle.trim(), notes: formNotes.trim() || null, priority: formPriority, due_date: formDueDate || null, category: formCategory, status: formStatus, ...collegamentiDelModulo(formCollegamento) };
      if (isAdmin && (internal!==undefined || formOrder)) updates.internal_project_id=formOrder?null:internal||null;
      if (canLinkOrder && formOrder !== (editingTask.order_id ?? "")) Object.assign(updates, { order_id: formOrder || null, ...(formOrder ? { activity_scope: "ufficio" } : {}) });
      if (isAdmin && assignmentChanged) updates.assigned_to = formAssignedTo || null;
      if (formStatus !== editingTask.status) Object.assign(updates, buildTaskStatusUpdate(formStatus, taskStatuses));
      updateTask.mutate(updates, { onSuccess: () => { external?.onSaved?.(); setDialogOpen(false); } });
    } else {
      createTask.mutate({ extra:{...extra,...related},internal_project_id: internal, order_id: formOrder || undefined, ufficio_id: formOffice || undefined, title: formTitle.trim(), notes: formNotes.trim(), priority: formPriority, due_date: formDueDate || undefined, category: formCategory, assigned_to: formOffice ? formAssignedTo || undefined : isAdmin ? formAssignedTo : undefined, collegamento: formCollegamento }, { onSuccess: () => setDialogOpen(false) });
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
      formPriority!==(editingTask.priority??"normale") || formStatus!==editingTask.status ||
      formDueDate!==(editingTask.due_date?.slice(0,10)??"") || formOrder!==(editingTask.order_id??"") ||
      formOffice!==(editingTask.ufficio_id??"") || formAssignedTo!==(editingTask.assigned_to??"") ||
      formCategory!==(editingTask.category??"altro") || Object.keys(related).length>0 || Object.keys(extra).length>0 || internal!==undefined ||
      JSON.stringify(formCollegamento)!==JSON.stringify(collegamentoDelTask(editingTask)));
  const position=filteredTasks.findIndex(r=>r.id===editingTask?.id);
  function stepTask(step:number){
    const target=filteredTasks[position+step];
    if(!target||!editingTask||mutationBusy)return;
    if((dirty || !!document.querySelector(".task-workspace-body > section textarea:not(:placeholder-shown)")) &&
      !window.confirm("Lasciare la scheda e scartare le modifiche non salvate?")) return;
    openEdit(target);
  }
  const getAssigneeName = (t: any) => {
    if (!seesTeamTasks || t.assigned_to === user?.id) return null;
    const a = t.assignee ?? teamMembers.find(member=>member.id===t.assigned_to);
    return a ? `${a.first_name || ""} ${a.last_name || ""}`.trim() : null;
  };

  const dialog = (
      <TaskWorkspaceDialog open={dialogOpen} editing={!!editingTask} expanded={dialogExpanded} chat={collaboration}
        onOpenChange={next => { if (!taskSaveRef.current && !mutationBusy) setDialogOpen(next); }}>
          <DialogHeader className={editingTask ? "sr-only" : undefined}>
            <DialogTitle>{readOnlyDialog ? tr("Dettagli attività") : editingTask ? tr("Modifica attività") : tr("Nuova attività")}</DialogTitle>
            <DialogDescription className={editingTask?"sr-only":undefined}>{readOnlyDialog ? tr("Consulta assegnazione, scadenza e collegamenti dell’attività.") : editingTask ? tr("Aggiorna dettagli, responsabile e scadenza dell’attività.") : tr("Organizza il lavoro, scegli l’area e il responsabile.")}</DialogDescription>
          </DialogHeader>
          {editingTask&&<div className="flex flex-wrap items-center gap-2 border-b pb-3 pe-8 text-sm">
            {position>=0 && filteredTasks.length>1 && <div className="flex items-center rounded-lg border text-xs tabular-nums">
              <button type="button" disabled={!position||mutationBusy} className="size-9 disabled:opacity-30" aria-label="Attività precedente" onClick={()=>stepTask(-1)}>↑</button>
              {position+1} / {filteredTasks.length}
              <button type="button" disabled={position===filteredTasks.length-1||mutationBusy} className="size-9 disabled:opacity-30" aria-label="Attività successiva" onClick={()=>stepTask(1)}>↓</button>
            </div>}
            <div className="me-auto min-w-0 text-xs font-medium text-muted-foreground">
              {tr("Attività")}
              {editingTask.order?.order_code && <span className="ms-2 text-primary">/ {editingTask.order.order_code}</span>}
              {collaboration && <strong className="mt-1 block break-words text-sm text-foreground lg:hidden">{formTitle}</strong>}
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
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
            <TaskWindowTools onCopy={()=>void copyTaskLink(editingTask.id)} {...{dialogExpanded,setExpanded,collaboration,setCollaboration}}/>
          </div>}
          <div className={cn("space-y-4",editingTask&&"task-workspace-body",editingTask&&collaboration&&"show-collaboration")}>
          <div className="task-editor-main min-w-0 space-y-3"><form className="min-w-0 space-y-3" id="attivita-modulo"
            onKeyDown={event => {
              if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey) || event.nativeEvent.isComposing) return;
              event.preventDefault();
              const submit = event.currentTarget.ownerDocument.querySelector<HTMLButtonElement>('button[form="attivita-modulo"][type="submit"]');
              if (submit && !submit.disabled) submit.click();
            }} onSubmit={e => { e.preventDefault(); handleSave(); }}>
          <fieldset disabled={readOnlyDialog || mutationBusy} aria-busy={mutationBusy} className="min-w-0 space-y-3">
            <div className="space-y-1.5">
              <Label className={editingTask ? "sr-only" : undefined} htmlFor="task-title">{tr("Titolo *")}</Label>
              {editingTask ? (
                <Textarea id="task-title" rows={1} required maxLength={250} value={formTitle}
                  className="border-transparent bg-transparent px-1 py-1 font-semibold tracking-tight shadow-none hover:border-input"
                  onChange={e => setFormTitle(e.target.value.replace(/[\r\n]+/g, " "))}
                  onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); document.getElementById("task-notes")?.focus(); } }} />
              ) : (
                <Input className="h-12 text-base font-medium md:text-base" id="task-title" placeholder={tr("Es. Confermare l’ordine al fornitore")} required maxLength={250} value={formTitle} onChange={e => setFormTitle(e.target.value)} autoFocus />
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="task-notes">{tr("Descrizione")} · {tr("Note")}</Label>
              <Textarea id="task-notes" placeholder={tr("Aggiungi dettagli, link, note...")} value={formNotes} onChange={e => setFormNotes(e.target.value)} rows={2} className="resize-none" />
            </div>
            {companyId&&user&&!readOnlyDialog&&<TaskExtras key={[companyId,user.id,formCategory,editingTask?.id].join(":")} scope={companyId+":"+user.id} category={formCategory} notes={formNotes} setNotes={setFormNotes}/>}
            <TaskAssignmentFields offices={availableOffices}
              people={[
                ...(user ? [{ id: user.id, name: tr("Me stesso") }] : []),
                ...teamMembers.filter(m => m.id !== user?.id).map(m => ({ id: m.id, name: [m.first_name, m.last_name].filter(Boolean).join(" ") || tr("Nome non disponibile") })),
                ...(editingTask?.assigned_to && editingTask.assigned_to !== user?.id && !teamMembers.some(m => m.id === editingTask.assigned_to)
                  ? [{ id: editingTask.assigned_to as string, name: [editingTask.assignee?.first_name, editingTask.assignee?.last_name].filter(Boolean).join(" ") || tr("Responsabile assegnato") }] : []),
              ]}
              manageOffices={isAdmin && !platform} userId={user?.id} officeId={formOffice} assigneeId={formAssignedTo}
              onOfficeChange={office => { setFormOffice(office); setFormAssignedTo(office ? "" : user?.id ?? ""); }}
              onAssigneeChange={setFormAssignedTo} officeDisabled={!!editingTask}
              canAssignOthers={isAdmin} loading={offices.isLoading} error={offices.isError}
              onRetry={() => { void offices.refetch(); }} />
            <div className={cn("grid gap-3",editingTask?"sm:grid-cols-3":"sm:grid-cols-2")}>
                {editingTask && <div className="space-y-1.5">
                  <Label htmlFor="task-status">{tr("Stato")}</Label>
                  <OfficeSelect id="task-status" label={tr("Stato")} disabled={isTaskBlockedStatus(editingTask.status, taskStatuses)}
                    value={formStatus} onValueChange={setFormStatus} options={taskStatuses.map(v => ({ value: v.value, label: tr(v.label) }))} />
                </div>}
              <div className="space-y-1.5">
                <Label htmlFor="task-priority">{tr("Priorità")}</Label>
                <OfficeSelect id="task-priority" label={tr("Priorità")} value={formPriority} onValueChange={setFormPriority}
                  options={Object.entries(PRIORITY_CONFIG).map(([value, config]) => ({ value, label: tr(config.label) }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="task-due">{tr("Scadenza")}</Label>
                <Input id="task-due" type="date" value={formDueDate} onChange={e => setFormDueDate(e.target.value)} />
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-1">
              {[0, 1, 7].map(offset => {
                const due = format(addDays(new Date(), offset), "yyyy-MM-dd");
                return <Button key={offset} type="button" className="h-7 rounded-full px-3 text-xs" aria-pressed={formDueDate === due}
                  variant={formDueDate === due ? "default" : "outline"} onClick={() => setFormDueDate(formDueDate === due ? "" : due)}>
                  {offset === 0 ? tr("Oggi") : offset === 1 ? tr("Domani") : format(addDays(new Date(), 7), "EEE d MMM", { locale: dateFnsCampo() })}
                </Button>;
              })}
            </div>
            </fieldset>
            {editingTask && <div ref={setSummaryTarget} />}
            <fieldset disabled={readOnlyDialog || mutationBusy} className="min-w-0 space-y-3">
            <details open={!editingTask} className="rounded-xl border p-3" onInvalidCapture={e => { e.currentTarget.open = true; }}>
              <summary className="cursor-pointer text-sm font-medium">{tr("Pianificazione")}</summary>
              <div className="mt-3">
              {companyId&&dialogOpen&&<Suspense fallback={null}><TaskContext key={editingTask?.id??"new"} company={companyId} taskId={editingTask?.id} patch={extra} change={setExtra} due={formDueDate}/></Suspense>}
              </div>
            </details>
            <details open={!editingTask && !!(internal || formOrder || formCollegamento)} className="rounded-xl border bg-muted/20 p-3">
            <summary className="cursor-pointer text-sm font-medium">{tr("Collegamenti e organizzazione")}
              {formCollegamento && <span className="ml-2 break-words text-primary">{formCollegamento.etichetta}</span>}
            </summary>
            <section className="mt-3 grid gap-3 sm:grid-cols-2" aria-label={tr("Collegamenti e organizzazione")}>
              {companyId && dialogOpen && <Suspense fallback={null}><TaskLinks key={editingTask?.id??"new"} company={companyId} taskId={editingTask?.id} patch={extra} change={setExtra}/></Suspense>}
              {isAdmin && companyId && user && !formOrder && dialogOpen && <Suspense fallback={null}><ProjectPicker companyId={companyId} userId={user.id} taskId={editingTask?.id} value={internal} onChange={setInternal}/></Suspense>}
              {canViewOrders && <div className="sm:col-span-2">
                <TaskOrderLink companyId={companyId} value={formOrder} fixed={!!editingTask?.order_id}
                  disabled={!canLinkOrder} onChange={order => { setFormOrder(order); if (order && formCategory === "altro") setFormCategory("ordini"); }} />
                {isAdmin && editingTask?.order_id && editingTask.activity_scope==="ufficio" && !readOnlyDialog &&
                  <details key={editingTask.id} className="mt-2 text-xs">
                    <summary className="cursor-pointer text-primary">Sposta in un’altra commessa</summary>
                    <p className="my-2 text-muted-foreground">Solo per attività autonome senza dipendenze o documenti. Salva prima eventuali modifiche.</p>
                    <TaskOrderLink companyId={companyId} value={moveTo} disabled={dirty} onChange={setMoveTo}/>
                    <Button type="button" className="mt-2" size="sm" variant="outline" disabled={dirty||!moveTo||moveTo===editingTask.order_id}
                      onClick={()=>{
                        if(!taskSaveRef.current && window.confirm("Spostare subito l’attività nella commessa selezionata?")){
                          taskSaveRef.current=true;
                          moveTask.mutate();
                        }
                      }}>Conferma spostamento</Button>
                  </details>}
              </div>}
            {/* Senza questo campo l'attività nasceva slegata: non si vedeva né
                nella scheda del cliente né in quella dell'opportunità. */}
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="task-link">{tr("Cliente / Opportunità")}</Label>

              <CollegaAttivitaPicker id="task-link" companyId={companyId} valore={formCollegamento} allowContacts={isAdmin || canViewMarketingContacts} allowOpportunities={isAdmin || canViewMarketingOpportunities} onChange={setFormCollegamento} />
              {formCollegamento?.tipo === "opportunita" && canViewMarketingOpportunities && (
                <Link to={linkOpportunita(crmBase, formCollegamento.id)} onClick={() => setDialogOpen(false)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  <ExternalLink className="h-3 w-3" />
                  {tr("Apri l'opportunità")}
                </Link>
              )}
              {formCollegamento?.tipo === "contatto" && canViewMarketingContacts && (
                <Link to={linkContatto(crmBase, formCollegamento.id)} onClick={() => setDialogOpen(false)} className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
                  <ExternalLink className="h-3 w-3" />
                  {tr("Apri il contatto")}
                </Link>
              )}
            </div>
              <div className="contents">
                <div className="space-y-1.5">
                  <Label htmlFor="task-category">{tr("Categoria")}</Label>
                  <OfficeSelect id="task-category" label={tr("Categoria")} value={formCategory} onValueChange={setFormCategory}
                    options={CATEGORY_OPTIONS.map(c => ({ value: c.value, label: tr(c.label) }))} />
                </div>

              </div>
              {companyId && !platform && <TaskCorrelationPicker company={companyId} taskId={editingTask?.id}
                patch={related} onChange={setRelated} disabled={readOnlyDialog || mutationBusy} />}
            </section>
            </details>
          </fieldset>
          </form>
          {editingTask && dialogOpen && !readOnlyDialog && companyId && <Suspense fallback={null}>
            <TaskMore key={editingTask.id} task={editingTask} companyId={companyId}/>
          </Suspense>}
          </div>

          {editingTask&&companyId&&dialogOpen&&<Suspense fallback={<TabFallback/>}><TaskDiscussion
            changeLog={!readOnlyDialog && <TaskChangeLog task={editingTask} companyId={companyId} statusOptions={taskStatuses}/>}
            summary={{target:summaryTarget, base:taskBase, reveal:()=>setCollaboration(true)}} completed={isTaskDoneStatus(editingTask.status,taskStatuses)} orderId={editingTask.order_id} estimate={extra.estimated_hours??editingTask.estimated_hours} disabled={!!editingTask.completed_at||isTaskDoneStatus(editingTask.status,taskStatuses)||isTaskBlockedStatus(editingTask.status,taskStatuses)} key={editingTask.id} id={editingTask.id} company={companyId} title={editingTask.title} assignee={editingTask.assigned_to} name={getAssigneeName(editingTask)||"assegnatario"} readOnly={readOnlyDialog} commentsReadOnly={external ? !!solaLettura : readOnlyDialog}/></Suspense>}
          </div>
          <DialogFooter className="gap-2">
            {editingTask?.updated_at && isAdmin && !readOnlyDialog &&
              <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={mutationBusy}
                onClick={() => {
                  if (!taskSaveRef.current && window.confirm(tr("Eliminare l’attività?")+" "+editingTask.title)) {
                    taskSaveRef.current=true;
                    removeTask.mutate();
                  }
                }}>{tr("Elimina")}</Button>}
            <Button type="button" variant="outline" disabled={mutationBusy} onClick={() => setDialogOpen(false)}>{readOnlyDialog ? tr("Chiudi") : tr("Annulla")}</Button>
            {editingTask && ricorda && seesTeamTasks && <Button asChild variant="outline" className="gap-1 text-xs max-sm:hidden"><Link to={`${regia}&attivita=${encodeURIComponent(editingTask.id)}`} onClick={() => { ricorda(editingTask.id); setDialogOpen(false); }}><ExternalLink className="h-3 w-3" />{tr("Apri {nome}", { nome: tr("Attività del team") })}</Link></Button>}
            {!readOnlyDialog && <Button type="submit" aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl / ⌘ + Invio" form="attivita-modulo" disabled={!formTitle.trim() || mutationBusy || (!editingTask && (offices.isLoading || offices.isError))}>
              {(createTask.isPending || updateTask.isPending) && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
              {editingTask ? tr("Salva modifiche") : tr("Crea attività")}
            </Button>}
          </DialogFooter>
      </TaskWorkspaceDialog>
  );
  return { dialog, openCreate, openEdit, mutationBusy, createTask, updateTask, setCollaboration,
    setFormDueDate, setFormTitle, setFormNotes, setFormOrder, setFormCategory, setInternal,
    setFormAssignedTo, setFormPriority, taskSaveRef, defaultAssignee, copyTaskLink };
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


  const { data: allTasks = [], isLoading, isError, error, refetch } = useDashboardTasks();
  const observedStatuses = useMemo(() => [...new Set(allTasks.map(t => t.status))], [allTasks]);
  const { statuses: taskStatuses } = useTaskStatuses(companyId, observedStatuses);
  const today = startOfDay(new Date());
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
    if (ordering === "due") result.sort((a,b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
    if (ordering === "order") result.sort((a,b) => (a.order?.order_code || "￿").localeCompare(b.order?.order_code || "￿", "it", {numeric:true}));
    return result;
  }, [priorityTasks, filter, today, searchQuery, calendarDate, taskStatuses, ordering]);
  const filterTotal = searchQuery.trim() || priorityFilter !== "all" ? filterDashboardTasks(tasksDiChi,filter,today,"",calendarDate,taskStatuses).length : filteredTasks.length;
  const selectedOffice = availableOffices.find(o => o.id === areaView);
  const scopeName = selectedOffice?.nome ?? (areaView === "direct" ? tr("Assegnate a me") :
    areaView === "personal" ? tr("Senza area") : areaView === "all" ? tr("Mie e delle mie aree") : tr("Area non disponibile"));
  const stats = useMemo(() => dashboardTaskStats(priorityTasks, today, taskStatuses), [priorityTasks, today, taskStatuses]);
  const filterKey = JSON.stringify([companyId, user?.id, role, isAdmin, solaLettura, seesTeamTasks,
    loadingAccess, vista, areaView, priorityFilter, ordering, filter, searchQuery, calendarDate]);
  const [pagination, setPagination] = useState({ key: filterKey, page: initial?.page ?? 1 });
  if (pagination.key !== filterKey) setPagination({ key: filterKey, page: 1 });
  const page = pagination.key === filterKey ? pagination.page : 1;
  const setPage = (next: number) => setPagination({ key: filterKey, page: next });
  const pageCount = Math.max(1, Math.ceil(filteredTasks.length / 20));
  const currentPage = Math.min(page, pageCount);
  const visibleTasks = filteredTasks.slice((currentPage - 1) * 20, currentPage * 20);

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

  // ── Grouping ──
  const groupedTasks = useMemo(() => {
    if (groupBy === "none") return null;
    const groups = new Map<string, any[]>();
    for (const t of visibleTasks) {
      let key: string;
      if (groupBy === "priority") key = PRIORITY_CONFIG[t.priority ?? "normale"]?.label ?? "Normale";
      else if (groupBy === "category") key = CATEGORY_OPTIONS.find(c => c.value === t.category)?.label ?? "Altro";
      else if (groupBy === "order") key=t.order?.order_code||"Senza commessa";
      else if (groupBy === "status") key=getTaskStatusDefinition(t.status,taskStatuses).label;
      else if (groupBy === "assignee") key=[t.assignee?.first_name,t.assignee?.last_name].filter(Boolean).join(" ")||"Da assegnare";
      else key = dashboardTaskDateGroup(t, today, taskStatuses);
      const arr = groups.get(key) ?? [];
      arr.push(t);
      groups.set(key, arr);
    }
    return groups;
  }, [visibleTasks, groupBy, today, taskStatuses]);

  // Una modifica del perimetro invalida l’intera selezione, anche tornando indietro.
  const expanded = groupedTasks
    ? Array.from(groupedTasks).flatMap(([key, rows]) => collapsedGroups.has(key) ? [] : rows)
    : visibleTasks;
  const selectable: DashboardTask[] = loadingAccess || isLoading || isError || solaLettura || !companyId || !user
    ? [] : expanded.filter(t => !isTaskBlockedStatus(t.status, taskStatuses) && (isAdmin || t.assigned_to === user.id));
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
  const bulkUpdateStatus = useMutation({
    mutationFn: async ({ ids, status }: { ids: string[]; status: string }) => {
      checkSelection(ids);
      const updates = buildTaskStatusUpdate(status, taskStatuses);
      let q = supabase.from("tasks").update(updates).in("id", ids).eq("company_id", companyId!);
      if (!isAdmin) q = q.eq("assigned_to", user!.id);

      const { data, error } = await q.select("id");
      if (error) throw error;
      if (data?.length !== new Set(ids).size) throw new Error(tr("Alcune attività non sono più modificabili. Aggiorna la lista prima di riprovare."));
    },
    onSuccess: async (_, { ids, status }) => {
      const label = getTaskStatusLabel(status, taskStatuses);
      toast.success(tr("{n} attività → {stato}", { n: ids.length, stato: tr(label) }));
      setSelectedIds(new Set());
      await invalidate();
    },
    onError: (err: any) => { toast.error(tr("Errore: {messaggio}", { messaggio: err.message ?? tr("Riprovare") })); void invalidate(); },
  });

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

  const postponeMutation = useMutation({
    mutationFn: async ({ id, newDate, version }: { id: string; newDate: string; version?: string }) => {
      checkWrite();
      let q = supabase.from("tasks").update({ due_date: newDate }).eq("id", id).eq("company_id", companyId!);
      if (!isAdmin) q = q.eq("assigned_to", user!.id);

      if (version) q = q.eq("updated_at", version);
      const { error } = await q.select("id").single();
      if (error) throw error;
    },
    onSuccess: async () => { toast.success(tr("Scadenza aggiornata")); await invalidate(); },
    onError: (err: any) => { toast.error(tr("Errore: {messaggio}", { messaggio: err.message ?? tr("Riprovare") })); void invalidate(); },
  });

  const { dialog, openCreate, openEdit, mutationBusy, createTask, updateTask, setCollaboration,
    setFormDueDate, setFormTitle, setFormNotes, setFormOrder, setFormCategory, setInternal,
    setFormAssignedTo, setFormPriority, taskSaveRef, defaultAssignee, copyTaskLink } = useTaskEditor({
      filteredTasks, taskStatuses, ricorda,
      busy: deleteTask.isPending || bulkUpdateStatus.isPending || bulkDelete.isPending || postponeMutation.isPending,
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
    updateTask.mutate({ id: t.id, version: t.updated_at, ...buildTaskStatusUpdate(next.value, taskStatuses) });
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

  const showDefaultSections = ordering === "priority" && filter === "tutte" && groupBy === "none" && !calendarDate && visibleTasks.length > 0;
  const defaultGroups = ["Scadute", "Oggi", "Prossimi 7 giorni", "Più avanti", "Senza data", "In attesa", "Completate"].map(label => ({ label, tasks: visibleTasks.filter(t => dashboardTaskDateGroup(t, today, taskStatuses) === label) })).filter(group => group.tasks.length > 0);

  const hasSelection = selectedIds.size > 0;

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
  const renderTask=(t:DashboardTask)=><TaskBranch key={t.id} company={companyId??""} scope={JSON.stringify([user?.id,role,seesTeamTasks,solaLettura])} row={signals.get(t.id)}>{renderRow(t)}</TaskBranch>;
  const renderRow = (t: any) => {
    const indicators=<TaskSignals row={signals.get(t.id)} open={()=>{openEdit(t);setCollaboration(true)}}/>;
    const cfg = PRIORITY_CONFIG[t.priority ?? "normale"] ?? PRIORITY_CONFIG.normale;
    const definition = getTaskStatusDefinition(t.status, taskStatuses);
    const stCfg = { label: definition.label, className: TASK_STATUS_TONE_CLASSES[definition.tone].badge };
    const blocked = isTaskBlockedStatus(t.status, taskStatuses);
    const nextStatus = getNextTaskStatusForQuickAction(t.status, taskStatuses);
    const scaduta = t.due_date && !isTaskDoneStatus(t.status, taskStatuses) && !blocked && isBefore(parseISO(t.due_date.slice(0, 10)), today) && !isToday(parseISO(t.due_date.slice(0, 10)));
    const isDone = isTaskDoneStatus(t.status, taskStatuses);
    const catLabel = CATEGORY_OPTIONS.find(c => c.value === t.category)?.label;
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
    if (compact && !isMobile) {
      // Vista compatta — riga singola
      return (
        <div key={t.id} className={`group flex items-center gap-1.5 sm:gap-3 rounded-lg border border-border/70 px-2 sm:px-3 py-2 transition-all text-sm ${isDone ? "opacity-50 bg-muted/30" : ""} ${scaduta ? "border-red-200 bg-red-50/20" : ""} ${isSelected ? "ring-2 ring-primary/40 bg-primary/5" : "hover:bg-muted/30"}`}>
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
              className={`shrink-0 transition-colors ${isDone ? "text-green-500" : canManage ? "text-muted-foreground/30 hover:text-green-500" : "text-muted-foreground/20"}`}
              aria-label={`${isDone ? tr("Attività completata") : blocked ? tr("Attività in attesa") : tr("Passa a {stato}", { stato: tr(nextStatus.label) })}: ${t.title}`}
              title={isDone ? tr("Completata") : blocked ? tr("In attesa dell’attività precedente") : canManage ? tr("Passa a {stato}", { stato: tr(nextStatus.label) }) : tr("Attività in sola lettura")}
            >
              {isDone ? <CheckCircle className="h-4 w-4" /> : <Circle className="h-4 w-4" />}
            </button>
          )}
          <div className="flex min-w-0 flex-1 items-baseline gap-2">
          {/* Title */}
          <button draggable={!!calendarDrag && canManage && !isDone && !blocked && (isAdmin || !t.ufficio_id || t.created_by === user?.id)}
            onDragStart={event => {
              if (!calendarDrag || !event.currentTarget.draggable) return;
              event.dataTransfer.setData("application/x-eic-task", "date");
              event.dataTransfer.effectAllowed = "move";
              calendarDrag.current = newDate => {
                if (newDate !== t.due_date) postponeMutation.mutate({id:t.id,version:t.updated_at,newDate});
              };
            }}
            onDragEnd={() => { if (calendarDrag) calendarDrag.current = null; }}
            ref={initial?.id === t.id ? ritornoRef : undefined} type="button" dir="auto" className={`min-w-0 flex-1 break-words py-1 text-left ${isDone ? "line-through text-muted-foreground" : ""}`} onClick={() => openEdit(t)}>{t.title}</button>
          {collegata && (hrefCollegata ? (
            <Link to={hrefCollegata} onClick={e => { e.stopPropagation(); ricorda(t.id); }}
              className="max-w-[52%] truncate text-xs font-medium text-primary hover:underline" title={collegata.testo}>
              {collegata.testo}
            </Link>
          ) : <span className="max-w-[52%] truncate text-xs text-muted-foreground" title={collegata.testo}>{collegata.testo}</span>)}
          </div>
          {indicators}
          {columns.order&&<span style={{width:columns.width}} className="hidden min-w-0 truncate text-xs text-muted-foreground lg:block" title={t.order?.order_code}>{t.order?.order_code || (t.order_id ? tr("Commessa") : "—")}</span>}
          {columns.status&&<span className={cn("hidden w-24 rounded-md border py-1 text-center text-xs sm:block",stCfg.className)}>{tr(stCfg.label)}</span>}
          {columns.priority&&<span className="hidden w-16 text-xs text-muted-foreground md:block">{tr(cfg.label)}</span>}
          {/* Assignee avatar */}
          {t.assigned_to === user?.id && !t.ufficio_id && <span className="text-xs text-muted-foreground">{tr("Io")}</span>}
          {assigneeName && (
            <span className="text-[10px] text-violet-600 dark:text-violet-400 bg-violet-50 dark:bg-violet-900/20 px-1.5 py-0.5 rounded-full shrink-0 font-medium">{assigneeName.split(" ").map((n: string) => n[0]).join("")}</span>
          )}
          {/* Priority dot */}
          <div className={`w-2 h-2 rounded-full shrink-0 ${cfg.dotClass}`} title={tr(cfg.label)} />
          {/* Due date */}
          {t.ufficio_id && <span className="text-xs" onClick={e => e.stopPropagation()}>
              <span>{(offices.data ?? []).find(o => o.id === t.ufficio_id)?.nome ?? tr("Area")} · {t.assignee ? [t.assignee.first_name,t.assignee.last_name].filter(Boolean).join(" ") : tr("Da prendere in carico")}</span>
              {!solaLettura && !isDone && (!t.assigned_to || t.assigned_to === user?.id) &&
                <Button variant="outline" size="sm" disabled={claimingTaskId !== null} onClick={() => void claimAreaTask(t.id, !!t.assigned_to)}>{t.assigned_to ? tr("Rilascia all’area") : tr("Me ne occupo io")}</Button>}
            </span>}
            {t.due_date && (
            <span className={`text-[10px] shrink-0 ${scaduta ? "text-red-500 font-semibold" : isToday(parseISO(t.due_date.slice(0, 10))) ? "text-amber-600" : "text-muted-foreground"}`}>
              {isToday(parseISO(t.due_date.slice(0, 10))) ? tr("Oggi") : format(parseISO(t.due_date.slice(0, 10)), t.due_date.slice(0,4) === String(today.getFullYear()) ? "d MMM" : "d MMM yyyy", { locale: dateFnsCampo() })}
              {delay && <span className="block text-xs">{delay}</span>}
            </span>
          )}
          {/* Posticipa +7gg — visibile subito sulle scadute */}
          {scaduta && canManage && (
            <button
              onClick={(e) => { e.stopPropagation(); postponeMutation.mutate({ id: t.id, version: t.updated_at, newDate: format(addDays(new Date(), 7), "yyyy-MM-dd") }); }}
              className="p-1 -m-0.5 text-amber-500 hover:text-amber-600 shrink-0 transition-colors"
              title={tr("Posticipa di 7 giorni")}
              aria-label={tr("Posticipa di 7 giorni")}
            >
              <CalendarClock className="h-3.5 w-3.5" />
            </button>
          )}
          {/* Quick actions: visibili sempre su mobile (no hover), opacity transition solo su md+ */}
          {canManage && (
            <div className="flex items-center gap-0.5 md:opacity-0 md:group-hover:opacity-100 md:transition-opacity">
              <button onClick={() => openEdit(t)} className="p-1 -m-0.5 text-muted-foreground hover:text-foreground" title={tr("Modifica")} aria-label={tr("Modifica attività")}>
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button onClick={() => setTaskToDelete({ id: t.id, updated_at: t.updated_at })} className="p-1 -m-0.5 text-muted-foreground hover:text-red-500" title={tr("Elimina")} aria-label={tr("Elimina attività")}>
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      );
    }

    // Vista normale — card
    return (
      <div key={t.id} className={`group flex items-start gap-2.5 rounded-lg border bg-card px-3 py-2 transition-all hover:shadow-sm hover:border-primary/20 ${isDone ? "opacity-50" : ""} ${scaduta ? "sm:border-red-200 sm:dark:border-red-900/30 sm:bg-red-50/30 sm:dark:bg-red-950/10" : ""} ${isSelected ? "ring-2 ring-primary/40 bg-primary/5" : ""}`}>
        {/* Un solo controllo a sinistra: checkbox in modalità selezione,
            altrimenti il cerchio "completa" (gesto to-do naturale). Niente più
            cerchio + quadrato impilati. */}
        <div className="mt-0.5 shrink-0">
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
              className={`inline-flex size-11 -m-3 items-center justify-center transition-colors ${isDone ? "text-green-500" : canManage ? "text-muted-foreground/30 hover:text-green-500" : "text-muted-foreground/20"}`}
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
          <button ref={initial?.id === t.id ? ritornoRef : undefined} type="button" dir="auto" onClick={() => openEdit(t)} className={`w-full text-left font-medium text-[13px] leading-snug line-clamp-2 ${isDone ? "line-through text-muted-foreground" : ""}`}>{t.title}</button>
          {indicators}
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <Badge variant="outline" className={cn("text-xs px-1.5 py-0", stCfg.className)}>{tr(stCfg.label)}</Badge>
            <span className="inline-flex items-center gap-1"><span className={cn("h-2 w-2 rounded-full",cfg.dotClass)} />{tr(cfg.label)}</span>
            {t.ufficio_id && <span className="text-xs" onClick={e => e.stopPropagation()}>
              <span>{(offices.data ?? []).find(o => o.id === t.ufficio_id)?.nome ?? tr("Area")} · {t.assignee ? [t.assignee.first_name,t.assignee.last_name].filter(Boolean).join(" ") : tr("Da prendere in carico")}</span>
              {!solaLettura && !isDone && (!t.assigned_to || t.assigned_to === user?.id) &&
                <Button variant="outline" size="sm" disabled={claimingTaskId !== null} onClick={() => void claimAreaTask(t.id, !!t.assigned_to)}>{t.assigned_to ? tr("Rilascia all’area") : tr("Me ne occupo io")}</Button>}
            </span>}
            {t.due_date && (
              <span className={`shrink-0 ${scaduta ? "text-red-500 font-semibold" : isDone ? "" : isToday(parseISO(t.due_date.slice(0, 10))) ? "text-amber-600 font-medium" : ""}`}>
                {isToday(parseISO(t.due_date.slice(0, 10))) ? tr("Oggi") : format(parseISO(t.due_date.slice(0, 10)), t.due_date.slice(0, 4) === String(today.getFullYear()) ? "d MMM" : "d MMM yyyy", { locale: dateFnsCampo() })}
              </span>
            )}
            {t.assigned_to === user?.id && !t.ufficio_id && <span>{tr("Io")}</span>}
            {delay && <span className="font-medium text-destructive">{delay}</span>}
            {catLabel && <span className="flex min-w-0 items-center gap-1"><Tag className="w-3 h-3 shrink-0" /><span className="truncate">{tr(catLabel)}</span></span>}
            {assigneeName && <span className="flex shrink-0 items-center gap-1 text-violet-600 dark:text-violet-400 font-medium"><Users className="w-3 h-3" />{assigneeName}</span>}
            {/* Telefono: il codice commessa non si ripete se è già nel titolo. */}
            {t.order?.order_code && (!platform && canViewOrders && t.order_id ? <Link to={`/azienda/ordini/${t.order_id}`} onClick={(e) => { e.stopPropagation(); ricorda(t.id); }} className={cn("flex shrink-0 items-center gap-1 hover:text-foreground transition-colors", t.title.includes(t.order.order_code) && "max-sm:hidden")}><ExternalLink className="w-3 h-3" />{t.order.order_code}</Link> : <span>{t.order.order_code}</span>)}
            {collegata && (hrefCollegata ? (
              <Link
                to={hrefCollegata}
                onClick={(e) => { e.stopPropagation(); ricorda(t.id); }}
                className="flex min-w-0 items-center gap-1 text-foreground/70 hover:text-foreground hover:underline transition-colors"
                title={collegata.icona === "opportunita" ? tr("Apri l'opportunità collegata") : tr("Apri il contatto collegato")}
              >
                {collegata.icona === "opportunita" ? <Target className="w-3 h-3 shrink-0" /> : <UserIcon className="w-3 h-3 shrink-0" />}
                <span className="truncate">{collegata.testo}</span>
              </Link>
            ) : (
              <span className="flex min-w-0 items-center gap-1 text-foreground/70" title={collegata.icona === "opportunita" ? tr("Opportunità collegata") : tr("Cliente collegato")}>
                {collegata.icona === "opportunita" ? <Target className="w-3 h-3 shrink-0" /> : <UserIcon className="w-3 h-3 shrink-0" />}
                <span className="truncate">{collegata.testo}</span>
              </span>
            ))}
          </div>
        </div>

        {/* Actions */}
        {canManage && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 md:h-7 md:w-7 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 md:data-[state=open]:opacity-100 md:transition-opacity" aria-label={tr("Azioni attività")}><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuItem onSelect={() => { openEdit(t); setCollaboration(true); }}>
              <MessageSquare className="me-2 size-4" />{tr("Messaggi")}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void copyTaskLink(t.id)}>
              <Link2 className="me-2 size-4" />{tr("Copia link")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {/* Mobile: «Modifica» è il tocco sulla card e «Segna come fatta» il cerchio. */}
            {!isMobile && <DropdownMenuItem onClick={() => openEdit(t)}><Pencil className="h-3.5 w-3.5 mr-2" />{tr("Modifica")}</DropdownMenuItem>}
            {!isDone && !blocked && !isMobile && <DropdownMenuItem onClick={() => markDone(t)}><CheckCircle2 className="h-3.5 w-3.5 mr-2" />{tr("Passa a {stato}", { stato: tr(nextStatus.label) })}</DropdownMenuItem>}
            {canManage && !isDone && !blocked && (isAdmin || !t.ufficio_id || t.created_by === user?.id) &&
              <DropdownMenuItem onClick={() => postponeMutation.mutate({id:t.id,version:t.updated_at,newDate:format(addDays(today,1),"yyyy-MM-dd")})}>
                <CalendarClock className="me-2 size-4"/>{tr("Scadenza")} · {tr("Domani")}
              </DropdownMenuItem>}
            {scaduta && <DropdownMenuItem onClick={() => postponeMutation.mutate({ id: t.id, version: t.updated_at, newDate: format(addDays(new Date(), 7), "yyyy-MM-dd") })}><CalendarClock className="h-3.5 w-3.5 mr-2" />{tr("Posticipa +7 giorni")}</DropdownMenuItem>}
            {t.status === "da_fare" && <DropdownMenuItem onClick={() => updateTask.mutate({ id: t.id, version: t.updated_at, status: "in_corso" })}><PlayCircle className="h-3.5 w-3.5 mr-2" />{tr("Inizia (In corso)")}</DropdownMenuItem>}
            {(!isMobile || scaduta || t.status === "da_fare") && <DropdownMenuSeparator />}
            <DropdownMenuItem className="text-red-600" onClick={() => setTaskToDelete({ id: t.id, updated_at: t.updated_at })}><Trash2 className="h-3.5 w-3.5 mr-2" />{tr("Elimina")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>
    );
  };

  // Render grouped section
  const renderGroup = (key: string, tasks: any[]) => {
    const isCollapsed = collapsedGroups.has(key);
    return (
      <div key={key} className="space-y-1.5">
        <button aria-expanded={!isCollapsed} onClick={() => toggleGroup(key)} className="flex items-center gap-2 w-full text-left py-1 hover:bg-muted/30 rounded px-1 -mx-1">
          <ChevronRight className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${isCollapsed ? "" : "rotate-90"}`} />
          <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{tr(key)}</span>
          <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{tasks.length}</Badge>
        </button>
        {!isCollapsed && <div className={compact ? "space-y-1" : "space-y-2"}>{tasks.map(renderTask)}</div>}
      </div>
    );
  };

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
          planDrop={solaLettura||mutationBusy?undefined:(row,target,value)=>{
            openEdit(row);
            if(target==="day")setFormDueDate(value);
            if(isAdmin&&target==="person"&&!row.ufficio_id)setFormAssignedTo(value);
            if(isAdmin&&target==="order"&&canLinkOrder){setFormOrder(value);setInternal("");setFormCategory("ordini")}
          }}
          substitute={isAdmin&&!solaLettura&&!mutationBusy?(row,owner)=>{openEdit(row);setFormAssignedTo(owner)}:undefined}
          open={openEdit} create={(id,who,title,date,notes)=>{openCreate(date);if(title)setFormTitle(title);if(notes)setFormNotes(notes);if(isAdmin&&who)setFormAssignedTo(who);if(id.startsWith("internal:"))setInternal(id.slice(9));else if(id){setFormOrder(id);setFormCategory("ordini");}}}
          move={(row,value,defs)=>updateTask.mutate({id:row.id,version:row.updated_at,...buildTaskStatusUpdate(value,defs)})}/>
      </Suspense> : <Card data-testid="dashboard-task-manager" role="region" aria-label={tr("Gestione delle attività")}>
        <CardHeader className="p-3 sm:p-4 sm:pb-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <h2 className="flex items-center gap-2 text-base font-semibold shrink-0 max-md:text-[15px]">
                <ClipboardCheck className="h-4 w-4 text-primary" /><span className="max-sm:hidden">{tr("Le mie attività")}</span>
                {/* Telefono: titolo corto, così «+ Nuova» resta sulla stessa riga. */}
                <span className="sm:hidden">{tr("Attività")}</span>
                {!calendarDate && stats.total > 0 && <Badge variant="secondary" className="text-xs">{stats.total}</Badge>}
              </h2>
              {calendarDate && (
                <button
                  onClick={() => { onCalendarDateClear?.(); }}
                  className="tap-compact inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-primary/10 text-primary text-xs font-medium hover:bg-primary/20 transition-colors"
                  title={tr("Rimuovi filtro data")}
                >
                  <CalendarDays className="h-3 w-3" />
                  {format(parseISO(calendarDate), calendarDate.slice(0, 4) === String(today.getFullYear()) ? "d MMM" : "d MMM yyyy", { locale: dateFnsCampo() })}
                  <X className="h-3 w-3 opacity-60" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {window.location.pathname.includes("/attivita")&&<TaskCommands rows={allTasks} open={openEdit} describe={r=>[getAssigneeName(r),r.order?.order_code].filter(Boolean).join(" · ")} create={solaLettura||mutationBusy?undefined:text=>{const parsed=quickIntent(text,format(today,"yyyy-MM-dd"));openCreate(parsed.due||undefined);setFormTitle(parsed.title);setFormPriority(parsed.priority)}}/>}
              <button
                onClick={() => {
                  const active = filteredTasks.filter(row => !isTaskDoneStatus(row.status, taskStatuses));
                  const urgent = active.filter(row => row.priority === "urgente").length;
                  const overdue = active.filter(row => row.due_date && row.due_date.slice(0,10) < format(today,"yyyy-MM-dd")).length;
                  const undated = active.filter(row => !row.due_date).length;
                  const draft = `Nella selezione ho ${active.length} attività aperte, di cui ${overdue} scadute, ${urgent} urgenti e ${undated} senza data. Le categorie possono sovrapporsi. Proponi tre passi per organizzare oggi, evidenzia cosa verificare prima di delegare e quali scadenze rivedere. Solo suggerimenti, senza eseguire azioni.`;
                  window.dispatchEvent(new CustomEvent("silvio:open-chat", { detail: { draft } }));
                }}
                className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md border text-xs font-medium bg-orange-50 text-orange-700 border-orange-200 hover:bg-orange-100 transition-colors dark:bg-orange-950/20 dark:text-orange-300 dark:border-orange-900/40"
                title={tr("Chiedi a Silvio come prioritizzare")}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {/* A 768px la colonna è di 320px: solo l'icona, se no «Nuova» va a capo. */}
                <span className="hidden sm:inline md:hidden lg:inline">Silvio</span>
              </button>
              {/* Desktop: «Nuova» apre la scheda completa. Mobile: apre la riga
                  di aggiunta veloce (titolo e invio). Silvio ha già il bottone
                  centrale in basso. */}
              <Button size="sm" className={cn(BOTTONE_NUOVO, "hidden sm:inline-flex")} disabled={solaLettura || mutationBusy} title={creaTitle} onClick={() => openCreate(calendarDate || undefined)}>
                <Plus className="h-3.5 w-3.5" /><span className="hidden sm:inline">{tr("Nuova")}</span>
              </Button>
              <Button size="sm" className={cn(BOTTONE_NUOVO, "tap-compact sm:hidden")} disabled={solaLettura} title={creaTitle} onClick={apriAggiunta}>
                <Plus className="h-4 w-4" />{tr("Nuova")}
              </Button>
            </div>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{format(today, "d MMM yyyy", {locale:dateFnsCampo()})} · {scopeName}</span>
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <select aria-label={tr("Filtro priorità")} value={priorityFilter}
                onChange={e => setPriorityFilter(e.target.value)}
                className={cn("min-h-9 max-w-full rounded-md border bg-background px-2 text-foreground", priorityFilter !== "all" && "border-primary/40 bg-primary/5 text-primary")}>
                <option value="all">{tr("Priorità")} · {tr("Tutte")}</option>
                {Object.entries(PRIORITY_CONFIG).map(([key, cfg]) => <option key={key} value={key}>{tr(cfg.label)}</option>)}
              </select>
            <select className="min-h-9 max-w-full rounded-md border bg-background px-2 text-foreground" aria-label={tr("Ordine attività")} value={ordering} onChange={e => setOrdering(e.target.value)}>
              <option value="priority">{tr("Ritardo e priorità")}</option>
              <option value="due">{tr("Scadenza")}</option>
              <option value="order">{tr("Commessa")}</option>
            </select>
            </div>
          </div>
          {(searchQuery.trim() || priorityFilter !== "all" || areaView !== "all" || calendarDate || filter !== "tutte") && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span role="status" className="tabular-nums text-muted-foreground">{tr("{n} risultati su {totale}", {n:filteredTasks.length, totale:filterTotal})}</span>
              <button type="button" className="min-h-8 font-medium text-primary hover:underline" onClick={resetList}>{tr("Azzera filtri")}</button>
            </div>
          )}
          {/* «Di chi» sta nella riga della ricerca, in una tendina: le pillole,
              una per persona, diventavano una riga da scorrere di lato che
              col mouse non si scorre (a 1024px si leggeva «M. B»). Su mobile
              la scelta sta nel pannello «Filtri». */}
          {/* Filtri stato — "quando". Da tablet vanno a capo invece di
              scorrere di lato: col mouse l'ultima pillola restava tagliata. */}
          <div className="flex items-center gap-1.5 mt-2 overflow-x-auto pb-1 -mx-0.5 px-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap sm:gap-1 sm:overflow-visible">
            {([
              { key: "tutte", label: "Aperte", count: stats.total },
              { key: "oggi", label: "Oggi", count: stats.today },
              { key: "scadute", label: "Scadute", count: stats.overdue },
              { key: "revisione", label: "In revisione", count: filterDashboardTasks(priorityTasks,"revisione",today,"",null,taskStatuses).length },
              { key: "attesa", label: "In attesa", count: priorityTasks.filter(t => isTaskBlockedStatus(t.status,taskStatuses)).length },
              { key: "settimana", label: "7 giorni", count: stats.week },
              { key: "senza-data", label: "Senza data", count: stats.undated },
              { key: "completate", label: "Completate", count: stats.completed },
            ] as const).map(f => (
              <button key={f.key} aria-pressed={!calendarDate && filter === f.key} onClick={() => { onCalendarDateClear?.(); setFilter(f.key); setSelectedIds(new Set()); }}
                className={`tap-compact inline-flex shrink-0 items-center gap-1 h-8 md:h-7 px-3 sm:px-2.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors active:scale-95 ${!calendarDate && filter === f.key ? "border border-primary/25 bg-primary/10 text-primary" : "border border-transparent bg-muted/60 text-muted-foreground hover:bg-muted"}`}>
                {tr(f.label)}
                {/* Il totale da tablet è già accanto al titolo: su «Tutte» era un doppione. */}
                {f.count != null && f.count > 0 && <span className={`text-[10px] ${filter === f.key ? "opacity-80" : ""} ${f.key === "tutte" ? "sm:hidden" : ""}`}>({f.count})</span>}
              </button>
            ))}
          </div>

          {/* Ricerca e controlli. Mobile: una riga sola — ricerca e bottone
              «di chi» che apre il pannello con persona e raggruppamento. */}
          <div className="flex flex-row items-center gap-2 mt-2">
            <div className="flex-1 min-w-0 relative">
              <Input
                aria-label={tr("Cerca attività")} placeholder={tr("Cerca attività...")}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="h-9 text-base sm:h-8 md:text-xs pl-8"
              />
              <Filter className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              {searchQuery && <button onClick={() => setSearchQuery("")} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground" aria-label={tr("Pulisci ricerca")}><X className="h-3 w-3" /></button>}
            </div>
            {/* Mobile: raggruppamento e opzioni della lista personale. */}
            <button
              type="button"
              onClick={() => setFiltriAperti(true)}
              className="sm:hidden inline-flex items-center gap-1.5 h-9 max-w-[45%] shrink-0 rounded-md border bg-background px-2.5 text-xs font-medium"
              aria-label={tr("Filtri attività")}
            >
              <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{tr("Opzioni")}</span>
              {(groupBy !== "none" || areaView !== "all") && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden />}
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>
            <div className="hidden sm:flex items-center gap-2">
              {/* «Di chi» accanto alla ricerca (25/11/2026): era una riga intera da sola
                  tra la ricerca e l'elenco. */}
              <Select value={areaView} onValueChange={setAreaView}>
                <SelectTrigger aria-label={tr("Ambito attività")} className="h-8 w-auto max-w-[190px] gap-1 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">{tr("Mie e delle mie aree")}</SelectItem><SelectItem value="direct">{tr("Assegnate a me")}</SelectItem><SelectItem value="personal">{tr("Senza area")}</SelectItem>
                  {(offices.data ?? []).filter(o => o.membri.includes(user?.id ?? "")).map(o => <SelectItem key={o.id} value={o.id}>{o.nome}</SelectItem>)}
                </SelectContent>
              </Select>
              {/* Raggruppa, vista compatta e selezione multipla: tre comandi
                  che si usano di rado, prima tre bottoni. Il pallino dice che
                  la vista non è quella di base. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="relative h-8 w-8 shrink-0 p-0" aria-label={tr("Opzioni della lista")}>
                    <MoreHorizontal className="h-4 w-4" />
                    {(groupBy !== "none" || compact) && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-primary" aria-hidden />}
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuLabel className="text-xs text-muted-foreground">{tr("Raggruppa per")}</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={groupBy} onValueChange={v => { setGroupBy(v as GroupBy); setCollapsedGroups(new Set()); }}>
                    {GROUP_OPTIONS.map(g => <DropdownMenuRadioItem key={g.value} value={g.value}>{g.value === "none" ? tr("Nessun gruppo") : tr(g.label)}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                  <DropdownMenuSeparator />
                  {compact&&<>
                    {([["order","Commessa"],["status","Stato"],["priority","Priorità"],["activity","Collaborazione"]] as const).map(([field,label])=><DropdownMenuCheckboxItem key={field} checked={columns[field]} onSelect={e=>e.preventDefault()} onCheckedChange={v=>saveColumns({...columns,[field]:v===true})}>{tr(label==="Collaborazione"?"Collaborazione ·":label).replace(/ ·$/, "")}</DropdownMenuCheckboxItem>)}
                    {columns.order&&<label className="block p-2 text-xs">{tr("Larghezza commessa")}<input type="range" min={90} max={250} step={10} value={columns.width} onChange={e=>saveColumns({...columns,width:Number(e.target.value)})}/></label>}
                  </>}
                  <DropdownMenuCheckboxItem checked={compact} onCheckedChange={v => setCompact(v === true)}>{tr("Vista compatta")}</DropdownMenuCheckboxItem>
                  <DropdownMenuItem onClick={() => setSelectionMode(v => { if (v) setSelectedIds(new Set()); return !v; })}>
                    <ListChecks className="mr-2 h-3.5 w-3.5" />{selectionMode ? tr("Esci dalla selezione") : tr("Seleziona più attività")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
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
                <Button size="sm" variant="outline" disabled={solaLettura || mutationBusy || selectedIds.size === 0} className="h-8 text-xs gap-1 flex-1 sm:flex-none" onClick={() => bulkUpdateStatus.mutate({ ids: [...selectedIds], status: "completata" })}>
                  <CheckCircle className="h-3.5 w-3.5" />{tr("Fatte")}
                </Button>
                <Button size="sm" variant="outline" disabled={solaLettura || mutationBusy || selectedIds.size === 0} className="h-8 text-xs gap-1 flex-1 sm:flex-none" onClick={() => bulkUpdateStatus.mutate({ ids: [...selectedIds], status: "in_corso" })}>
                  <PlayCircle className="h-3.5 w-3.5" />{tr("In corso")}
                </Button>
                <Button size="sm" variant="outline" disabled={solaLettura || mutationBusy || selectedIds.size === 0} className="h-8 text-xs gap-1 flex-1 sm:flex-none" onClick={() => bulkUpdateStatus.mutate({ ids: [...selectedIds], status: "da_fare" })}>
                  <Circle className="h-3.5 w-3.5" />{tr("Da fare")}
                </Button>
                <Button size="sm" variant="outline" disabled={solaLettura || mutationBusy || selectedIds.size === 0} className="h-8 text-xs gap-1 flex-1 sm:flex-none text-red-600 hover:text-red-700" onClick={() => setBulkConfirmOpen(true)}>
                  <Trash2 className="h-3.5 w-3.5" />{tr("Elimina")}
                </Button>
                <button onClick={() => { setSelectedIds(new Set()); setSelectionMode(false); }} className="hidden sm:inline-flex p-1 text-muted-foreground hover:text-foreground ml-1" aria-label={tr("Chiudi selezione")}><X className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          )}

          {isError ? (
            <InlineLoadError
              title={tr("Errore nel caricamento attività")}
              description={error instanceof Error ? error.message : tr("Non riesco a leggere le attività in questo momento.")}
              onRetry={() => refetch()}
            />
          ) : isLoading ? (
            <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-16 w-full" />)}</div>
          ) : (
            <div className="space-y-4">
              {/* Quick add (su mobile solo dopo «Nuova») */}
              {(!isMobile || aggiuntaAperta || quickAddTitle) && (
              <div className="flex items-center gap-2">
                <div className="flex-1 relative">
                  <Input ref={quickAddRef} aria-label={tr("Titolo della nuova attività rapida")} placeholder={solaLettura ? tr("Sei in sola lettura") : tr("Aggiungi attività…")} value={quickAddTitle}
                    disabled={solaLettura || mutationBusy}
                    onBlur={() => { if (isMobile && !quickAddTitle.trim()) setAggiuntaAperta(false); }}
                    onChange={e => {setQuickAddTitle(e.target.value);}}
                    onKeyDown={e => { if (e.key === "Enter" && !createTask.isPending) handleQuickAdd(); if (e.key === "Escape") { setQuickAddTitle(""); quickAddRef.current?.blur(); } }}
                    className="h-9 text-base sm:h-8 md:text-xs pr-8" />
                  {quickAddTitle && <button aria-label={tr("Cancella il titolo della nuova attività")} onClick={() => setQuickAddTitle("")} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>}
                </div>
                <Button variant="outline" size="sm" className="h-9 shrink-0 sm:h-8" aria-label={tr("Aggiungi attività rapida")} onClick={handleQuickAdd} disabled={solaLettura || !quickAddTitle.trim() || mutationBusy} title={creaTitle}>
                  {createTask.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                </Button>
              </div>
              )}

              {quickAddTitle.trim() && <p className="text-xs text-muted-foreground" role="status">
                {tr("Assegnata a me")} · {selectedOffice?.nome ?? tr("Senza area")} · {quickDate || tr("Senza data")} · {tr(PRIORITY_CONFIG[intent.priority].label)}
                {intent.parsed && <button type="button" className="ms-2 text-primary underline" onClick={()=>setLiteral(true)}>{tr("Annulla")}</button>}
              </p>}
              {/* Grouped view */}
              <div className="max-h-[560px] space-y-4 overflow-y-auto pr-1" aria-label={tr("Elenco attività")}>
              {groupBy !== "none" && groupedTasks ? (
                groupedTasks.size === 0 ? (
                  <div className="rounded-lg border border-dashed bg-muted/20 p-6 text-center">
                    <Filter className="h-6 w-6 mx-auto mb-2 text-muted-foreground opacity-40" />
                    <p className="text-sm text-muted-foreground">{tr("Nessuna attività trovata")}</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {[...groupedTasks.entries()].map(([key, tasks]) => renderGroup(key, tasks))}
                  </div>
                )
              ) : showDefaultSections ? (
                <div className="space-y-4">{defaultGroups.map(group => <section key={group.label} className="space-y-2" aria-label={tr("{gruppo}: {n} attività in questa pagina", { gruppo: tr(group.label), n: group.tasks.length })}><h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr(group.label)} <span className="font-normal">({group.tasks.length})</span></h3><div className={compact ? "space-y-1" : "space-y-2"}>{group.tasks.map(renderTask)}</div></section>)}</div>
              ) : filteredTasks.length === 0 ? (
                <div className="rounded-lg border border-dashed bg-muted/20 p-6 text-center">
                  <Filter className="h-6 w-6 mx-auto mb-2 text-muted-foreground opacity-40" />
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
                <div className={compact ? "space-y-1" : "space-y-2"}>{visibleTasks.map(renderTask)}</div>
              )}
              </div>
              {pageCount > 1 && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"><p role="status" className="text-xs text-muted-foreground">{tr("{da}–{a} di {totale} attività", { da: (currentPage - 1) * 20 + 1, a: Math.min(currentPage * 20, filteredTasks.length), totale: filteredTasks.length })}</p><div className="flex gap-1"><Button variant="outline" size="sm" className="h-8 text-xs" disabled={currentPage === 1} onClick={() => { setPage(currentPage - 1); setSelectedIds(new Set()); }}>{tr("Precedenti")}</Button><Button variant="outline" size="sm" className="h-8 text-xs" disabled={currentPage === pageCount} onClick={() => { setPage(currentPage + 1); setSelectedIds(new Set()); }}>{tr("Successive")}</Button></div></div>}
            </div>
          )}
        </CardContent>
      </Card>}

      {dialog}

      {/* ── Conferma eliminazione singola ── */}
      <AlertDialog open={!!taskToDelete} onOpenChange={(o) => !o && setTaskToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare questa attività?")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("L'azione è irreversibile.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700 text-white"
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
        <AlertDialogContent>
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
              className="bg-red-600 hover:bg-red-700 text-white"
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
        <SheetContent side="bottom" className="rounded-t-2xl max-sm:rounded-none px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-h-[80dvh] max-sm:max-h-none overflow-y-auto">
          <SheetHeader className="text-left">
            <SheetTitle>{tr("Filtri")}</SheetTitle>
            <SheetDescription>{tr("Quali attività vedere e come raggrupparle.")}</SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Quali")}</p>
              <div className="grid grid-cols-2 gap-2">
                {[{ id: "all", nome: tr("Mie e delle mie aree") }, { id: "direct", nome: tr("Assegnate a me") }, { id: "personal", nome: tr("Senza area") }, ...(offices.data ?? []).filter(o => o.membri.includes(user?.id ?? ""))].map(o => (
                  <button key={o.id} type="button" onClick={() => setAreaView(o.id)}
                    className={`min-h-11 rounded-lg border px-2 text-sm font-medium transition-colors ${areaView === o.id ? "border-primary bg-primary/10 text-primary" : "bg-background"}`}>
                    {o.nome}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{tr("Raggruppa per")}</p>
              <div className="grid grid-cols-2 gap-2">
                {GROUP_OPTIONS.map(g => (
                  <button key={g.value} type="button"
                    onClick={() => { setGroupBy(g.value); setCollapsedGroups(new Set()); }}
                    className={`h-11 rounded-lg border text-sm font-medium transition-colors ${groupBy === g.value ? "border-primary bg-primary/10 text-primary" : "bg-background"}`}>
                    {g.value === "none" ? tr("Nessun gruppo") : tr(g.label)}
                  </button>
                ))}
              </div>
            </div>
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
  const teamProjects = teamActive && !paramsVista.has("attivita") &&
    (paramsVista.get("vista") === "gantt" || paramsVista.get("vista") === "progetti");
  const [calendarWidth, setCalendarWidth] = useViewPreference<number>("agenda.width", 34, n => n === 0 || (n >= 30 && n <= 48));
  const [lastWidth, setLastWidth] = useViewPreference<number>("agenda.lastWidth", 34, n => n >= 30 && n <= 48);
  const [mobileAgenda, setMobileAgenda] = useViewPreference<boolean>("agenda.mobile", true);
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
    focus.overdue > 0 ? { key: "scadute", n: focus.overdue, label: "Scadute", cls: "border-red-300 bg-red-50 text-red-700", onClick: () => mostraAttivita("scadute") } : null,
    { key: "oggi", n: focus.today, label: "Oggi", cls: "border-primary/30 bg-primary/5 text-primary", onClick: () => mostraAttivita("oggi") },
    { key: "settimana", n: focus.week, label: "Prossimi 7 giorni", cls: "border-border bg-muted/40 text-foreground", onClick: () => mostraAttivita("settimana") },
  ].filter(Boolean) as Array<{ key: string; n: number; label: string; cls: string; onClick: () => void }>;

  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap items-center gap-1 border-b" aria-label={tr("Attività")}>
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
          }
          next.set("vista", key);
          cambiaVista(next);
          setCalendarDate(null);
          setMobileAgenda(true);
        }} className={taskViewButton}>
          <Icon className="size-4"/>{tr(label)}
          {key==="agenda"&&<span className="rounded-full bg-primary/10 px-2 text-xs text-primary">{focus.total}</span>}
        </button>)}
        {vista === "agenda" && <div className="ms-auto hidden items-center gap-2 xl:flex">
          {calendarWidth > 0 && <input type="range" min={30} max={48} aria-label="Larghezza calendario"
            className="w-20 accent-primary" value={calendarWidth} onChange={e => { setCalendarWidth(Number(e.target.value)); setLastWidth(Number(e.target.value)); }}/>}
          <button type="button" className={taskViewButton} aria-expanded={calendarWidth > 0}
            onClick={() => setCalendarWidth(w => w ? 0 : lastWidth)}><CalendarDays className="size-4"/>{tr("Calendario")}</button>
        </div>}
      </nav>
      {(vista === "progetti" || vista === "pipeline" || teamProjects) && <div className="flex flex-wrap gap-1" role="group" aria-label={tr("Vista")}>
        {([["progetti","Elenco"],["pipeline","Bacheca"],["team","Team"],["gantt","Cronoprogramma"]] as const)
          .filter(([mode]) => openTeam || (mode !== "team" && mode !== "gantt"))
          .map(([mode,label]) => <button key={mode} type="button" className={taskViewButton}
            aria-pressed={teamProjects ? mode === (paramsVista.get("vista") === "gantt" ? "gantt" : "team") : vista === mode}
            onClick={() => {
              const next = new URLSearchParams(paramsVista);
              const shared = mode === "team" || mode === "gantt";
              if (shared !== teamProjects) next.delete("progetto");
              if (shared) next.set("tab","regia");
              else next.delete("tab");
              next.set("vista", mode === "team" ? "progetti" : mode);
              cambiaVista(next);
            }}>{mode === "pipeline" && <Columns3 className="size-4"/>}{tr(label)}</button>)}
      </div>}
      {vista === "team" ? teamContent : <>
      {/* La timbratura è nella barra in alto (TimbraHeaderButton), raggiungibile
          da ogni pagina, non più qui nel corpo di Attività. */}

      {/* Focus del giorno: cosa aspetta l'utente, in un colpo d'occhio. */}
      {/* Sul telefono una riga sola (decisione del founder, 23/11/2026, come nel calendario):
          i tre riquadri ripetevano le pillole «Scadute · Oggi · 7 giorni» dell'elenco qui sotto. */}
      <p hidden={vista!=="agenda"} className={cn("flex-wrap items-center gap-x-1 text-[13px] text-muted-foreground sm:hidden",vista==="agenda"?"flex":"hidden")} aria-busy={taskQuery.isLoading}>
        {taskQuery.isLoading || taskQuery.isError ? "Attività…" : focusTiles.map((t, i) => (
          <Fragment key={t.key}>
            {i > 0 && <span aria-hidden="true">·</span>}
            <button type="button" onClick={t.onClick} className={cn("underline-offset-2 hover:underline", t.key === "scadute" && "font-semibold text-red-700")}>
              {t.n} {t.key === "settimana" ? "in 7 giorni" : t.label.toLowerCase()}
            </button>
          </Fragment>
        ))}
      </p>
      {/* «Da sistemare» (25/11/2026): cantieri, approvazioni, documenti e carte della ditta
          in UNA riga di pastiglie. Prima erano quattro riquadri impilati, più tre riquadri
          «Scadute · Oggi · 7 giorni» che ripetevano le pillole dell'elenco qui sotto: la
          lista cominciava a metà schermo. Ogni pastiglia si nasconde da sola se non c'è niente;
          senza nessuna, la riga sparisce (empty:hidden). Le approvazioni si aprono qui sotto. */}
      {effectiveCompany?.id !== PLATFORM_ADMIN_COMPANY_ID && <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
        <DaApprovareChip aperto={approvareAperto} onToggle={() => setApprovareAperto(v => !v)} />
        <DocumentiDaConfermareBox compatto />
        <ScadenzeDittaBox compatto />
        <CantieriTecniciLink compatto />
      </div>}
      {approvareAperto && <DaApprovareCantieri />}

      {/* Sinistra: Meteo + Calendario (integrati) · Destra: le mie attività.
          Da tablet due colonne con le attività a larghezza fissa: a un terzo
          di pagina, a 1024px, il pannello restava di 210px e tagliava
          ricerca e filtri; sotto i 1024 finiva in fondo, dopo il calendario. */}
      <div className={cn("grid grid-cols-1 items-start gap-4",vista==="agenda" && calendarWidth > 0 && "xl:grid-cols-[minmax(0,1fr)_minmax(340px,var(--agenda-width))]")} style={{"--agenda-width":calendarWidth+"%"} as React.CSSProperties}>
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
        {vista==="agenda" && <aside className={cn("min-w-0 space-y-3 max-xl:order-first xl:sticky xl:top-4 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto", !calendarWidth && "xl:hidden")}>
          <button type="button" className="flex min-h-11 w-full items-center gap-2 rounded-xl border bg-card px-3 text-sm font-medium xl:hidden" onClick={()=>setMobileAgenda(v=>!v)} aria-expanded={mobileAgenda}>
            <CalendarDays className="size-4"/>{tr("Agenda personale")}
            <ChevronDown className={cn("ms-auto size-4",mobileAgenda&&"rotate-180")} />
          </button>
          <div className={mobileAgenda?"space-y-3":"hidden xl:block xl:space-y-3"}>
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
          <div className="hidden xl:block"><MeteoWidget compatto /></div>
          </div>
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
  const { data: pulseTasks = [], isLoading, isError, error, refetch } = useDashboardTasks("team");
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
          <InlineLoadError
            title={t("Errore nel caricamento attività")}
            description={error instanceof Error ? error.message : t("Non riesco a leggere le attività aziendali in questo momento.")}
            onRetry={() => refetch()}
          />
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
                <Fragment key={m.label}>{i > 0 && " · "}<span className={cn("font-semibold tabular-nums", m.label === "Scadute" ? "text-red-700" : "text-foreground")}>{m.value}</span> {t(m.label).toLowerCase()}</Fragment>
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
                    const priority = PRIORITY_CONFIG[task.priority as keyof typeof PRIORITY_CONFIG] ?? PRIORITY_CONFIG.normale;
                    const dueDate = task.due_date ? parseISO(task.due_date) : null;
                    const scaduta = dueDate && isBefore(dueDate, startOfDay(new Date())) && !isToday(dueDate);
                    const assigneeName = [task.assignee?.first_name, task.assignee?.last_name].filter(Boolean).join(" ") || t("Non assegnata");

                    return (
                      compact ? (
                        // Compatto: pallino accanto al titolo (prima stava da solo su una riga), sotto una
                        // riga di testo «chi · area · scadenza» al posto di due etichette.
                        <div key={task.id} className="flex items-start gap-2 px-1 py-2 text-sm">
                          <div className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${priority.dotClass}`} />
                          <div className="min-w-0 flex-1">
                            <Link to={`${regia}&attivita=${encodeURIComponent(task.id)}`} className="line-clamp-2 font-medium text-primary hover:underline">{task.title}</Link>
                            <p className="mt-0.5 truncate text-xs text-muted-foreground">
                              {assigneeName}
                              {task.category && <> · {CATEGORY_OPTIONS.find(c => c.value === task.category)?.label || task.category}</>}
                              {dueDate && <> · <span className={cn(scaduta ? "font-medium text-red-700" : isToday(dueDate) && "font-medium text-amber-700")}>{scaduta ? t("scaduta il {dueDate}", { dueDate: format(dueDate, "d MMM", { locale: dateFnsCampo() }) }) : isToday(dueDate) ? t("oggi") : format(dueDate, "d MMM", { locale: dateFnsCampo() })}</span></>}
                            </p>
                          </div>
                        </div>
                      ) : (
                      <div key={task.id} className="flex flex-wrap items-center gap-2 px-1 py-2 text-sm">
                        <div className={`h-2 w-2 shrink-0 rounded-full ${priority.dotClass}`} />
                        <Link to={`${regia}&attivita=${encodeURIComponent(task.id)}`} className="min-w-[180px] flex-1 truncate font-medium text-primary hover:underline">{task.title}</Link>
                        <span className="text-xs text-muted-foreground">{assigneeName}</span>
                        {task.category && <Badge variant="outline" className="text-[10px]">{t(CATEGORY_OPTIONS.find(c => c.value === task.category)?.label || task.category)}</Badge>}
                        {dueDate && (
                          <Badge variant="outline" className={`text-[10px] ${scaduta ? "border-red-200 bg-red-50 text-red-700" : isToday(dueDate) ? "border-amber-200 bg-amber-50 text-amber-700" : ""}`}>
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
    "tab", "vista", "vistaPersonale", "vistaRegia", "attivita", "commenti", "scheda", "progetto", "persona", "giorno",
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
          <TabsList className="flex h-auto max-w-full justify-start gap-1 overflow-x-auto rounded-xl bg-muted/60 p-1 [&>button]:min-h-9 [&>button]:shrink-0 [&>button]:rounded-lg [&>button[data-state=active]]:text-primary">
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
              {!searchParams.has("attivita") && (teamMode === "gantt" || teamMode === "progetti")
                ? <MieAttivita teamScope vista={teamMode} />
                : <UnifiedTasks embedded initialTab="all" teamView={<MieAttivita teamScope vista="squadra" />} />}
            </Suspense>
          ) : null} />}
        </TabsContent>
        {vedeEccezioni && (
          <TabsContent value="eccezioni" className="mt-3 sm:mt-4">
            <EccezioniOperative companyId={companyId} />
          </TabsContent>
        )}
        {(isAdmin || delegato) && (
          <TabsContent value="registro" className="mt-4">
            {seesRegia && <Link className="mb-3 hidden w-fit items-center gap-2 text-sm text-primary hover:underline md:flex"
              to="?tab=regia&vista=stats"><ExternalLink className="size-4"/>{t("Analisi")} · {t("Attività del team")}</Link>}
            <Suspense fallback={<TabFallback />}><RegistroGiornata canOpenTeam={seesRegia} canOpenOrders={isAdmin || canViewOrders} key={companyId + user?.id} companyId={companyId} /></Suspense>
          </TabsContent>
        )}

      </Tabs>
    </div>
  );
}
