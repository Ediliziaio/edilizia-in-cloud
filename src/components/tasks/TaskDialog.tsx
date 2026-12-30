import { useConfirm } from "@/components/ui/confirm-dialog";
import { TaskAssignmentFields } from "./TaskAssignmentFields";
import { TaskWorkspaceDialog } from "@/components/attivita/TaskWorkspaceDialog";
import { TaskById } from "@/components/attivita/TaskById";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { TaskLinks } from "@/components/attivita/TaskLinks";
import type { Extra } from "@/components/attivita/TaskDocuments";
import { useUfficiAttivi } from "@/hooks/useUffici";
import type { TablesInsert } from "@/integrations/supabase/types";
import { useEffect, useMemo, useState, useRef, useId } from "react";
import { useDialogFocusReturn } from "@/hooks/useDialogFocusReturn";
import {

  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import {
  CalendarDays,
  Trash2,
  RefreshCw,
  Sparkles,
  User,
  Users,
  UserX,
  ListChecks,
  Clock,
  Link2,
  ChevronDown,
  Plus,
  X,
  Flag,
  CircleDot,
  CalendarClock,
  Package,
  Receipt,
  HardHat,
} from "lucide-react";
import { TaskTemplatePicker } from "./TaskTemplatePicker";
import { TaskOrderLink } from "./TaskOrderLink";
import { CollegaAttivitaPicker, type CollegamentoAttivita } from "./CollegaAttivitaPicker";
import { addDays, format, parseISO } from "date-fns";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { TASK_CATEGORY_OPTIONS as CATEGORIES } from "@/lib/taskCategories";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { queryKeys } from "@/lib/queryKeys";
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { describeTaskChanges, logTaskActivity } from "@/lib/taskActivityLog";
import { collegamentiAttivita } from "@/lib/attivita/collegamenti";
import { prioritaNota } from "@/lib/taskPriorities";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import {
  buildTaskStatusUpdate,
  getTaskStatusEventType,
  getTaskStatusTransitionDescription,
  TASK_STATUS_TONE_CLASSES,
} from "@/lib/taskStatuses";

const RECURRENCE_OPTIONS = [
  { value: "none", label: "Nessuna ripetizione" },
  { value: "daily", label: "Ogni giorno" },
  { value: "weekly", label: "Ogni settimana" },
  { value: "biweekly", label: "Ogni 2 settimane" },
  { value: "monthly", label: "Ogni mese" },
];

interface TaskData {
  updated_at?: string | null;
  ufficio_id?: string | null;
  completed_at?: string | null;
  activity_scope?: "generale" | "ufficio" | "cantiere";
  id?: string;
  title: string;
  notes: string;
  status: string;
  priority: string;
  due_date: string | null;
  assigned_to: string | null;
  order_id: string | null;
  stock_item_id: string | null;
  cost_id: string | null;
  contact_id: string | null;
  opportunity_id: string | null;
  ticket_id: string | null;
  category: string;
  estimated_hours?: number | null;
  is_recurring?: boolean;
  recurrence_rule?: string | null;
  recurrence_end_date?: string | null;
}

interface TaskDialogProps {
  workspace?: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task?: TaskData | null;
  onSaved: () => void;
  anomaliaCommessa?: { titolo: string; scadenza: string; codice?: string };
  defaultCategory?: string;
  defaultOrderId?: string;
  defaultStockItemId?: string;
  defaultCostId?: string;
  defaultContactId?: string;
  defaultOpportunityId?: string;
  defaultTicketId?: string;
  defaultAssignedTo?: string | null;
  defaultActivityScope?: "generale" | "ufficio";
  /** Commessa già decisa, a parole («ESEMPIO-01 · Marco Bianchi»): sta sotto il titolo della finestra. */
  contesto?: string;
  /** Collegamenti già messi quando l'attività nasce dalla scheda di un documento. */
  defaultLinks?: Extra["linked_documents"];
}

const PRIORITIES = [
  { value: "bassa", label: "Bassa" },
  { value: "normale", label: "Normale" },
  { value: "alta", label: "Alta" },
  { value: "urgente", label: "Urgente" },
];

const MAX_INITIAL_CHECKLIST_ITEMS = 20;

function inferDueDateFromText(text: string): Date | undefined {
  const lower = text.toLowerCase();
  const today = new Date();
  if (lower.includes("dopodomani")) return addDays(today, 2);
  if (lower.includes("domani")) return addDays(today, 1);
  if (lower.includes("oggi")) return today;
  if (
    lower.includes("prossima settimana") ||
    lower.includes("settimana prossima")
  )
    return addDays(today, 7);

  const match = lower.match(/\b(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?\b/);
  if (!match) return undefined;
  const day = Number(match[1]);
  const month = Number(match[2]) - 1;
  const currentYear = today.getFullYear();
  const year = match[3]
    ? Number(match[3].length === 2 ? `20${match[3]}` : match[3])
    : currentYear;
  const parsed = new Date(year, month, day);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function inferPriorityFromText(text: string) {
  const lower = text.toLowerCase();
  if (/\b(urgente|subito|immediato|bloccante|scadut[aoe]|oggi)\b/.test(lower))
    return "urgente";
  if (
    /\b(importante|alta priorita|alta priorità|domani|cliente arrabbiato)\b/.test(
      lower,
    )
  )
    return "alta";
  if (/\b(quando possibile|bassa|non urgente)\b/.test(lower)) return "bassa";
  return "normale";
}

function inferCategoryFromText(text: string) {
  const lower = text.toLowerCase();
  if (/\b(ticket|assistenza|segnalazione|bug|problema)\b/.test(lower))
    return "assistenza";
  if (
    /\b(magazzino|stock|material[ei]|scarico|carico|inventario)\b/.test(lower)
  )
    return "magazzino";
  if (
    /\b(fattura|pagamento|incasso|saldo|bonifico|scadenza pagamento)\b/.test(
      lower,
    )
  )
    return "pagamenti";
  if (/\b(costo|spesa|fornitore|consuntivo)\b/.test(lower)) return "costi";
  if (/\b(cliente|lead|commerciale|preventivo|sopralluogo)\b/.test(lower))
    return "marketing";
  if (
    /\b(ordine|commessa|cantiere|lavoro|posa|montaggio|installazione)\b/.test(
      lower,
    )
  )
    return "ordini";
  return "generale";
}

function inferEstimatedHoursFromText(text: string) {
  const match = text
    .toLowerCase()
    .match(/\b(\d+(?:[,.]\d+)?)\s*(?:h|ore|ora)\b/);
  return match ? match[1].replace(",", ".") : "";
}

function buildChecklistFromText(text: string) {
  const lower = text.toLowerCase();
  if (
    /\b(montaggio|posa|installazione|cantiere|finestr|serrament)\b/.test(lower)
  ) {
    return [
      "Verificare misure e accesso",
      "Preparare materiali e attrezzatura",
      "Eseguire intervento",
      "Caricare foto o note finali",
    ];
  }
  if (/\b(ordine|acquisto|fornitore|materiale)\b/.test(lower)) {
    return [
      "Verificare quantità",
      "Confermare disponibilità",
      "Registrare ordine o consegna",
      "Aggiornare la commessa",
    ];
  }
  if (/\b(cliente|preventivo|sopralluogo|commerciale)\b/.test(lower)) {
    return [
      "Contattare il cliente",
      "Verificare dati e richiesta",
      "Aggiornare esito",
      "Programmare follow-up",
    ];
  }
  if (/\b(ticket|assistenza|problema|bug)\b/.test(lower)) {
    return [
      "Analizzare segnalazione",
      "Riprodurre o verificare problema",
      "Applicare soluzione",
      "Confermare chiusura",
    ];
  }
  return ["Verificare dati", "Eseguire attività", "Aggiornare stato"];
}

function inferTitleFromText(text: string) {
  const firstLine =
    text
      .split(/\n/)
      .map((line) => line.trim())
      .find(Boolean) || "";
  const sentence = firstLine.split(/[.!?]/)[0]?.trim() || firstLine;
  return sentence.length > 110 ? `${sentence.slice(0, 107)}...` : sentence;
}

export function TaskDialog(props: TaskDialogProps) {
  const { effectiveCompany, user } = useAuth();
  if (!props.open) return null;
  if (props.workspace && props.task?.id) {
    if (!effectiveCompany?.id || !user?.id) return null;
    return <TaskById key={[effectiveCompany.id,user.id,props.task.id].join(":")}
      id={props.task.id} company={effectiveCompany.id} close={() => props.onOpenChange(false)} onSaved={props.onSaved}/>;
  }
  return (
    <TaskEditor
      key={[effectiveCompany?.id, user?.id, props.task?.id ?? "new"].join(":")}
      {...props}
    />
  );
}

/** Una data che si apre con un tocco e si toglie con la «x». */
function CampoData({ id, valore, onChange, vuoto }: {
  id: string;
  valore?: Date;
  onChange: (giorno: Date | undefined) => void;
  vuoto: string;
}) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  return (
    <div className="relative">
      <Popover open={aperto} onOpenChange={setAperto}>
        <PopoverTrigger asChild>
          <button id={id} type="button" className={cn("task-create-data", !valore && "text-muted-foreground")}>
            {valore ? format(valore, "EEE d MMM yyyy", { locale: dateFnsCampo() }) : vuoto}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={valore}
            onSelect={(giorno) => { onChange(giorno); setAperto(false); }}
            locale={dateFnsCampo()}
            autoFocus
          />
        </PopoverContent>
      </Popover>
      {valore && (
        <button type="button" aria-label={t("Rimuovi data")} title={t("Rimuovi data")}
          className="tap-compact absolute inset-y-0 right-1 my-auto grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={() => onChange(undefined)}>
          <X className="size-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}

function TaskEditor({
  workspace,
  open,
  onOpenChange,
  task: sourceTask,
  anomaliaCommessa,
  onSaved,
  defaultCategory,
  defaultOrderId,
  defaultStockItemId,
  defaultCostId,
  defaultContactId,
  defaultOpportunityId,
  defaultTicketId,
  defaultAssignedTo,
  defaultActivityScope,
  defaultLinks,
  contesto,
}: TaskDialogProps) {
  const t = useT();
  const fieldId = useId();
  const deleteFocusReturn = useDialogFocusReturn();
  const confirm = useConfirm();
  const savingRef = useRef(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const taskQueryClient = useQueryClient();
  const { effectiveCompany, user, profile } = useAuth();
  const companyId = effectiveCompany?.id;
  // La bozza e la versione da confrontare devono provenire dalla stessa apertura.
  const [task] = useState(sourceTask);
  const [secondary, setSecondary] = useState<Extra>(() => defaultLinks?.length ? { linked_documents: defaultLinks } : {});
  const isEditing = !!task?.id;
  const {
    onlyAssigned: onlyAssignedCrm,
    isAdmin: officeAdmin,
    solaLettura: officeReadOnly,
    canViewOrders,
    canEditOrders,
    canViewMarketingContacts,
    canViewMarketingOpportunities,
  } = usePermissions();
  const isMobile = useIsMobile();
  // Creazione dalle schede: cosa fare a sinistra, chi e quando a destra. Tutto in vista, senza aprire sezioni.
  const leggera = !!workspace && !isEditing;

  const [title, setTitle] = useState(task?.title ?? anomaliaCommessa?.titolo ?? "");
  const [notes, setNotes] = useState(task?.notes ?? "");
  const [status, setStatus] = useState(task?.status || "da_fare");
  const [priority, setPriority] = useState(() => prioritaNota(task?.priority));
  const [dueDate, setDueDate] = useState(() =>
    task?.due_date ? parseISO(task.due_date) : anomaliaCommessa ? parseISO(anomaliaCommessa.scadenza) : undefined,
  );
  const [officeId, setOfficeId] = useState(task?.ufficio_id ?? "");
  const offices = useUfficiAttivi(companyId);
  const [orderId, setOrderId] = useState(
    task?.order_id || (!isEditing && defaultOrderId) || "",
  );
  const [stockItemId, setStockItemId] = useState(
    task?.stock_item_id || (!isEditing && defaultStockItemId) || "",
  );
  const [costId, setCostId] = useState(
    task?.cost_id || (!isEditing && defaultCostId) || "",
  );
  const [contactId, setContactId] = useState(
    task?.contact_id || (!isEditing && defaultContactId) || "",
  );
  const [opportunityId, setOpportunityId] = useState(
    task?.opportunity_id || (!isEditing && defaultOpportunityId) || "",
  );
  const onlyAssigned =
    onlyAssignedCrm &&
    !(orderId && orderId !== "none") &&
    [contactId, opportunityId].some((id) => !!id && id !== "none");
  const [selectedAssignee, setAssignedTo] = useState(
    task?.assigned_to || (!isEditing && defaultAssignedTo) || "",
  );
  const assignedTo = onlyAssigned
    ? (isEditing ? task?.assigned_to : user?.id) || ""
    : selectedAssignee;
  const ticketId = task?.ticket_id || (!isEditing && defaultTicketId) || "";
  const [category, setCategory] = useState(
    task?.category || defaultCategory || "generale",
  );
  const [cliente, setCliente] = useState<CollegamentoAttivita | null>(null);
  const conCliente = leggera && !task?.contact_id && !task?.opportunity_id && !defaultContactId && !defaultOpportunityId &&
    (canViewMarketingContacts || canViewMarketingOpportunities);
  const [estimatedHours, setEstimatedHours] = useState(
    task?.estimated_hours?.toString() ?? "",
  );
  const [initialChecklistItems, setInitialChecklistItems] = useState<string[]>(
    [],
  );
  const [checklistDraft, setChecklistDraft] = useState("");
  const [aiBrief, setAiBrief] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(
    isEditing ||
      !!(
        task?.notes ||
        task?.is_recurring ||
        task?.ufficio_id ||
        task?.estimated_hours != null
      ),
  );
  const [isRecurring, setIsRecurring] = useState(task?.is_recurring ?? false);
  const [recurrenceRule, setRecurrenceRule] = useState(
    task?.recurrence_rule ?? "none",
  );
  const [recurrenceEndDate, setRecurrenceEndDate] = useState(() =>
    task?.recurrence_end_date ? parseISO(task.recurrence_end_date) : undefined,
  );
  const [saving, setSaving] = useState(false);
  const { statuses: statusOptions } = useTaskStatuses(
    companyId,
    [status].filter(Boolean),
  );

  // FIX: filtro ruoli staff per escludere customer/referrer
  const { data: assignableUsers = [] } = useCompanyStaffUsers(
    open ? companyId : null,
  );
  const assigneeOptions = useMemo(() => {
    const map = new Map<
      string,
      { id: string; first_name: string; last_name: string }
    >();
    if (user?.id) {
      map.set(user.id, {
        id: user.id,
        // Senza nome nel profilo: «Me stesso» intero, nella lingua di chi guarda.
        first_name:
          profile?.first_name || (profile?.last_name ? "Me" : t("Me stesso")),
        last_name: profile?.last_name || (profile?.first_name ? "stesso" : ""),
      });
    }
    assignableUsers.forEach((u) => map.set(u.id, u));
    return Array.from(map.values());
  }, [assignableUsers, profile?.first_name, profile?.last_name, user, t]);

  const teamAssigneeOptions = useMemo(
    () => assigneeOptions.filter((option) => option.id !== user?.id),
    [assigneeOptions, user?.id],
  );

  const assignMode =
    !assignedTo || assignedTo === "none"
      ? "unassigned"
      : assignedTo === user?.id
        ? "me"
        : "team";

  const setAssignMode = (mode: "me" | "team" | "unassigned") => {
    if (mode === "me" && user?.id) setAssignedTo(user.id);
    if (mode === "team")
      setAssignedTo(teamAssigneeOptions[0]?.id || assignedTo || "");
    if (mode === "unassigned") setAssignedTo("none");
  };

  const applySmartDraft = () => {
    const text = aiBrief.trim();
    if (!text) {
      toast.error(t("Scrivi prima cosa deve essere fatto"));
      return;
    }

    const suggestedTitle = inferTitleFromText(text);
    if (suggestedTitle) setTitle(suggestedTitle);
    setNotes((prev) => prev || text);
    setPriority(inferPriorityFromText(text));
    setCategory(inferCategoryFromText(text));
    const due = inferDueDateFromText(text);
    if (due) setDueDate(due);
    const hours = inferEstimatedHoursFromText(text);
    if (hours) setEstimatedHours(hours);
    setInitialChecklistItems((prev) =>
      prev.length > 0 ? prev : buildChecklistFromText(text),
    );

    const lower = text.toLowerCase();
    const matchedAssignee = assigneeOptions.find((option) => {
      const first = option.first_name?.toLowerCase();
      const last = option.last_name?.toLowerCase();
      const full = `${option.first_name} ${option.last_name}`
        .trim()
        .toLowerCase();
      return (
        (first && lower.includes(first)) ||
        (last && lower.includes(last)) ||
        lower.includes(full)
      );
    });
    if (!onlyAssigned && matchedAssignee) setAssignedTo(matchedAssignee.id);

    toast.success(t("Bozza attività compilata"));
  };

  const addInitialChecklistItem = () => {
    const value = checklistDraft.trim();
    if (!value) return;
    if (initialChecklistItems.length >= MAX_INITIAL_CHECKLIST_ITEMS) {
      toast.error(
        t("Massimo {n} elementi checklist", { n: MAX_INITIAL_CHECKLIST_ITEMS }),
      );
      return;
    }
    setInitialChecklistItems((items) => [...items, value]);
    setChecklistDraft("");
  };

  const updateInitialChecklistItem = (index: number, value: string) => {
    setInitialChecklistItems((items) =>
      items.map((item, itemIndex) => (itemIndex === index ? value : item)),
    );
  };

  const removeInitialChecklistItem = (index: number) => {
    setInitialChecklistItems((items) =>
      items.filter((_, itemIndex) => itemIndex !== index),
    );
  };

  const stockQuery = useQuery({
    queryKey: [...queryKeys.taskLookups.stock(companyId), user?.id],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("warehouse_stock")
        .select("id, name, description")
        .eq("company_id", companyId)
        .order("name")
        .limit(100);
      if (error) throw error;
      return data || [];
    },
    enabled:
      open &&
      (advancedOpen || leggera) &&
      !!companyId &&
      !!user?.id &&
      category === "magazzino",
  });

  const costsQuery = useQuery({
    queryKey: [...queryKeys.taskLookups.costs(companyId), user?.id],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("company_costs")
        .select("id, name, amount")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data || [];
    },
    enabled:
      open &&
      (advancedOpen || leggera) &&
      !!companyId &&
      !!user?.id &&
      category === "costi",
  });

  const contactsQuery = useQuery({
    queryKey: [...queryKeys.taskLookups.contacts(companyId), user?.id],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("marketing_contacts")
        .select("id, first_name, last_name, email")
        .eq("company_id", companyId)
        .order("first_name")
        .limit(100);
      if (error) throw error;
      return data || [];
    },
    // Il collegamento si può mettere a QUALUNQUE attività: anche una nata
    // dall'aggiunta rapida, che non ha categoria.
    enabled:
      open &&
      advancedOpen &&
      !!companyId &&
      !!user?.id &&
      canViewMarketingContacts,
  });

  const opportunitiesQuery = useQuery({
    queryKey: [...queryKeys.taskLookups.opportunities(companyId), user?.id],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .select("id, name, value, contact_id")
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return data || [];
    },
    enabled:
      open &&
      advancedOpen &&
      !!companyId &&
      !!user?.id &&
      canViewMarketingOpportunities,
  });

  const stockItems = stockQuery.data ?? [];
  const costs = costsQuery.data ?? [];
  const contacts = contactsQuery.data ?? [];
  const opportunities = opportunitiesQuery.data ?? [];
  const lookupErrors = [
    stockQuery,
    costsQuery,
    contactsQuery,
    opportunitiesQuery,
  ].filter((query) => query.isEnabled && query.isError);

  const inizio = secondary.planned_start ?? "";
  const scadenza = dueDate ? format(dueDate, "yyyy-MM-dd") : "";
  const dateSbagliate = !!inizio && !!scadenza && scadenza < inizio;

  /** `ancora`: salva e lascia la scheda aperta per la prossima. */
  const handleSave = async (ancora = false) => {
    if (savingRef.current) return;
    if (!title.trim()) {
      toast.error(t("Inserisci un titolo"));
      return;
    }
    if (!companyId || !user || officeReadOnly) return;
    if (anomaliaCommessa && (!scadenza || !assignedTo || assignedTo === "none" || !defaultOrderId || orderId !== defaultOrderId)) {
      toast.error(t("Mantieni la commessa, scegli un responsabile e indica la scadenza."));
      return;
    }
    if (
      onlyAssigned &&
      assignedTo !== user.id &&
      (!isEditing || assignedTo !== task?.assigned_to)
    ) {
      toast.error(t("Assegna a te questa attività prima di salvare."));
      return;
    }
    const normalizedEstimatedHours = estimatedHours.trim()
      ? Number(estimatedHours.replace(",", "."))
      : null;
    if (
      normalizedEstimatedHours != null &&
      (!Number.isFinite(normalizedEstimatedHours) ||
        normalizedEstimatedHours < 0)
    ) {
      toast.error(t("Stima ore non valida"));
      return;
    }
    if (dateSbagliate) {
      toast.error(t("La scadenza è prima dell’inizio"));
      return;
    }
    // Il testo rimasto nel campo senza premere «+» non si perde.
    const checklistItems = [...initialChecklistItems, checklistDraft]
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, MAX_INITIAL_CHECKLIST_ITEMS);

    savingRef.current = true;
    setSaving(true);
    try {
      // Con un'opportunità e nessun contatto scelto, l'attività prende il
      // contatto dell'opportunità: così si vede anche nella scheda del cliente.
      // L'elenco carica le ultime 100: per una più vecchia si chiede al database.
      let contattoDellOpportunita: string | null = null;
      const oppScelta =
        opportunityId && opportunityId !== "none" ? opportunityId : null;
      if (
        oppScelta &&
        canViewMarketingOpportunities &&
        (!contactId || contactId === "none")
      ) {
        const inElenco = (
          opportunities as { id: string; contact_id?: string | null }[]
        ).find((o) => o.id === oppScelta);
        contattoDellOpportunita = inElenco?.contact_id ?? null;
        if (!contattoDellOpportunita) {
          const { data, error } = await supabase
            .from("marketing_opportunities")
            .select("contact_id")
            .eq("company_id", companyId)
            .is("deleted_at", null)
            .eq("id", oppScelta)
            .maybeSingle();
          if (error || !data)
            throw new Error(t("Verifica il collegamento all’opportunità."));
          contattoDellOpportunita =
            (data as { contact_id?: string | null } | null)?.contact_id ?? null;
        }
      }

      const links = collegamentiAttivita(
        {
          contactId,
          opportunityId,
          orderId,
          stockItemId,
          costId,
          ticketId,
        },
        contattoDellOpportunita,
      );
      const previousOrderId = task?.order_id ?? null;
      const newOfficeLink =
        !!links.order_id &&
        links.order_id !== previousOrderId &&
        (!task?.activity_scope || task.activity_scope === "generale");
      const activityScope =
        (!isEditing ? defaultActivityScope : undefined) ??
        (newOfficeLink ? "ufficio" : undefined);
      const payload: Omit<TablesInsert<"tasks">, "created_by"> = {
        ...(secondary.linked_documents?.length ? {linked_documents:secondary.linked_documents} : {}),
        ...(inizio ? { planned_start: inizio } : {}),
        ...(activityScope ? { activity_scope: activityScope } : {}),
        company_id: companyId,
        title: title.trim(),
        notes: notes.trim() || null,
        ...(isEditing && task?.status === status
          ? { status }
          : buildTaskStatusUpdate(status, statusOptions)),
        priority,
        due_date: scadenza || null,
        ufficio_id: officeId || null,
        assigned_to: assignedTo && assignedTo !== "none" ? assignedTo : null,
        ...links,
        category,
        estimated_hours: normalizedEstimatedHours,
        is_recurring: isRecurring && recurrenceRule !== "none",
        recurrence_rule:
          isRecurring && recurrenceRule !== "none" ? recurrenceRule : null,
        recurrence_end_date:
          isRecurring && recurrenceRule !== "none" && recurrenceEndDate
            ? format(recurrenceEndDate, "yyyy-MM-dd")
            : null,
      };

      if (isEditing && task?.id) {
        let write = supabase
          .from("tasks")
          .update({ ...payload, updated_at: new Date().toISOString() })
          .eq("id", task.id)
          .eq("company_id", companyId!);
        if (task.updated_at) write = write.eq("updated_at", task.updated_at);
        const { data, error } = await write.select("id").maybeSingle();
        if (error) throw error;
        if (!data)
          throw new Error(
            t(
              "Attività modificata o non più disponibile. Ricarica prima di riprovare.",
            ),
          );
        const changes = Object.fromEntries(
          Object.entries(payload).filter(
            ([key, value]) => (task as any)[key] !== value,
          ),
        );
        const statusChanged = typeof changes.status === "string";
        await logTaskActivity({
          companyId,
          userId: user.id,
          taskId: task.id,
          taskTitle: title.trim(),
          eventType: statusChanged
            ? getTaskStatusEventType(
                task.status,
                String(changes.status),
                statusOptions,
              )
            : "task_updated",
          description: statusChanged
            ? getTaskStatusTransitionDescription(
                task.status,
                String(changes.status),
                statusOptions,
              )
            : describeTaskChanges(changes),
          changes,
          beforeSnapshot: task as any,
          afterSnapshot: { ...(task as any), ...payload },
        });
        toast.success(t("Attività aggiornata"));
      } else {
        const createPayload = { ...payload, created_by: user.id,
          ...(anomaliaCommessa?.codice && !payload.is_recurring && checklistItems.length===0
            ? {verifica_sviluppo: anomaliaCommessa.codice} : {}),
        };
        const { data: createdTask, error } = await supabase
          .from("tasks")
          .insert(createPayload)
          .select("id, title")
          .single();
        if (error) throw error;
        if (!createdTask?.id)
          throw new Error(t("Creazione dell’attività non confermata."));
        if (checklistItems.length > 0) {
          const { error: checklistError } = await supabase
            .from("task_checklist_items")
            .insert(
              checklistItems.map((item, index) => ({
                task_id: createdTask.id,
                title: item,
                position: index,
              })) as any,
            );
          if (checklistError) {
            toast.warning(t("Attività creata, ma checklist non salvata"), {
              description: checklistError.message,
            });
          }
        }
        await logTaskActivity({
          companyId,
          userId: user.id,
          taskId: createdTask?.id,
          taskTitle: createdTask?.title || title.trim(),
          eventType: "task_created",
          description: "ha creato l'attività",
          afterSnapshot: createPayload,
        });
        toast.success(t("Attività creata"));
      }

      invalidateOfficeWorkspace(taskQueryClient, links.order_id);
      if (previousOrderId && previousOrderId !== links.order_id) {
        invalidateOfficeWorkspace(taskQueryClient, previousOrderId);
      }
      onSaved();
      if (ancora) {
        // Persona, date, commessa e priorità restano: di solito la prossima è dello stesso lavoro.
        setTitle(""); setNotes(""); setInitialChecklistItems([]); setChecklistDraft("");
        // Ore, ripetizione e documenti erano di quella appena creata.
        setEstimatedHours(""); setIsRecurring(false); setRecurrenceRule("none"); setRecurrenceEndDate(undefined);
        setSecondary({ planned_start: secondary.planned_start, ...(defaultLinks?.length ? { linked_documents: defaultLinks } : {}) });
        setCreate((n) => n + 1);
      } else onOpenChange(false);
    } catch (e: any) {
      toast.error(t("Errore"), { description: e.message });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  // A ogni salvataggio che lascia aperta la scheda il cursore torna sul titolo, quando i campi sono di nuovo attivi.
  const [create, setCreate] = useState(0);
  useEffect(() => { if (create && !saving) document.getElementById("title")?.focus(); }, [create, saving]);

  // Titolo o testo già scritti non si buttano via con un Esc o un tocco fuori.
  const chiudi = async () => {
    if (savingRef.current) return;
    const sporca = !officeReadOnly && (isEditing
      ? title !== (task?.title ?? "") || notes !== (task?.notes ?? "") || status !== (task?.status || "da_fare") || priority !== prioritaNota(task?.priority)
      : !!(title.trim() || notes.trim() || checklistDraft.trim() || initialChecklistItems.length));
    if (sporca && !await confirm({ title: t("Uscire senza salvare?"), description: t("Le modifiche che hai fatto andranno perse."),
      confirmLabel: t("Esci senza salvare"), cancelLabel: t("Continua a modificare"), variant: "destructive" })) return;
    onOpenChange(false);
  };

  const handleDelete = async () => {
    if (savingRef.current || !task?.id || !companyId || !user || officeReadOnly)
      return;
    savingRef.current = true;
    setSaving(true);
    try {
      let write = supabase
        .from("tasks")
        .delete()
        .eq("id", task.id)
        .eq("company_id", companyId!);
      if (task.updated_at) write = write.eq("updated_at", task.updated_at);
      const { data, error } = await write.select("id").maybeSingle();
      if (error) throw error;
      if (!data)
        throw new Error(
          t(
            "Attività modificata o non più disponibile. Ricarica prima di riprovare.",
          ),
        );
      await logTaskActivity({
        companyId,
        userId: user?.id,
        taskId: task.id,
        taskTitle: task.title,
        eventType: "task_deleted",
        description: "ha eliminato l'attività",
        beforeSnapshot: task as any,
        importance: "high",
      });

      toast.success(t("Attività eliminata"));
      onSaved();
      onOpenChange(false);
    } catch (e: any) {
      toast.error(t("Errore"), { description: e.message });
    } finally {
      savingRef.current = false;
      setSaving(false);
      setDeleteConfirmOpen(false);
    }
  };

  const commessa = (canViewOrders || task?.order_id || defaultOrderId) && (
                <TaskOrderLink
                  compatto={leggera}
                  companyId={companyId}
                  value={orderId}
                  onChange={setOrderId}
                  disabled={saving || officeReadOnly || !canEditOrders}
                  fixed={
                    !!defaultOrderId ||
                    (!!task?.order_id &&
                      task.activity_scope !== undefined &&
                      task.activity_scope !== "generale")
                  }
                />
              );

  // Creata da una colonna della bacheca: lo stato già scelto si vede subito, non dentro le opzioni.
  const statoInVista = leggera && !!task?.status && statusOptions.find((s) => s.value === task.status)?.stage !== "todo";
  const statoScelto = statusOptions.find((s) => s.value === status);
  const sceltaStato = (
    <Select value={status} onValueChange={setStatus}>
      <SelectTrigger id={`${fieldId}-status`}>
        {statoInVista && statoScelto && <span aria-hidden className={cn("size-2 shrink-0 rounded-full", TASK_STATUS_TONE_CLASSES[statoScelto.tone].dot)} />}
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {statusOptions.map((s) => (
          <SelectItem key={s.value} value={s.value}>
            {t(s.label)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const aParole = (
    <div className="flex items-start gap-2">
      <Label htmlFor="task-ai-brief" className="sr-only">
        {t("Assistente AI")}
      </Label>
      <Textarea
        id="task-ai-brief"
        value={aiBrief}
        onChange={(e) => setAiBrief(e.target.value)}
        /* L'esempio serve in italiano: «domani» e «ore» nelle altre lingue non si riconoscono. */
        placeholder={(dateFnsCampo()?.code ?? "it") === "it" ? "A parole: «Luigi, montaggio finestre domani, 4 ore»" : t("Descrivi l’attività a parole")}
        rows={1}
        className="min-h-9 resize-none py-2 text-sm"
        maxLength={800}
      />
      <Button
        type="button"
        variant="outline"
        className="h-10 shrink-0 gap-1.5"
        onClick={applySmartDraft}
      >
        <Sparkles className="h-4 w-4" />
        {t("Compila")}
      </Button>
    </div>
  );
  const checklist = (
    <div className="space-y-2">
      <Label className="flex items-center gap-1.5">
        <ListChecks className="h-3.5 w-3.5 text-muted-foreground" />
        {t("Checklist iniziale")}
      </Label>
      <div>
        {initialChecklistItems.length > 0 && (
          <div className="mb-1.5">
            {initialChecklistItems.map((item, index) => (
              <div
                key={`checklist-${index}`}
                className="flex items-center gap-1.5 rounded-md ps-1 hover:bg-muted/50"
              >
                <span
                  aria-hidden="true"
                  className="size-4 shrink-0 rounded-sm border border-muted-foreground/50"
                />
                <Input
                  aria-label={t("Elemento checklist {n}", {
                    n: index + 1,
                  })}
                  value={item}
                  onChange={(e) =>
                    updateInitialChecklistItem(
                      index,
                      e.target.value,
                    )
                  }
                  className="h-9 border-0 bg-transparent px-1 text-sm shadow-none focus-visible:ring-1 sm:h-8"
                  maxLength={200}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  aria-label={t(
                    "Rimuovi elemento checklist {n}",
                    { n: index + 1 },
                  )}
                  onClick={() =>
                    removeInitialChecklistItem(index)
                  }
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <Input
            id="initial-checklist-item"
            aria-label={t("Testo del nuovo elemento checklist")}
            value={checklistDraft}
            onChange={(e) => setChecklistDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addInitialChecklistItem();
              }
            }}
            placeholder={t("Aggiungi elemento checklist...")}
            className="h-10"
            maxLength={200}
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="size-10 shrink-0"
            aria-label={t("Aggiungi elemento alla checklist")}
            onClick={addInitialChecklistItem}
            disabled={!checklistDraft.trim()}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
  const erroreElenchi = lookupErrors.length > 0 && (
    <div role="alert" className="text-sm text-destructive">
      {t("Alcuni collegamenti non sono disponibili.")}
      <Button
        variant="link"
        type="button"
        onClick={() =>
          lookupErrors.forEach((query) => void query.refetch())
        }
      >
        {t("Riprova")}
      </Button>
    </div>
  );
  const sceltaArticolo = (
    <Select
      value={stockItemId}
      onValueChange={setStockItemId}
    >
      <SelectTrigger id={`${fieldId}-stock`}>
        <SelectValue placeholder={t("Seleziona articolo")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">{t("Nessuno")}</SelectItem>
        {stockItems.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {s.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const sceltaCosto = (
    <Select value={costId} onValueChange={setCostId}>
      <SelectTrigger id={`${fieldId}-cost`}>
        <SelectValue placeholder={t("Seleziona costo")} />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="none">{t("Nessuno")}</SelectItem>
        {costs.map((c) => (
          <SelectItem key={c.id} value={c.id}>
            {c.name} (€{c.amount})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
  const collegamentiCrm = (
    <>
      {canViewMarketingContacts && (
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-contact`}>
            {t("Contatto collegato")}
          </Label>
          <Select value={contactId} onValueChange={setContactId}>
            <SelectTrigger id={`${fieldId}-contact`}>
              <SelectValue placeholder={t("Seleziona contatto")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t("Nessuno")}</SelectItem>
              {contacts.map((c: any) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.first_name} {c.last_name || ""}{" "}
                  {c.email ? `(${c.email})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {canViewMarketingOpportunities && (
        <div className="space-y-2">
          <Label htmlFor={`${fieldId}-opportunity`}>
            {t("Opportunità collegata")}
          </Label>
          <Select
            value={opportunityId}
            onValueChange={setOpportunityId}
          >
            <SelectTrigger id={`${fieldId}-opportunity`}>
              <SelectValue
                placeholder={t("Seleziona opportunità")}
              />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">{t("Nessuna")}</SelectItem>
              {opportunities.map((o: any) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name} {o.value > 0 ? `(€${o.value})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </>
  );

  const personaScelta = assignedTo && assignedTo !== "none" ? assignedTo : "";
  const areeMie = (offices.data ?? []).filter(
    (o) => officeAdmin || o.membri.includes(user?.id ?? ""),
  );
  const moduloNuova = (
    <div className="task-editor-main task-create-grid">
      <div className="task-create-cosa">
        <div className="space-y-1.5">
          <Label htmlFor="title">{t("Titolo *")}</Label>
          <Input
            required
            id="title"
            className="h-11 text-base font-semibold sm:text-base"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={200}
            autoFocus
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing || event.repeat) return;
              event.preventDefault();
              void handleSave();
            }}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="notes">{t("Descrizione")}</Label>
          <Textarea
            id="notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t("Dettagli aggiuntivi...")}
            rows={4}
            maxLength={1000}
          />
        </div>
      </div>

      <div className="task-props task-create-chi">
        <TaskAssignmentFields
          icons
          creazione
          offices={areeMie}
          people={assigneeOptions.map((u) => ({
            id: u.id,
            name: [u.first_name, u.last_name].filter(Boolean).join(" ") || t("Nome non disponibile"),
          }))}
          userId={user?.id}
          officeId={officeId}
          assigneeId={personaScelta}
          onOfficeChange={(id) => {
            setOfficeId(id);
            // Il responsabile deve far parte dell'area: se non c'è, si sceglie da capo.
            if (id && !areeMie.find((o) => o.id === id)?.membri.includes(personaScelta)) setAssignedTo("");
          }}
          onAssigneeChange={setAssignedTo}
          canAssignOthers={!onlyAssigned}
          loading={offices.isLoading}
          error={offices.isError}
          onRetry={() => void offices.refetch()}
          manageOffices={officeAdmin}
        />
        {/* Le voci qui sotto vengono dopo persona e area, che hanno un ordine loro (order-1 e order-7). */}
        <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-due`}><CalendarDays size={16} aria-hidden />{t("Scadenza")}</Label>
          <div className="min-w-0 space-y-1.5">
            <CampoData id={`${fieldId}-due`} valore={dueDate} onChange={setDueDate} vuoto={t("Senza data")} />
            {!dueDate && <div className="flex flex-wrap gap-1">
              {[0, 1, 7].map((giorni) => (
                <Button key={giorni} type="button" variant="outline" className="h-7 min-h-0 rounded-full px-2.5 text-xs font-normal"
                  onClick={() => setDueDate(addDays(new Date(), giorni))}>
                  {giorni === 0 ? t("Oggi") : giorni === 1 ? t("Domani") : format(addDays(new Date(), 7), "EEE d MMM", { locale: dateFnsCampo() })}
                </Button>
              ))}
            </div>}
          </div>
        </div>
        {commessa && <div className="task-prop order-8">
          <span><HardHat size={16} aria-hidden />{t("Commessa")}</span>
          {/* Da una commessa il nome è già noto: si scrive subito, senza rileggerla. */}
          {defaultOrderId && contesto
            ? <p className="task-create-data min-w-0 rounded-xl border bg-muted/50 text-sm" title={contesto}><span className="truncate">{contesto}</span></p>
            : commessa}
        </div>}
        {/* Chi arriva dalla scheda di un cliente o di un'opportunità ce l'ha già: allora si cambia dalle altre opzioni. */}
        {conCliente && <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-cliente`}><User size={16} aria-hidden />{t("Cliente")}</Label>
          <CollegaAttivitaPicker id={`${fieldId}-cliente`} companyId={companyId} valore={cliente} disabled={saving || officeReadOnly}
            allowContacts={canViewMarketingContacts} allowOpportunities={canViewMarketingOpportunities}
            onChange={(scelto) => {
              setCliente(scelto);
              setContactId(scelto?.tipo === "contatto" ? scelto.id : "");
              setOpportunityId(scelto?.tipo === "opportunita" ? scelto.id : "");
            }} />
        </div>}
        <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-start`}><CalendarClock size={16} aria-hidden />{t("Inizio")}</Label>
          <div className="min-w-0">
            <CampoData id={`${fieldId}-start`} valore={inizio ? parseISO(inizio) : undefined} vuoto={t("Senza data")}
              onChange={(giorno) => setSecondary({ ...secondary, planned_start: giorno ? format(giorno, "yyyy-MM-dd") : null })} />
            {dateSbagliate && <p role="alert" className="pt-1 text-xs text-destructive">{t("La scadenza è prima dell’inizio")}</p>}
          </div>
        </div>
        <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-priority`}><Flag size={16} aria-hidden />{t("Priorità")}</Label>
          <Select value={priority} onValueChange={setPriority}>
            <SelectTrigger id={`${fieldId}-priority`}><SelectValue /></SelectTrigger>
            <SelectContent>
              {PRIORITIES.map((p) => <SelectItem key={p.value} value={p.value}>{t(p.label)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {statoInVista && <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-status`}><CircleDot size={16} aria-hidden />{t("Stato iniziale")}</Label>
          {sceltaStato}
        </div>}
        <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-category`}><ListChecks size={16} aria-hidden />{t("Categoria")}</Label>
          <Select value={category} onValueChange={(v) => { setCategory(v); setStockItemId(""); setCostId(""); }}>
            <SelectTrigger id={`${fieldId}-category`}><SelectValue /></SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((c) => <SelectItem key={c.value} value={c.value}>{t(c.label)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {category === "magazzino" && <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-stock`}><Package size={16} aria-hidden />{t("Articolo")}</Label>
          {sceltaArticolo}
        </div>}
        {category === "costi" && <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-cost`}><Receipt size={16} aria-hidden />{t("Costo")}</Label>
          {sceltaCosto}
        </div>}
        <div className="task-prop order-8">
          <Label htmlFor="estimated-hours"><Clock size={16} aria-hidden />{t("Stima ore")}</Label>
          <Input id="estimated-hours" type="number" inputMode="decimal" min="0" step="0.25"
            value={estimatedHours} onChange={(e) => setEstimatedHours(e.target.value)} />
        </div>
        <div className="task-prop order-8">
          <Label htmlFor={`${fieldId}-recurrence-rule`}><RefreshCw size={16} aria-hidden />{t("Ripetizione")}</Label>
          <div className="min-w-0 space-y-1.5">
            <Select value={isRecurring ? recurrenceRule : "none"}
              onValueChange={(regola) => { setRecurrenceRule(regola); setIsRecurring(regola !== "none"); }}>
              <SelectTrigger id={`${fieldId}-recurrence-rule`}><SelectValue /></SelectTrigger>
              <SelectContent>
                {RECURRENCE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{t(o.label)}</SelectItem>)}
              </SelectContent>
            </Select>
            {isRecurring && <div>
              <Label htmlFor={`${fieldId}-recurrence-end`} className="text-xs text-muted-foreground">{t("Termina il (opz.)")}</Label>
              <CampoData id={`${fieldId}-recurrence-end`} valore={recurrenceEndDate} onChange={setRecurrenceEndDate} vuoto={t("Nessuna fine")} />
            </div>}
          </div>
        </div>
      </div>

      <div className="task-create-resto">
        {checklist}
        <div className="task-lines min-w-0 empty:hidden">
          {companyId && !officeReadOnly && <TaskLinks company={companyId} patch={secondary} change={setSecondary} />}
        </div>
        <button
          type="button"
          className="flex w-fit items-center gap-2 rounded-lg py-1 text-sm font-medium text-muted-foreground hover:text-foreground"
          aria-expanded={advancedOpen}
          onClick={() => setAdvancedOpen((value) => !value)}
        >
          {t("Altre opzioni")}
          <ChevronDown className={cn("h-4 w-4 transition-transform", advancedOpen && "rotate-180")} />
        </button>
        {advancedOpen && <div className="space-y-3">
          {!isMobile && aParole}
          {!statoInVista && <div className="space-y-2">
            <Label htmlFor={`${fieldId}-status`}>{t("Stato iniziale")}</Label>
            {sceltaStato}
          </div>}
          {!conCliente && collegamentiCrm}
        </div>}
        {erroreElenchi}
      </div>
    </div>
  );

  return (
    <>
      <TaskWorkspaceDialog create={leggera} editing={false} expanded={false} chat={false}
        open={open}
        onOpenChange={(next) => {
          if (!next) void chiudi();
        }}
      >

          <DialogHeader>
            <div className="flex items-start justify-between gap-2 pr-6">
              <div>
                <DialogTitle>
                  {isEditing ? t("Modifica Attività") : t(leggera ? "Nuova attività" : "Nuova Attività")}
                </DialogTitle>
                {leggera && contesto && <p className="mt-0.5 break-words text-xs text-muted-foreground">{contesto}</p>}
                <DialogDescription className="sr-only">
                  {isEditing
                    ? t("Modifica i dettagli dell'attività")
                    : t("Compila i campi per creare una nuova attività")}
                </DialogDescription>
              </div>
              {!isEditing && !isMobile && (
                <TaskTemplatePicker
                  currentTitle={title}
                  currentNotes={notes}
                  currentStatus={status}
                  currentPriority={priority}
                  currentCategory={category}
                  currentEstimatedHours={
                    estimatedHours
                      ? Number(estimatedHours.replace(",", "."))
                      : null
                  }
                  currentChecklistItems={initialChecklistItems}
                  statusOptions={statusOptions}
                  onApply={(tpl) => {
                    setAdvancedOpen(true);
                    if (tpl.title) setTitle(tpl.title);
                    if (tpl.notes) setNotes(tpl.notes);
                    if (tpl.status) setStatus(tpl.status);
                    setPriority(tpl.priority);
                    setCategory(tpl.category);
                    if (tpl.estimated_hours != null)
                      setEstimatedHours(String(tpl.estimated_hours));
                    if (tpl.checklist_items)
                      setInitialChecklistItems(tpl.checklist_items);
                  }}
                />
              )}
            </div>
          </DialogHeader>

          <fieldset
            disabled={saving || officeReadOnly}
            aria-busy={saving}
            className="contents"
          >
            {leggera ? moduloNuova : <div className="grid gap-3 py-1 max-sm:py-0">
              <div className="space-y-2">
                <Label htmlFor="title">{t("Titolo *")}</Label>
                {!isEditing && defaultActivityScope === "ufficio" && (
                  <p className="text-xs text-primary">
                    {t("Attività d’ufficio · collegata alla commessa corrente")}
                  </p>
                )}
                <Input
                  required
                  id="title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("Es. Ordinare prodotto X")}
                  maxLength={200}
                  autoFocus={!isEditing}
                  onKeyDown={(event) => {
                    if (
                      !isEditing &&
                      event.key === "Enter" &&
                      !event.nativeEvent.isComposing &&
                      !event.repeat
                    ) {
                      event.preventDefault();
                      void handleSave();
                    }
                  }}
                />
              </div>

              <div className="contents">
              <div className="space-y-2">
                <Label htmlFor={`${fieldId}-assignee`}>{t("Assegna a")}</Label>
                {/* Mobile: basta il menu qui sotto (dentro ci sono «Nessuno», te e il team). */}
                <div className="hidden sm:grid grid-cols-3 gap-2">
                  <Button
                    type="button"
                    variant={assignMode === "me" ? "scelta" : "outline"}
                    className="gap-1.5"
                    aria-pressed={assignMode === "me"}
                    onClick={() => setAssignMode("me")}
                    disabled={!user?.id}
                  >
                    <User className="h-4 w-4" />
                    {t("Per me")}
                  </Button>
                  <Button
                    type="button"
                    variant={assignMode === "team" ? "scelta" : "outline"}
                    className="gap-1.5"
                    aria-pressed={assignMode === "team"}
                    onClick={() => setAssignMode("team")}
                    disabled={onlyAssigned || teamAssigneeOptions.length === 0}
                  >
                    <Users className="h-4 w-4" />
                    {t("Persona")}
                  </Button>
                  <Button
                    type="button"
                    variant={
                      assignMode === "unassigned" ? "scelta" : "outline"
                    }
                    className="gap-1.5"
                    aria-pressed={assignMode === "unassigned"}
                    onClick={() => setAssignMode("unassigned")}
                    disabled={onlyAssigned}
                  >
                    <UserX className="h-4 w-4" />
                    {t("Da assegnare")}
                  </Button>
                </div>
                <Select
                  value={assignedTo || "none"}
                  onValueChange={setAssignedTo}
                  disabled={onlyAssigned}
                >
                  <SelectTrigger id={`${fieldId}-assignee`}>
                    <SelectValue placeholder={t("Nessun assegnatario")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">{t("Nessuno")}</SelectItem>
                    {assigneeOptions.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.first_name} {u.last_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor={`${fieldId}-priority`}>{t("Priorità")}</Label>
                  <Select value={priority} onValueChange={setPriority}>
                    <SelectTrigger id={`${fieldId}-priority`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PRIORITIES.map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {t(p.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`${fieldId}-due`}>{t("Scadenza")}</Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        id={`${fieldId}-due`}
                        variant="outline"
                        className={cn(
                          "justify-start text-left font-normal",
                          "w-full",
                          !dueDate && "text-muted-foreground",
                        )}
                      >
                        <CalendarDays className="mr-2 h-4 w-4" />
                        {dueDate
                          ? dataBreve(format(dueDate, "yyyy-MM-dd"))
                          : isMobile
                            ? t("Data")
                            : t("Seleziona data")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={dueDate}
                        onSelect={setDueDate}
                        locale={dateFnsCampo()}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
              </div>
              {workspace && companyId && !isEditing && !officeReadOnly && (
                <fieldset disabled={saving} className="task-lines mx-2 min-w-0 empty:hidden">
                  <TaskLinks company={companyId} patch={secondary} change={setSecondary}/>
                </fieldset>
              )}
              {commessa}

              <div className="rounded-md border bg-muted/20">
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left"
                  aria-expanded={advancedOpen}
                  onClick={() => setAdvancedOpen((value) => !value)}
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    <Link2 className="h-4 w-4 text-muted-foreground" />
                    {t("Collegamenti e opzioni")}
                  </span>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-muted-foreground transition-transform",
                      advancedOpen && "rotate-180",
                    )}
                  />
                </button>
              </div>

              {advancedOpen && (
                <div className="space-y-4 rounded-md border p-3">
                  {!isEditing && !isMobile && aParole}

                  <div className="space-y-2">
                    <Label htmlFor="notes">{t("Note")}</Label>
                    <Textarea
                      id="notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder={t("Dettagli aggiuntivi...")}
                      rows={2}
                      maxLength={1000}
                      className="max-sm:min-h-[60px]"
                    />
                  </div>

                  {!isEditing && checklist}

                  <div className="space-y-2">
                    <Label htmlFor={`${fieldId}-office`}>
                      {t("Area / Ufficio")}
                    </Label>
                    <Select
                      value={officeId || "none"}
                      onValueChange={(value) => {
                        setOfficeId(value === "none" ? "" : value);
                        setAssignedTo("none");
                      }}
                    >
                      <SelectTrigger id={`${fieldId}-office`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">
                          {t("Attività individuale")}
                        </SelectItem>
                        {(offices.data ?? [])
                          .filter(
                            (o) =>
                              officeAdmin || o.membri.includes(user?.id ?? ""),
                          )
                          .map((o) => (
                            <SelectItem key={o.id} value={o.id}>
                              {o.nome}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    {offices.isError && (
                      <p role="alert">
                        {t(
                          "Impossibile caricare le aree. Riprova prima di assegnare.",
                        )}
                      </p>
                    )}
                    {isEditing &&
                      officeId &&
                      !officeReadOnly &&
                      !task?.completed_at &&
                      (!task?.assigned_to ||
                        task?.assigned_to === user?.id) && (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={async () => {
                            const { error } = await supabase.rpc(
                              "attivita_prendi_in_carico" as never,
                              {
                                p_task: task?.id,
                                p_rilascia: !!task?.assigned_to,
                              } as never,
                            );
                            if (error) toast.error(error.message);
                            else {
                              onSaved();
                              onOpenChange(false);
                            }
                          }}
                        >
                          {task?.assigned_to
                            ? t("Rilascia all’area")
                            : t("Me ne occupo io")}
                        </Button>
                      )}
                    {officeId && (
                      <p className="text-xs text-muted-foreground">
                        {t(
                          "Condivisa con l’area nei limiti dei permessi. Senza persona assegnata è disponibile per la presa in carico.",
                        )}
                      </p>
                    )}
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-2">
                      <Label htmlFor={`${fieldId}-category`}>
                        {t("Categoria")}
                      </Label>
                      <Select
                        value={category}
                        onValueChange={(v) => {
                          setCategory(v);
                          setStockItemId("");
                          setCostId("");
                          setContactId("");
                          setOpportunityId("");
                        }}
                      >
                        <SelectTrigger id={`${fieldId}-category`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {CATEGORIES.map((c) => (
                            <SelectItem key={c.value} value={c.value}>
                              {t(c.label)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor={`${fieldId}-status`}>
                        {isEditing ? t("Stato") : t("Stato iniziale")}
                      </Label>
                      {sceltaStato}
                    </div>
                    <div className="space-y-2">
                      <Label
                        htmlFor="estimated-hours"
                        className="flex items-center gap-1.5"
                      >
                        <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                        {t("Stima ore")}
                      </Label>
                      <Input
                        id="estimated-hours"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.25"
                        value={estimatedHours}
                        onChange={(e) => setEstimatedHours(e.target.value)}
                        placeholder={t("Es. 2.5")}
                      />
                    </div>
                  </div>
                  {erroreElenchi}
                  {/* Ripetizione */}
                  <div className="space-y-2 border rounded-md p-3 bg-muted/20">
                    <div className="flex items-center justify-between">
                      <Label
                        htmlFor={`${fieldId}-recurring`}
                        className="flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
                        {t("Ripetizione")}
                      </Label>
                      <button
                        type="button"
                        role="switch"
                        id={`${fieldId}-recurring`}
                        aria-checked={isRecurring}
                        onClick={() => setIsRecurring((v) => !v)}
                        className={cn(
                          "relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors",
                          isRecurring ? "bg-primary" : "bg-input",
                        )}
                      >
                        <span
                          className={cn(
                            "pointer-events-none inline-block h-4 w-4 rounded-full bg-background shadow-lg transition-transform",
                            isRecurring ? "translate-x-4" : "translate-x-0",
                          )}
                        />
                      </button>
                    </div>
                    {isRecurring && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1">
                          <Label
                            htmlFor={`${fieldId}-recurrence-rule`}
                            className="text-xs text-muted-foreground"
                          >
                            {t("Ogni")}
                          </Label>
                          <Select
                            value={recurrenceRule}
                            onValueChange={setRecurrenceRule}
                          >
                            <SelectTrigger
                              id={`${fieldId}-recurrence-rule`}
                              className="h-8 text-sm"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {RECURRENCE_OPTIONS.filter(
                                (o) => o.value !== "none",
                              ).map((o) => (
                                <SelectItem key={o.value} value={o.value}>
                                  {t(o.label)}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label
                            htmlFor={`${fieldId}-recurrence-end`}
                            className="text-xs text-muted-foreground"
                          >
                            {t("Termina il (opz.)")}
                          </Label>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                id={`${fieldId}-recurrence-end`}
                                variant="outline"
                                size="sm"
                                className={cn(
                                  "w-full justify-start font-normal h-8 text-sm",
                                  !recurrenceEndDate && "text-muted-foreground",
                                )}
                              >
                                <CalendarDays className="mr-1.5 h-3.5 w-3.5" />
                                {recurrenceEndDate
                                  ? format(recurrenceEndDate, "dd/MM/yy")
                                  : t("Nessuna fine")}
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent
                              className="w-auto p-0"
                              align="start"
                            >
                              <Calendar
                                mode="single"
                                selected={recurrenceEndDate}
                                onSelect={setRecurrenceEndDate}
                                locale={dateFnsCampo()}
                              />
                              {recurrenceEndDate && (
                                <div className="p-2 border-t">
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="w-full text-xs"
                                    onClick={() =>
                                      setRecurrenceEndDate(undefined)
                                    }
                                  >
                                    {t("Rimuovi data fine")}
                                  </Button>
                                </div>
                              )}
                            </PopoverContent>
                          </Popover>
                        </div>
                      </div>
                    )}
                  </div>

                  {category === "magazzino" && (
                    <div className="space-y-2">
                      <Label htmlFor={`${fieldId}-stock`}>
                        {t("Articolo magazzino")}
                      </Label>
                      {sceltaArticolo}
                    </div>
                  )}

                  {category === "costi" && (
                    <div className="space-y-2">
                      <Label htmlFor={`${fieldId}-cost`}>
                        {t("Costo collegato")}
                      </Label>
                      {sceltaCosto}
                    </div>
                  )}

                  {collegamentiCrm}
                </div>
              )}

              {/* v8.6.113 — Custom fields task. Visibile solo in editing. */}
              {isEditing && task?.id && (
                <div className="pt-3 border-t">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">
                    {t("Campi personalizzati")}
                  </p>
                  <EntityCustomFieldsSection
                    entityType="task"
                    entityId={task.id}
                  />
                </div>
              )}
            </div>}
          </fieldset>
          <DialogFooter className="gap-2">
            {isEditing && !officeReadOnly && (
              <Button
                variant="destructive"
                onClick={() => setDeleteConfirmOpen(true)}
                disabled={saving}
                className="sm:mr-auto"
              >
                <Trash2 className="h-4 w-4 mr-2" />
                {t("Elimina")}
              </Button>
            )}
            <Button
              variant="outline"
              className={leggera ? "max-sm:hidden" : undefined}
              onClick={() => void chiudi()}
              disabled={saving}
            >
              {t("Annulla")}
            </Button>
            {leggera && !anomaliaCommessa && <Button variant="outline" className="max-sm:!flex-[1.35] max-sm:whitespace-nowrap max-sm:px-2 max-sm:text-[13px]" onClick={() => void handleSave(true)} disabled={saving || officeReadOnly || !title.trim()}
              title={t("Salva questa e ne apri subito un’altra")}>{t("Crea e aggiungi un’altra")}</Button>}
            <Button
              onClick={() => void handleSave()}
              disabled={saving || officeReadOnly || !title.trim()}
            >
              {saving
                ? t("Salvataggio...")
                : isEditing
                  ? isMobile
                    ? t("Salva")
                    : t("Salva modifiche")
                  : t("Crea attività")}
            </Button>
          </DialogFooter>
      </TaskWorkspaceDialog>
      <AlertDialog
        open={deleteConfirmOpen}
        onOpenChange={(next) => {
          if (!savingRef.current) setDeleteConfirmOpen(next);
        }}
      >
        <AlertDialogContent {...deleteFocusReturn}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare l’attività?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("L’attività «{titolo}» verrà eliminata definitivamente.", {
                titolo: task?.title ?? "",
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>
              {t("Annulla")}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={saving}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {saving ? t("Eliminazione...") : t("Elimina definitivamente")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
