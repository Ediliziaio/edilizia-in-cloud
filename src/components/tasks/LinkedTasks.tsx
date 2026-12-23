import { useMemo, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import {
  Plus,
  CheckSquare,
  CalendarDays,
  AlertTriangle,
  Lock,
  Building2,
  Wallet,
  ChevronDown,
  User,
} from "lucide-react";
import { format, isPast, parseISO } from "date-fns";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { TaskDialog } from "./TaskDialog";
import { aggiornaAgendaSchede } from "@/lib/opportunitaAgenda";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "sonner";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface LinkedTasksProps {
  orderId?: string;
  stockItemId?: string;
  costId?: string;
  contactId?: string;
  opportunityId?: string;
  ticketId?: string;
  category: string;
  companyId?: string;
  /** Dentro un pannello che ha già la sua intestazione (es. sidebar contatto):
   *  niente Card/header propri, layout compatto senza doppio titolo. */
  embedded?: boolean;
  /** Una riga sola finché non ci sono attività: «Attività · nessuna · Aggiungi».
   *  L'elenco compare sotto solo quando c'è qualcosa (commessa, Lavorazioni). */
  compatta?: boolean;
  editable?: boolean;
  excludeOffice?: boolean;
  title?: string;
  description?: string;
}

// Il passo che deve chiudersi prima (flusso di lavoro commessa): serve il
// titolo, altrimenti "In attesa" non dice di CHI si sta aspettando.
const SELECT_TASK =
  "*, assigned:profiles!tasks_assigned_to_fkey(first_name, last_name), ufficio:company_uffici!tasks_ufficio_id_fkey(nome)";

// PostgREST non espone sempre l'auto-relazione tasks -> tasks nella cache.
// Carichiamo i predecessori in un'unica query, sempre nell'azienda corrente.
async function withDependencies<
  T extends { bloccata_da_task_id?: string | null },
>(tasks: T[], companyId: string) {
  const ids = [
    ...new Set(
      tasks
        .map((task) => task.bloccata_da_task_id)
        .filter((id): id is string => !!id),
    ),
  ];
  if (!ids.length)
    return tasks.map((task): T & { bloccata_da: null } => ({
      ...task,
      bloccata_da: null,
    }));
  const { data, error } = await supabase
    .from("tasks")
    .select("id,title")
    .eq("company_id", companyId)
    .in("id", ids);
  if (error) throw error;
  const byId = new Map((data ?? []).map((task) => [task.id, task]));
  return tasks.map((task) => ({
    ...task,
    bloccata_da: byId.get(task.bloccata_da_task_id ?? "") ?? null,
  }));
}

const PRIORITY_COLORS: Record<string, string> = {
  bassa: "bg-muted text-muted-foreground",
  normale: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  alta: "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400",
  urgente: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
};

const PRIORITY_LABELS: Record<string, string> = { bassa: "Bassa", normale: "Normale", alta: "Alta", urgente: "Urgente" };

export function LinkedTasks({
  orderId,
  stockItemId,
  costId,
  contactId,
  opportunityId,
  ticketId,
  category,
  companyId: propCompanyId,
  embedded,
  compatta,
  editable = true,
  excludeOffice = false,
  title: titoloProp,
  description,
}: LinkedTasksProps) {
  const tr = useT();
  const title = titoloProp ?? tr("Attività");
  const { effectiveCompany, user } = useAuth();
  const companyId = propCompanyId || effectiveCompany?.id;
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<any>(null);
  const [expanded, setExpanded] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);

  const filterKey = orderId
    ? `order-${orderId}`
    : stockItemId
      ? `stock-${stockItemId}`
      : costId
        ? `cost-${costId}`
        : contactId
          ? `contact-${contactId}`
          : opportunityId
            ? `opp-${opportunityId}`
            : ticketId
              ? `ticket-${ticketId}`
              : "none";

  const {
    data: allTasks = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [...queryKeys.tasks.linked(filterKey), companyId, excludeOffice],
    queryFn: async () => {
      if (!companyId) return [];

      if (contactId) {
        // Load tasks for this contact + tasks linked to any opportunity of this contact
        const [contactRes, oppsRes] = await Promise.all([
          supabase
            .from("tasks")
            .select(SELECT_TASK)
            .eq("company_id", companyId)
            .eq("contact_id", contactId)
            .order("created_at", { ascending: false }),
          supabase
            .from("marketing_opportunities")
            .select("id")
            .eq("contact_id", contactId)
            .eq("company_id", companyId),
        ]);
        if (contactRes.error) throw contactRes.error;
        const oppIds = (oppsRes.data || []).map((o: any) => o.id);
        let oppTasks: any[] = [];
        if (oppIds.length > 0) {
          const { data, error } = await supabase
            .from("tasks")
            .select(SELECT_TASK)
            .eq("company_id", companyId)
            .in("opportunity_id", oppIds)
            .order("created_at", { ascending: false });
          if (error) throw error;
          oppTasks = data || [];
        }
        // Merge and deduplicate
        const allTasks = [...(contactRes.data || []), ...oppTasks];
        const seen = new Set<string>();
        return withDependencies(
          allTasks.filter((t) => {
            if (seen.has(t.id)) return false;
            seen.add(t.id);
            return true;
          }),
          companyId,
        );
      }

      if (opportunityId) {
        // Load tasks for this opportunity + generic tasks of the linked contact
        const oppRes = await supabase
          .from("tasks")
          .select(SELECT_TASK)
          .eq("company_id", companyId)
          .eq("opportunity_id", opportunityId)
          .order("created_at", { ascending: false });
        if (oppRes.error) throw oppRes.error;

        // Find the contact_id from the opportunity
        const { data: opp, error: erroreScheda } = await supabase
          .from("marketing_opportunities")
          .select("contact_id")
          .eq("id", opportunityId)
          .eq("company_id", companyId)
          .maybeSingle();
        if (erroreScheda) throw erroreScheda;

        let contactTasks: any[] = [];
        if (opp?.contact_id) {
          const { data, error } = await supabase
            .from("tasks")
            .select(SELECT_TASK)
            .eq("company_id", companyId)
            .eq("contact_id", opp.contact_id)
            .is("opportunity_id", null)
            .order("created_at", { ascending: false });
          if (error) throw error;
          contactTasks = data || [];
        }
        const allTasks = [...(oppRes.data || []), ...contactTasks];
        const seen = new Set<string>();
        return withDependencies(
          allTasks.filter((t) => {
            if (seen.has(t.id)) return false;
            seen.add(t.id);
            return true;
          }),
          companyId,
        );
      }

      let query = supabase
        .from("tasks")
        .select(SELECT_TASK)
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });

      if (orderId) query = query.eq("order_id", orderId);
      else if (stockItemId) query = query.eq("stock_item_id", stockItemId);
      else if (costId) query = query.eq("cost_id", costId);
      else if (ticketId) {
        if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(ticketId)) return [];
        const secondary = await supabase.from("tasks").select(SELECT_TASK).eq("company_id",companyId)
          .contains("linked_documents",JSON.stringify([{kind:"tickets",id:ticketId}]));
        if (secondary.error && !["42703","PGRST204"].includes(secondary.error.code)) throw secondary.error;
        const direct = await query.or("ticket_id.eq." + ticketId + ",and(source_kind.eq.tickets,source_id.eq." + ticketId + ")");
        if (direct.error) throw direct.error;
        const unique=new Map([...(direct.data??[]),...(secondary.data??[])].map(t=>[t.id,t]));
        return withDependencies([...unique.values()],companyId);
      }
      else return [];

      const { data, error } = await query;
      if (error) throw error;
      return withDependencies(data || [], companyId);
    },
    enabled:
      !!companyId &&
      !!(
        orderId ||
        stockItemId ||
        costId ||
        contactId ||
        opportunityId ||
        ticketId
      ),
  });

  const tasks = excludeOffice
    ? allTasks.filter((t: any) => t.activity_scope !== "ufficio")
    : allTasks;

  const toggleMutation = useMutation({
    mutationFn: async ({
      id,
      completed,
      version,
    }: {
      version?: string;
      id: string;
      completed: boolean;
    }) => {
      if (!companyId) throw new Error("Missing company_id");
      if (!editable) throw new Error(tr("Sola lettura"));
      let query = supabase
        .from("tasks")
        .update({
          status: completed ? "completata" : "da_fare",
          completed_at: completed ? new Date().toISOString() : null,
        })
        .eq("id", id)
        .eq("company_id", companyId);
      if (orderId) query = query.eq("order_id", orderId);
      if (version) query = query.eq("updated_at", version);
      const { data, error } = await query.select("id,status").maybeSingle();
      if (error) throw error;
      if (!data || data.status !== (completed ? "completata" : "da_fare"))
        throw new Error(tr("Attività non aggiornata"));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
      invalidateOfficeWorkspace(queryClient, orderId);
      // I numeri di appuntamenti e attività sulle schede delle opportunità.
      if (opportunityId || contactId) aggiornaAgendaSchede(queryClient);
      if (orderId)
        queryClient.invalidateQueries({
          queryKey: ["order-next-task", orderId],
        });
    },
    onError: () => toast.error(tr("Attività non aggiornata. Riprova.")),
  });

  const activeTasks = tasks.filter((t: any) => t.status !== "completata");

  // Ordine di lettura del flusso: prima quello che si puo' fare, poi quello che
  // aspetta il proprio turno, in fondo il chiuso.
  const tasksOrdinate = [...tasks].sort((a: any, b: any) => {
    const peso = (t: any) =>
      t.status === "completata" ? 2 : t.status === "in_attesa" ? 1 : 0;
    return peso(a) - peso(b);
  });

  const apertaDa = useRef<HTMLElement | null>(null);
  const handleAddTask = (e: React.MouseEvent<HTMLElement>) => {
    if (!editable) return;
    apertaDa.current = e.currentTarget;
    setEditingTask(null);
    setDialogOpen(true);
  };

  const handleEditTask = (task: any) => {
    if (!editable) return;
    setEditingTask({
      id: task.id,
      updated_at: task.updated_at,
      completed_at: task.completed_at,
      activity_scope: task.activity_scope,
      ufficio_id: task.ufficio_id,
      estimated_hours: task.estimated_hours,
      is_recurring: task.is_recurring,
      recurrence_rule: task.recurrence_rule,
      recurrence_end_date: task.recurrence_end_date,
      title: task.title,
      notes: task.notes,
      status: task.status,
      priority: task.priority,
      due_date: task.due_date,
      assigned_to: task.assigned_to,
      order_id: task.order_id,
      stock_item_id: task.stock_item_id,
      cost_id: task.cost_id,
      contact_id: task.contact_id,
      opportunity_id: task.opportunity_id,
      ticket_id: task.ticket_id,
      category: task.category,
    });
    setDialogOpen(true);
  };

  // L'attività nuova è UN oggetto solo, non uno nuovo a ogni render: il dialog
  // rilegge i campi quando cambia il `task` che riceve, e con un oggetto nuovo
  // ogni volta si svuotava da solo mentre si scriveva (bastava un aggiornamento
  // dell'elenco in sottofondo).
  const attivitaNuova = useMemo(
    () => ({
      title: "",
      notes: "",
      status: "da_fare",
      priority: "normale",
      due_date: null as string | null,
      assigned_to: null as string | null,
      order_id: orderId || null,
      stock_item_id: stockItemId || null,
      cost_id: costId || null,
      contact_id: contactId || null,
      opportunity_id: opportunityId || null,
      ticket_id: ticketId || null,
      category,
    }),
    [
      orderId,
      stockItemId,
      costId,
      contactId,
      opportunityId,
      ticketId,
      category,
    ],
  );

  const taskList = isLoading ? (
    <p role="status" className="py-3 text-sm text-muted-foreground">
      {tr("Caricamento attività…")}
    </p>
  ) : isError ? (
    <div
      role="alert"
      className="space-y-2 rounded-lg border border-destructive/20 p-3 text-sm"
    >
      <p>{tr("Non riesco a caricare le attività. Non significa che siano assenti.")}</p>
      <details className="text-xs text-muted-foreground">
        <summary>{tr("Dettagli tecnici")}</summary>
        {error?.message}
      </details>
      <Button size="sm" variant="outline" onClick={() => refetch()}>
        {tr("Riprova")}
      </Button>
    </div>
  ) : tasks.length === 0 ? (
    <p
      className={`text-muted-foreground ${embedded ? "text-sm" : "py-3 text-center text-sm"}`}
    >
      {tr("Nessuna attività collegata")}
    </p>
  ) : (
    <div className="space-y-2">
      {tasksOrdinate
        .filter(
          (task) => !compatta || showCompleted || task.status !== "completata",
        )
        .map((task: any) => {
          const isCompleted = task.status === "completata";
          // Passo del flusso non ancora sbloccato: esiste, ma tocca a qualcun
          // altro prima. Si sblocca da solo (trigger DB sblocca_task_a_catena),
          // quindi qui la spunta va disattivata: chiuderla a mano salterebbe
          // il passaggio di consegne.
          const isBlocked = task.status === "in_attesa";
          // Con la sola data è in ritardo dal giorno dopo: quella che scade oggi non lo è ancora.
          const isOverdue =
            task.due_date && !isCompleted &&
            (task.callback_at ? isPast(parseISO(task.callback_at)) : String(task.due_date).slice(0, 10) < format(new Date(), "yyyy-MM-dd"));
          const persona = [task.assigned?.first_name, task.assigned?.last_name].filter(Boolean).join(" ");

          return (
            <div
              key={task.id}
              className={`group flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 transition-colors [overflow-wrap:anywhere] hover:bg-muted/50 ${isOverdue ? "border-destructive/30 bg-destructive/5" : "bg-background"} ${isBlocked ? "opacity-70" : ""}`}
              onClick={() => handleEditTask(task)}
            >
              {isBlocked ? (
                <div
                  className="mt-0.5"
                  title={tr("Parte da sola quando si chiude il passo precedente")}
                >
                  <Lock className="h-4 w-4 text-violet-500" />
                </div>
              ) : (
                <div
                  className="mt-0.5"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (editable && !toggleMutation.isPending)
                      toggleMutation.mutate({
                        id: task.id,
                        completed: !isCompleted,
                        version: task.updated_at,
                      });
                  }}
                >
                  <Checkbox
                    checked={isCompleted}
                    disabled={!editable || toggleMutation.isPending}
                    aria-label={tr("Completa attività {titolo}", { titolo: task.title })}
                  />
                </div>
              )}
              <div className="flex-1 min-w-0">
                <button
                  type="button"
                  disabled={!editable}
                  onClick={(event) => {
                    event.stopPropagation();
                    handleEditTask(task);
                  }}
                  dir="auto"
                  className={`block w-full text-left font-medium leading-snug ${embedded && !compatta ? "text-xs" : "text-sm"} ${isCompleted ? "line-through text-muted-foreground" : ""}`}
                >
                  {task.title}
                </button>
                {task.notes && !isCompleted && (
                  <p dir="auto" className="mt-0.5 line-clamp-2 whitespace-pre-line text-xs text-muted-foreground">{task.notes}</p>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {/* «Normale» non dice niente: si segnala solo quello che è diverso. */}
                  {task.priority && task.priority !== "normale" && (
                    <Badge className={`shrink-0 px-1.5 py-0 text-[11px] ${PRIORITY_COLORS[task.priority] || ""}`}>
                      {tr(PRIORITY_LABELS[task.priority] ?? task.priority)}
                    </Badge>
                  )}
                  {/* L'ufficio viene prima della persona: e' lui a rispondere
                      del passo, la persona e' chi ci sta mettendo le mani. */}
                  {task.ufficio?.nome && (
                    <Badge
                      variant="outline"
                      className="text-[10px] px-1.5 py-0 gap-0.5"
                    >
                      <Building2 className="h-2.5 w-2.5" /> {task.ufficio.nome}
                    </Badge>
                  )}
                  {persona ? (
                    <span className="inline-flex min-w-0 items-center gap-1">
                      <User className="h-3 w-3 shrink-0" aria-hidden="true" /> <span className="min-w-0">{persona}</span>
                    </span>
                  ) : !task.ufficio?.nome && !isCompleted && (
                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                      <User className="h-3 w-3 shrink-0" aria-hidden="true" /> {tr("Da assegnare")}
                    </span>
                  )}
                  {/* Nessuno deve chiedersi perché questa non la fa nessuno:
                      si chiude da sola quando arriva l'incasso. */}
                  {task.chiudi_su_evento === "incasso_registrato" &&
                    !isCompleted && (
                      <Badge
                        variant="outline"
                        className="text-[10px] px-1.5 py-0 gap-0.5 border-emerald-200 text-emerald-700"
                      >
                        <Wallet className="h-2.5 w-2.5" /> {tr("si chiude all'incasso")}
                      </Badge>
                    )}
                  {isBlocked && (
                    <span className="text-[11px] text-violet-600">
                      {task.bloccata_da?.title
                        ? tr("dopo: {titolo}", { titolo: task.bloccata_da.title })
                        : tr("in attesa")}
                    </span>
                  )}
                  {task.due_date && (
                    <span
                      className={`inline-flex items-center gap-1 tabular-nums ${isOverdue ? "font-medium text-destructive" : ""}`}
                    >
                      {isOverdue ? <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" /> : <CalendarDays className="h-3 w-3 shrink-0" aria-hidden="true" />}
                      {isOverdue && `${tr("In ritardo")} · `}
                      {format(parseISO(task.due_date), "dd/MM")}
                      {task.callback_at && " · " + new Date(task.callback_at).toLocaleTimeString("it-IT", {timeZone:"Europe/Rome",hour:"2-digit",minute:"2-digit"})}
                    </span>
                  )}
                </div>
              </div>
            </div>
          );
        })}
    </div>
  );

  return (
    <>
      {embedded ? (
        // Nessuna Card/header propri: il pannello contenitore ha già il titolo.
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            {/* `compatta` dentro un popup: il titolo è una sezione come le altre. */}
            <span className={compatta ? "flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground" : "text-[11px] font-medium text-muted-foreground flex items-center gap-1"}>
              {!compatta && <CheckSquare className="h-3.5 w-3.5" />} {title}
              {activeTasks.length > 0 && (
                <Badge variant="secondary" className="text-[10px] h-4 px-1.5">
                  {activeTasks.length}
                </Badge>
              )}
            </span>
            {editable && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleAddTask}
                className={compatta ? "h-7 px-2 text-xs text-primary max-sm:min-h-11" : "h-6 text-[10px] text-primary px-1.5"}
              >
                <Plus className="h-3 w-3 mr-0.5" /> {tr("Nuova")}
              </Button>
            )}
          </div>
          {description && <p className="text-xs text-muted-foreground">{description}</p>}
          {taskList}
          {compatta && !isError && !isLoading && tasks.length > activeTasks.length && (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs max-sm:min-h-11" aria-expanded={showCompleted}
              onClick={() => setShowCompleted((value) => !value)}>
              {showCompleted ? tr("Nascondi completate") : tr("Mostra completate ({n})", { n: tasks.length - activeTasks.length })}
            </Button>
          )}
        </div>
      ) : compatta &&
        isMobile &&
        !isLoading &&
        !isError &&
        tasks.length ===
          0 ? // Da telefono una sezione vuota non c'è: l'attività si aggiunge
      // dall'icona in testata alla commessa.
      null : compatta ? (
        // Una riga sola: il riquadro grande con «Nessuna attività collegata» al
        // centro era quasi tutto spazio vuoto in cima alle lavorazioni.
        <Card>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 sm:px-4">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <CheckSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
              {title}
            </span>
            {activeTasks.length > 0 && (
              <Badge variant="secondary" className="text-xs">
                {activeTasks.length === 1
                  ? tr("1 da fare")
                  : tr("{n} da fare", { n: activeTasks.length })}
              </Badge>
            )}
            {!isLoading && !isError && tasks.length === 0 && (
              <span className="text-sm text-muted-foreground">{tr("nessuna")}</span>
            )}
            {!isLoading &&
              !isError &&
              tasks.length > 0 &&
              activeTasks.length === 0 && (
                <span className="text-sm text-emerald-700">{tr("tutte fatte")}</span>
              )}
            {tasks.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="ml-auto min-h-10"
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? tr("Nascondi attività") : tr("Mostra attività")}
                <ChevronDown className="ml-1 h-3.5 w-3.5" />
              </Button>
            )}
            {editable && (
              <Button
                variant="ghost"
                size="sm"
                onClick={handleAddTask}
                className="ml-auto h-8 font-semibold text-blue-950 max-sm:min-h-11"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span className="ml-1">{tr("Aggiungi")}</span>
              </Button>
            )}
          </div>
          {description && <p className="px-3 pb-2 text-xs leading-relaxed text-muted-foreground sm:px-4">{description}</p>}
          {(isError || isLoading || expanded) && (
            <div className="border-t px-2 py-1.5 sm:px-3">
              {taskList}
              {expanded &&
                !isError &&
                !isLoading &&
                tasks.length > activeTasks.length && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mt-1 min-h-10"
                    aria-expanded={showCompleted}
                    onClick={() => setShowCompleted((value) => !value)}
                  >
                    {showCompleted
                      ? tr("Nascondi completate")
                      : tr("Mostra completate ({n})", { n: tasks.length - activeTasks.length })}
                  </Button>
                )}
            </div>
          )}
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0 p-4 pb-3">
            <CardTitle className="text-base flex items-center gap-2 min-w-0">
              <CheckSquare className="h-4 w-4 shrink-0" />
              <span>{title}</span>
              {activeTasks.length > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs shrink-0">
                  {activeTasks.length}
                </Badge>
              )}
            </CardTitle>
            <Button
              variant="outline"
              size="sm"
              onClick={handleAddTask}
              className="min-h-11 shrink-0 border-slate-300 font-semibold text-blue-950"
            >
              <Plus className="h-4 w-4" />
              <span className="ml-1">{tr("Aggiungi")}</span>
            </Button>
          </CardHeader>
          <CardContent className="p-4 pt-0">{description && <p className="mb-2 text-xs text-muted-foreground">{description}</p>}{taskList}</CardContent>
        </Card>
      )}

      <TaskDialog workspace
        open={dialogOpen}
        onOpenChange={(v) => {
          setDialogOpen(v);
          // Chiusa la finestra si resta sul bottone che l'ha aperta, non si torna in cima alla pagina.
          if (!v && !editingTask) setTimeout(() => apertaDa.current?.focus(), 0);
        }}
        task={editingTask || (dialogOpen ? attivitaNuova : null)}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
          // I numeri di appuntamenti e attività sulle schede delle opportunità.
          if (opportunityId || contactId) aggiornaAgendaSchede(queryClient);
          if (orderId)
            queryClient.invalidateQueries({
              queryKey: ["order-next-task", orderId],
            });
        }}
        defaultCategory={category}
        defaultOrderId={orderId}
        defaultStockItemId={stockItemId}
        defaultCostId={costId}
        defaultContactId={contactId}
        defaultOpportunityId={opportunityId}
        defaultTicketId={ticketId}
        // Nel commerciale l'attività nasce di chi la scrive; commesse e assistenza restano da assegnare.
        defaultAssignedTo={opportunityId || contactId ? user?.id : undefined}
      />
    </>
  );
}
