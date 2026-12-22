import { phaseProgress } from "@/lib/attivita/phaseProgress";
import { TaskCommands } from "@/components/attivita/TaskCommands";
import { useTaskRefresh } from "@/hooks/useTaskRefresh";
import { AudioNote } from "@/components/attivita/AudioNote";
import { OfficeTaskList, type Change } from "./OfficeTaskList";
import { quickIntent } from "@/lib/attivita/quickIntent";
import {
  buildTaskStatusUpdate,
  getTaskStatusEventType,
} from "@/lib/taskStatuses";

import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import {
  isTaskDoneStatus,
  isTaskBlockedStatus,
  getTaskStatusDefinition,
} from "@/lib/taskStatuses";
import { lazy, Suspense, useMemo, useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ListTodo, Plus, Search, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useUfficiAttivi } from "@/hooks/useUffici";
import { TaskAssignmentFields } from "@/components/tasks/TaskAssignmentFields";
import { taskAssignment } from "@/lib/attivita/taskAssignment";
import { campoWorkDay } from "@/lib/campo/workDay";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { PlaybookEditorDialog } from "./PlaybookEditorDialog";
import { OfficeTemplateApplyDialog } from "./OfficeTemplateApplyDialog";
import { OfficeSelect } from "./OfficeSelect";
import {
  OFFICE_STAGES,
  officeStage,
  officeCounts,
  invalidateOfficeWorkspace,
} from "@/lib/orders/officeWorkspace";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
const Detail = lazy(() =>
  import("@/components/attivita/TaskDetailPanel").then((m) => ({
    default: m.TaskDetailPanel,
  })),
);
// Additive fields are not yet present in generated types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;
export type OfficeRow = Task;
interface Task {
  id: string;
  title: string;
  status: string;
  due_date: string | null;
  assigned_to: string | null;
  ufficio_id: string | null;
  office_stage: string | null;
  activity_scope: string | null;
  sort_order: number | null;
  attende_fase_id: string | null;
  bloccata_da_task_id: string | null;
  notes: string | null;
  priority: string;
  updated_at: string;
  [key: string]: unknown;
}
/**
 * Le attività che non sono d'ufficio non hanno una fase dell'ufficio: metterle
 * in «Da organizzare» le farebbe sembrare lavoro d'ufficio lasciato indietro.
 * Hanno due gruppi loro, in fondo, dopo le fasi.
 */
const GRUPPI_AMBITO = [
  ["ambito-cantiere", "Attività di cantiere"],
  ["ambito-generale", "Altre attività della commessa"],
] as const;
const gruppoAttivita = (r: {
  activity_scope?: string | null;
  office_stage?: string | null;
}) => {
  const ambito = r.activity_scope ?? "generale";
  if (ambito === "ufficio") return officeStage(r.office_stage);
  return ambito === "cantiere" ? "ambito-cantiere" : "ambito-generale";
};

type Filter =
  | "aperte"
  | "tutte"
  | "pronte"
  | "scadute"
  | "bloccate"
  | "senza-responsabile"
  | "completate";
const emptyDraft = () => ({
  title: "",
  notes: "",
  assigned: "",
  office: "",
  date: "",
  stage: "altro",
  priority: "normale",
  predecessor: "",
  days: "2",
});
const shortDate = (date: string | null, vuoto = "Senza scadenza") =>
  date
    ? new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString(
        intlCampo(),
        {
          day: "numeric",
          month: "short",
        },
      )
    : vuoto;

export function OfficeWorkspace({ orderId }: { orderId: string }) {
  const t = useT();
  const { effectiveCompany, user, role, profile } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();
  const admin = role === "company_admin" || role === "super_admin";
  const editable =
    !permissions.isLoading &&
    !permissions.solaLettura &&
    (admin || !!permissions.canEditOrders);
  const qc = useQueryClient();
  const scope = JSON.stringify([companyId, orderId, user?.id, role, editable]);
  const [quick, typeQuick] = useState("");
  useTaskRefresh(companyId, user?.id, orderId);
  const [filter, setFilter] = useState<Filter>("aperte");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const addInFlightRef = useRef(false);
  const [draft, setDraft] = useState(emptyDraft);
  const offices = useUfficiAttivi(creating ? companyId : null);
  const availableOffices = offices.data.filter(
    (o) => admin || o.membri.includes(user?.id ?? ""),
  );
  const [config, setConfig] = useState(false);
  const [applyTemplate, setApplyTemplate] = useState(false);
  const people = useQuery({
    queryKey: ["commessa-persone-ufficio", companyId, scope],
    enabled: !!companyId,
    staleTime: 300000,
    queryFn: async () => {
      const { data, error } = await db.rpc("get_internal_chat_profiles", {
        p_company_id: companyId,
      });
      if (error) throw error;
      return (data ?? []) as {
        id: string;
        first_name: string | null;
        last_name: string | null;
        roles: string[];
      }[];
    },
  });
  const names = useMemo(() => {
    const map = new Map(
      (people.data ?? []).map((p) => [
        p.id,
        [p.first_name, p.last_name].filter(Boolean).join(" "),
      ]),
    );
    const ownName = [profile?.first_name, profile?.last_name]
      .filter(Boolean)
      .join(" ");
    if (user?.id && ownName) map.set(user.id, ownName);
    return map;
  }, [people.data, user, profile?.first_name, profile?.last_name]);
  const tasks = useQuery({
    queryKey: ["commessa-fasi-ufficio", orderId, scope],
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    enabled: !!companyId && !!orderId,
    staleTime: 30000,
    queryFn: async () => {
      const rows: Task[] = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await db
          .from("tasks")
          .select("*")
          .eq("company_id", companyId)
          .eq("order_id", orderId)
          // Tutte le attività della commessa, non solo quelle d'ufficio: una
          // attività di cantiere o generale legata a questa commessa non si
          // vedeva da nessuna parte dentro la commessa, e chi la cercava qui
          // la dava per non esistente. L'ambito diventa un'etichetta sulla riga.
          .order("sort_order", { ascending: true, nullsFirst: false })
          .order("created_at", { ascending: true })
          .order("id")
          .range(offset, offset + 499);
        if (error) throw error;
        rows.push(...(data ?? []));
        if ((data ?? []).length < 500) break;
      }
      const officeIds = [
        ...new Set(rows.map((r) => r.ufficio_id).filter(Boolean)),
      ];
      const phaseIds = [
        ...new Set(rows.map((r) => r.attende_fase_id).filter(Boolean)),
      ];
      const prevIds = [
        ...new Set(rows.map((r) => r.bloccata_da_task_id).filter(Boolean)),
      ].filter((id) => !rows.some((r) => r.id === id));
      const [offices, phases, previous] = await Promise.all([
        officeIds.length
          ? db
              .from("company_uffici")
              .select("id,nome")
              .eq("company_id", companyId)
              .in("id", officeIds)
          : { data: [] },
        phaseIds.length
          ? db
              .from("order_work_phases")
              .select("id,name")
              .eq("order_id", orderId)
              .in("id", phaseIds)
          : { data: [] },
        prevIds.length
          ? db
              .from("tasks")
              .select("id,title")
              .eq("company_id", companyId)
              .eq("order_id", orderId)
              .in("id", prevIds)
          : { data: [] },
      ]);
      for (const result of [offices, phases, previous])
        if (result.error) throw result.error;
      return {
        rows,
        offices: new Map<string, string>(
          (offices.data ?? []).map((x: { id: string; nome: string }) => [
            x.id,
            x.nome,
          ]),
        ),
        phases: new Map<string, string>(
          (phases.data ?? []).map((x: { id: string; name: string }) => [
            x.id,
            x.name,
          ]),
        ),
        previous: new Map<string, string>(
          [...rows, ...(previous.data ?? [])].map((x) => [x.id, x.title]),
        ),
      };
    },
  });
  const rows = tasks.data?.rows ?? [];
  const today = campoWorkDay();
  const { statuses } = useTaskStatuses(companyId);
  const done = (status: string) => isTaskDoneStatus(status, statuses);
  const waitingState = (status: string) =>
    isTaskBlockedStatus(status, statuses);
  const progress=phaseProgress<Task>(rows,today,gruppoAttivita,done,waitingState);
  const blockedLate=Array.from(progress.phases.values()).reduce((sum,g)=>sum+g.blockedLate,0);
  const counts = officeCounts(rows, today, statuses);
  const who = (f: Task) =>
    f.ufficio_id
      ? (tasks.data?.offices.get(f.ufficio_id) ?? t("Ufficio non disponibile"))
      : f.assigned_to
        ? names.get(f.assigned_to) || t("Responsabile non disponibile")
        : t("Da assegnare");
  const late = (f: Task) =>
    !done(f.status) &&
    !waitingState(f.status) &&
    !!f.due_date &&
    f.due_date.slice(0, 10) < today;
  const blocked = (f: Task) =>
    f.attende_fase_id
      ? t("Aspetta il cantiere: «{fase}»", {
          fase:
            tasks.data?.phases.get(f.attende_fase_id) ??
            t("fase non disponibile"),
        })
      : f.bloccata_da_task_id
        ? t("Aspetta «{attivita}»", {
            attivita:
              tasks.data?.previous.get(f.bloccata_da_task_id) ??
              t("attività non disponibile"),
          })
        : t("In attesa di conferma");
  const intent = quickIntent(quick, today);
  const prepare = (text: string) => {
    const parsed = quickIntent(text.trim().replace(/[.!]$/, ""), today);
    const matches = candidates.filter((id) => {
      const name = names.get(id)?.toLocaleLowerCase();
      return (
        name &&
        [name, name.split(" ")[0]].some((part) =>
          parsed.title.toLocaleLowerCase().startsWith("a " + part + " "),
        )
      );
    });
    if (!parsed.title) return;
    setDraft({
      ...emptyDraft(),
      title: parsed.title.slice(0, 250),
      notes: parsed.title.length > 250 ? parsed.title : "",
      assigned: matches.length === 1 ? matches[0] : "",
      priority: parsed.priority,
      date: parsed.due,
    });
    setCreating(true);
  };
  const candidates = [
    ...new Set([
      ...(user ? [user.id] : []),
      ...(people.data ?? [])
        .filter((p) =>
          (p.roles ?? []).some((r) =>
            [
              "company_admin",
              "company_staff",
              "salesperson",
              "call_center",
            ].includes(r),
          ),
        )
        .map((p) => p.id),
    ]),
  ].filter((id) => names.get(id));
  const writing = useRef(false);
  const [pending, setPending] = useState(false);
  const save = async (batch: Task[], change: Change) => {
    if (!editable || !companyId || !user || writing.current)
      return batch.map((r) => r.id);
    writing.current = true;
    setPending(true);
    const failed: string[] = [];
    try {
      for (const row of batch) {
        try {
          if (!row.updated_at || waitingState(row.status)) throw Error();
          if (
            "assigned_to" in change &&
            (!admin ||
              row.ufficio_id ||
              !candidates.includes(change.assigned_to))
          )
            throw Error();
          if (
            "status" in change &&
            !statuses.some(
              (s) => s.value === change.status && s.stage !== "blocked",
            )
          )
            throw Error();
          if (Object.entries(change).every(([k, v]) => row[k] === v)) continue;
          const patch =
            "status" in change
              ? buildTaskStatusUpdate(change.status, statuses)
              : change;
          const { error, data } = await db
            .from("tasks")
            .update(patch)
            .eq("company_id", companyId)
            .eq("order_id", orderId)
            .eq("id", row.id)
            .eq("updated_at", row.updated_at)
            .select("id");
          if (error || data?.length !== 1) throw Error();
          await logTaskActivity({
            companyId,
            userId: user.id,
            taskId: row.id,
            taskTitle: row.title,
            eventType:
              "status" in change
                ? getTaskStatusEventType(row.status, change.status, statuses)
                : "task_updated",
            description: "ha aggiornato l’attività dalla commessa",
            changes: patch,
            beforeSnapshot: row as never,
            afterSnapshot: { ...row, ...patch } as never,
          });
        } catch {
          failed.push(row.id);
        }
      }
      if (failed.length)
        toast.error(
          failed.length +
            " modifiche non salvate. Verifica permessi e aggiornamenti della scheda.",
        );
      else
        toast.success(
          "status" in change && done(change.status)
            ? t("Attività completata")
            : "status" in change && change.status === "in_corso"
              ? t("Attività avviata")
              : t("Attività aggiornata"),
        );
      await Promise.all([
        invalidateOfficeWorkspace(qc, orderId),
        qc.invalidateQueries({ queryKey: ["task-mail", companyId] }),
        qc.invalidateQueries({ queryKey: ["task-children"] }),
      ]);
      return failed;
    } finally {
      writing.current = false;
      setPending(false);
    }
  };
  const add = useMutation({
    mutationFn: async () => {
      if (!editable || !companyId || !user || !draft.title.trim())
        throw Error(t("Titolo e sessione sono necessari."));
      if (offices.isLoading || offices.isError)
        throw Error(t("Attendi il caricamento delle aree o riprova."));
      const assignment = taskAssignment({
        officeId: draft.office,
        assigneeId: draft.assigned,
        userId: user.id,
        offices: availableOffices,
        canAssignOthers: true,
      });
      const predecessor = rows.find((r) => r.id === draft.predecessor);
      if (draft.predecessor && !predecessor)
        throw Error(t("Dipendenza non più disponibile."));
      const waiting = !!predecessor && !done(predecessor.status);
      const days = Number(draft.days);
      if (!Number.isInteger(days) || days < 0 || days > 3650)
        throw Error(t("Indica giorni validi per lo sblocco."));
      const { data, error } = await db
        .from("tasks")
        .insert({
          company_id: companyId,
          order_id: orderId,
          title: draft.title.trim(),
          notes: draft.notes.trim() || null,
          ...assignment,
          created_by: user.id,
          office_stage: draft.stage,
          priority: draft.priority,
          category: "ordini",
          activity_scope: "ufficio",
          status: waiting ? "in_attesa" : "da_fare",
          due_date: waiting ? null : draft.date || null,
          bloccata_da_task_id: waiting ? predecessor.id : null,
          sblocco_giorni: waiting ? days : null,
          sort_order: Math.max(0, ...rows.map((r) => r.sort_order ?? 0)) + 1,
        })
        .select("id")
        .single();
      if (error) throw error;
      if (!data?.id) throw Error(t("Attività non creata."));
      await logTaskActivity({
        companyId,
        userId: user.id,
        taskId: data.id,
        taskTitle: draft.title,
        eventType: "task_created",
        description: "ha creato un’attività d’ufficio",
        afterSnapshot: {
          activity_scope: "ufficio",
          office_stage: draft.stage,
          ...assignment,
        },
      });
    },
    onSuccess: () => {
      toast.success(t("Attività d’ufficio creata"));
      setCreating(false);
      typeQuick("");
      setSearch("");
      setFilter("aperte");
      setDraft(emptyDraft());
      invalidateOfficeWorkspace(qc, orderId);
    },
    onError: (e) => toast.error(messaggioErrore(e, t("Attività non creata."))),
    onSettled: () => {
      addInFlightRef.current = false;
    },
  });
  const visible = rows.filter(
    (r) =>
      (!search ||
        [r.title, r.notes, who(r), names.get(r.assigned_to || ""), r.priority]
          .join(" ")
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (filter === "tutte" ||
        (filter === "aperte" && !done(r.status)) ||
        (filter === "pronte" && !done(r.status) && !waitingState(r.status)) ||
        (filter === "scadute" && late(r)) ||
        (filter === "bloccate" && waitingState(r.status)) ||
        (filter === "senza-responsabile" &&
          !done(r.status) &&
          !r.assigned_to &&
          !r.ufficio_id) ||
        (filter === "completate" && done(r.status))),
  );
  const detail = rows.find((r) => r.id === selected);
  return (
    <section aria-label={t("Attività della commessa")} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-semibold tracking-tight">
            {t("Le attività della commessa")}
          </h3>
        </div>
        <div className="flex flex-wrap gap-2">
          <TaskCommands
            rows={rows}
            describe={who}
            open={(r) => setSelected(r.id)}
            create={
              editable
                ? (text) => {
                    if (text.trim()) prepare(text);
                    else {
                      setDraft(emptyDraft());
                      setCreating(true);
                    }
                  }
                : undefined
            }
          />
          {editable && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setApplyTemplate(true)}
            >
              {t("Applica modello")}
            </Button>
          )}
          {editable && permissions.canEditSettingsOrders && (
            <Button variant="outline" size="sm" onClick={() => setConfig(true)}>
              <Settings2 className="mr-1.5 h-4 w-4" />
              {t("Modello aziendale")}
            </Button>
          )}
          {editable && (
            <Button
              size="sm"
              onClick={() => {
                setDraft(emptyDraft());
                setCreating(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              {t("Nuova attività")}
            </Button>
          )}
        </div>
      </div>
      {/* I quattro numeri servono a filtrare: su una commessa senza attività
          erano quattro riquadri grandi con quattro zeri, e la prima cosa da
          fare — aggiungerne una — finiva sotto la piega. */}
      {tasks.isSuccess && rows.length>0 && (
        <details className="rounded-xl border bg-background px-4 py-3 text-sm">
          <summary className="cursor-pointer font-medium">
            {t("Avanzamento per fase")} · {t("Tutte le attività")}
            {blockedLate>0 && <span className="ml-2 text-destructive">{t("In attesa oltre il termine")} · {blockedLate}</span>}
          </summary>
          <div className="mt-2 divide-y">
            {[...OFFICE_STAGES,...GRUPPI_AMBITO].map(([key,label])=>{
              const g=progress.phases.get(key);
              if(!g) return null;
              const next=g.next;
              return <div key={key} className="grid gap-2 py-3 md:grid-cols-2">
                <div>
                  <div className="flex items-center justify-between gap-2"><strong>{t(label)}</strong><span>{g.closed}/{g.total}</span></div>
                  <progress className="h-1.5 w-full accent-primary" aria-label={t(label)} value={g.closed} max={g.total}/>
                  <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {g.last && <span>{t("Ultima scadenza")} · {g.last.split("-").reverse().join("/")}</span>}
                    {g.missing>0 && <span>{t("Senza data")} · {g.missing}</span>}
                    {g.late>0 && <span className="text-destructive">{t("Oltre il termine")} · {g.late}</span>}
                  </div>
                </div>
                {next ? <button type="button" className="min-w-0 rounded-lg px-2 text-left hover:bg-muted" onClick={()=>setSelected(next.id)}>
                  <span className="block text-xs text-muted-foreground">{t("Prossima attività")} · {who(next)}</span>
                  <span className="block truncate text-primary">{next.title}</span>
                </button> : <span className="self-center text-muted-foreground">{g.closed===g.total?t("Completata"):t("In attesa")}</span>}
              </div>
            })}
          </div>
          {progress.blockers.map(({row,count})=><button key={row.id} type="button" onClick={()=>setSelected(row.id)} className="block min-h-10 text-left text-primary">
            {row.title} · {t("Attività in attesa")} {count}
          </button>)}
        </details>
      )}
      {!tasks.isLoading && !tasks.isError && counts.total > 0 && (
        <div
          className="grid grid-cols-2 gap-2 lg:grid-cols-4"
          aria-label={t("Situazione delle attività")}
        >
          {(
            [
              ["pronte", t("Da fare adesso"), counts.ready],
              ["scadute", t("Scadute"), counts.late],
              ["bloccate", t("In attesa"), counts.blocked],
              ["senza-responsabile", t("Da assegnare"), counts.unassigned],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              onClick={() => setFilter(filter === key ? "aperte" : key)}
              aria-pressed={filter === key}
              className={cn(
                "flex items-center justify-between gap-1 rounded-xl border bg-card px-3 py-2 text-left transition-colors hover:border-primary/40",
                filter === key && "border-primary/40 bg-primary/5",
              )}
            >
              <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <span
                  aria-hidden
                  className={cn(
                    "size-2 shrink-0 rounded-full",
                    key === "scadute"
                      ? "bg-rose-500"
                      : key === "pronte"
                        ? "bg-emerald-500"
                        : key === "bloccate"
                          ? "bg-amber-500"
                          : "bg-slate-400",
                  )}
                />
                {label}
              </span>
              <strong
                className={cn(
                  "mt-0.5 block text-xl font-semibold tabular-nums",
                  key === "scadute" && count > 0
                    ? "text-allerta-600"
                    : "text-foreground",
                )}
              >
                {count}
              </strong>
            </button>
          ))}
        </div>
      )}
      {editable && (
        <form
          className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-2 shadow-sm focus-within:border-primary/50"
          onSubmit={(e) => {
            e.preventDefault();
            if (!intent.title) return;
            prepare(quick);
          }}
        >
          <Plus size={18} className="ms-2 text-primary" />
          <input
            className="min-h-9 min-w-32 flex-1 bg-transparent px-1 text-sm outline-none"
            maxLength={250}
            aria-label="Aggiunta rapida in commessa"
            placeholder="Es. Confermare la posa domani urgente"
            value={quick}
            onChange={(e) => typeQuick(e.target.value)}
          />
          {intent.parsed && (
            <span className="rounded-md bg-primary/5 px-2 py-1 text-xs text-primary">
              {intent.due} · {intent.priority}
            </span>
          )}
          {quick.trim() ? (
            <Button type="submit" size="sm">
              Prepara attività
            </Button>
          ) : null}
        </form>
      )}
      {editable && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">
            Silvio · Crea da voce o messaggio
          </summary>
          <div className="mt-2 space-y-2 rounded-xl border bg-card p-3">
            <p>
              Scrivi o detta «A Marco controllare la posa domani urgente».
              Verifica la bozza prima di salvarla.
            </p>
            <AudioNote busy={pending} delegate={prepare} />
            <Textarea
              aria-label="Messaggio da trasformare in attività"
              value={quick}
              onChange={(e) => typeQuick(e.target.value)}
              placeholder="Incolla un messaggio…"
              rows={2}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!quick.trim()}
              onClick={() => prepare(quick)}
            >
              Crea bozza
            </Button>
          </div>
        </details>
      )}
      <div className="overflow-hidden rounded-2xl border bg-card">
        {rows.length > 0 && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
              <div
                role="group"
                aria-label={t("Filtra attività")}
                className="flex gap-1 rounded-lg bg-muted/60 p-1"
              >
                {(
                  [
                    ["aperte", t("Aperte")],
                    ["tutte", t("Tutte")],
                    ["completate", t("Completate")],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                    className={cn(
                      "min-h-8 rounded-md px-3 text-xs",
                      filter === key && "bg-background font-medium shadow-sm",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  aria-label={t("Cerca tra le attività della commessa")}
                  placeholder={t("Cerca attività o responsabile…")}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="h-9 pl-8"
                />
              </div>
            </div>
          </>
        )}
        {tasks.isLoading ? (
          <p className="p-6 text-sm text-muted-foreground">
            {t("Carico le attività…")}
          </p>
        ) : tasks.isError ? (
          <div role="alert" className="p-5 text-sm">
            {t("Non riesco a leggere le attività.")}{" "}
            <button
              className="text-primary underline"
              onClick={() => void tasks.refetch()}
            >
              {t("Riprova")}
            </button>
          </div>
        ) : (
          <>
            {rows.length > 0 && (
              <div className="flex flex-wrap items-center gap-3 border-b bg-muted/15 px-4 py-2.5 text-xs text-muted-foreground">
                <span>
                  {t(
                    "{fatte} di {totale} completate · tutte le attività della commessa",
                    { fatte: counts.done, totale: counts.total },
                  )}
                </span>
                <div
                  role="progressbar"
                  aria-label={t("Avanzamento ufficio")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={
                    counts.total
                      ? Math.round((counts.done / counts.total) * 100)
                      : 0
                  }
                  className="h-1.5 w-28 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${counts.total ? (counts.done / counts.total) * 100 : 0}%`,
                    }}
                  />
                </div>
                {people.isError && (
                  <span className="text-orange-700">
                    {t("Nomi dei responsabili non disponibili.")}{" "}
                    <button
                      className="underline"
                      onClick={() => void people.refetch()}
                    >
                      {t("Riprova")}
                    </button>
                  </span>
                )}
              </div>
            )}
            {!visible.length ? (
              <div className="p-8 text-center">
                <ListTodo className="mx-auto mb-3 h-7 w-7 text-primary/60" />
                <p className="text-sm font-medium">
                  {rows.length
                    ? t("Nessuna attività per questa vista")
                    : t("Nessuna attività su questa commessa")}
                </p>
                <p className="mx-auto mt-1 max-w-lg text-xs text-muted-foreground">
                  {rows.length
                    ? t("Cambia filtro o ricerca per vedere le altre attività.")
                    : editable
                      ? "Parti da una fase del lavoro o applica il modello aziendale."
                      : "Le attività collegate appariranno qui."}
                </p>
                {rows.length ? (
                  <Button
                    className="mt-3"
                    variant="outline"
                    onClick={() => {
                      setFilter("tutte");
                      setSearch("");
                    }}
                  >
                    Mostra tutte
                  </Button>
                ) : (
                  editable && (
                    <div className="mt-4 flex flex-wrap justify-center gap-2">
                      {[
                        "Pianificare il sopralluogo",
                        "Verificare i materiali",
                        "Concordare la posa",
                        "Preparare il verbale di consegna",
                      ].map((title) => (
                        <Button
                          key={title}
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setDraft({ ...emptyDraft(), title });
                            setCreating(true);
                          }}
                        >
                          <Plus size={14} />
                          {title}
                        </Button>
                      ))}
                    </div>
                  )
                )}
              </div>
            ) : (
              <OfficeTaskList
                key={scope + filter + search}
                {...{
                  scope,
                  visible,
                  today,
                  editable,
                  admin,
                  pending,
                  statuses,
                  names,
                  who,
                  late,
                  blocked,
                  save,
                }}
                company={companyId!}
                user={user?.id ?? ""}
                people={candidates}
                open={setSelected}
                stage={gruppoAttivita}
                stages={[...OFFICE_STAGES, ...GRUPPI_AMBITO]}
              />
            )}
          </>
        )}
      </div>
      {companyId && (
        <OfficeTemplateApplyDialog
          open={applyTemplate}
          onOpenChange={setApplyTemplate}
          companyId={companyId}
          orderId={orderId}
          vertical={effectiveCompany?.vertical}
        />
      )}
      {companyId && (
        <PlaybookEditorDialog
          open={config}
          onOpenChange={setConfig}
          companyId={companyId}
          vertical={effectiveCompany?.vertical}
          onSaved={() => invalidateOfficeWorkspace(qc, orderId)}
        />
      )}
      {detail && editable && (
        <Suspense fallback={<p role="status">{t("Apro il dettaglio…")}</p>}>
          <Detail
            task={{
              ...detail,
              assigned_profile: {
                first_name: detail.assigned_to
                  ? names.get(detail.assigned_to) ||
                    t("Responsabile non disponibile")
                  : null,
                last_name: null,
              },
            }}
            onClose={() => {
              setSelected(null);
              invalidateOfficeWorkspace(qc, orderId);
            }}
          />
        </Suspense>
      )}
      {detail && !editable && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) setSelected(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{detail.title}</DialogTitle>
              <DialogDescription>
                {who(detail)} ·{" "}
                {t(getTaskStatusDefinition(detail.status, statuses).label)} ·{" "}
                {shortDate(detail.due_date, t("Senza scadenza"))}
              </DialogDescription>
            </DialogHeader>
            <p className="whitespace-pre-wrap text-sm">
              {detail.notes || t("Nessuna nota")}
            </p>
          </DialogContent>
        </Dialog>
      )}
      <Dialog
        open={creating}
        onOpenChange={(v) => {
          if (!addInFlightRef.current) setCreating(v);
        }}
      >
        <DialogContent
          ampiezza="modulo"
          struttura="scorrevole"
          className="task-editor-dialog gap-3"
        >
          <DialogHeader>
            <DialogTitle>{t("Nuova attività")}</DialogTitle>
            <DialogDescription>
              {t(
                "Organizza il lavoro, scegli l’area e il responsabile. L’attività resta collegata a questa commessa.",
              )}
            </DialogDescription>
          </DialogHeader>
          <form
            id="nuova-attivita-ufficio"
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (addInFlightRef.current) return;
              addInFlightRef.current = true;
              add.mutate();
            }}
          >
            <fieldset
              disabled={add.isPending}
              aria-busy={add.isPending}
              className="min-w-0 space-y-3"
            >
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">{t("Titolo *")}</span>
                <Input
                  required
                  maxLength={250}
                  className="rounded-xl"
                  autoFocus
                  value={draft.title}
                  onChange={(e) =>
                    setDraft({ ...draft, title: e.target.value })
                  }
                  placeholder={t("Es. Confermare l’ordine al fornitore")}
                />
              </label>
              <label className="block space-y-1.5 text-sm">
                <span className="font-medium">{t("Descrizione")}</span>
                <Textarea
                  className="rounded-xl"
                  value={draft.notes}
                  onChange={(e) =>
                    setDraft({ ...draft, notes: e.target.value })
                  }
                  placeholder={t("Aggiungi dettagli, link, note…")}
                  rows={2}
                />
              </label>
              <TaskAssignmentFields
                offices={availableOffices}
                people={[
                  ...(user
                    ? [
                        {
                          id: user.id,
                          name: names.get(user.id) || t("Me stesso"),
                        },
                      ]
                    : []),
                  ...(people.data ?? [])
                    .filter(
                      (p) =>
                        p.id !== user?.id &&
                        (p.roles ?? []).some((r) =>
                          [
                            "company_admin",
                            "company_staff",
                            "salesperson",
                            "call_center",
                          ].includes(r),
                        ),
                    )
                    .map((p) => ({
                      id: p.id,
                      name: names.get(p.id) || t("Nome non disponibile"),
                    })),
                ]}
                manageOffices={admin}
                userId={user?.id}
                officeId={draft.office}
                assigneeId={
                  draft.assigned || (draft.office ? "" : (user?.id ?? ""))
                }
                onOfficeChange={(office) =>
                  setDraft({ ...draft, office, assigned: "" })
                }
                onAssigneeChange={(assigned) =>
                  setDraft({ ...draft, assigned })
                }
                loading={offices.isLoading || people.isLoading}
                error={offices.isError || people.isError}
                onRetry={() => {
                  void offices.refetch();
                  void people.refetch();
                }}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">{t("Priorità")}</span>
                  <OfficeSelect
                    label={t("Priorità")}
                    value={draft.priority}
                    onValueChange={(priority) =>
                      setDraft({ ...draft, priority })
                    }
                    options={[
                      { value: "bassa", label: t("Bassa") },
                      { value: "normale", label: t("Normale") },
                      { value: "alta", label: t("Alta") },
                      { value: "urgente", label: t("Urgente") },
                    ]}
                  />
                </label>
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium">{t("Scadenza")}</span>
                  <Input
                    type="date"
                    className="rounded-xl"
                    disabled={!!draft.predecessor}
                    value={draft.date}
                    onChange={(e) =>
                      setDraft({ ...draft, date: e.target.value })
                    }
                  />
                </label>
              </div>
              <section
                className="space-y-3 rounded-xl border bg-muted/20 p-3"
                aria-label={t("Flusso della commessa")}
              >
                <p className="text-sm font-medium">
                  {t("Flusso della commessa")}
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block space-y-1.5 text-sm">
                    <span className="font-medium">
                      {t("Fase dell’ufficio")}
                    </span>
                    <OfficeSelect
                      label={t("Fase dell’ufficio")}
                      value={draft.stage}
                      onValueChange={(stage) => setDraft({ ...draft, stage })}
                      options={OFFICE_STAGES.map(([value, label]) => ({
                        value,
                        label: t(label),
                      }))}
                    />
                  </label>
                  <label className="block space-y-1.5 text-sm">
                    <span className="font-medium">{t("Parte dopo")}</span>
                    <OfficeSelect
                      label={t("Parte dopo")}
                      value={draft.predecessor}
                      onValueChange={(predecessor) =>
                        setDraft({ ...draft, predecessor })
                      }
                      options={[
                        { value: "", label: t("Può partire subito") },
                        ...rows
                          .filter((r) => !done(r.status))
                          .map((r) => ({ value: r.id, label: r.title })),
                      ]}
                    />
                  </label>
                </div>
                {draft.predecessor && (
                  <label className="block space-y-1.5 text-sm">
                    <span className="font-medium">
                      {t("Giorni per completarla dopo lo sblocco")}
                    </span>
                    <Input
                      type="number"
                      className="rounded-xl"
                      min={0}
                      max={3650}
                      value={draft.days}
                      onChange={(e) =>
                        setDraft({ ...draft, days: e.target.value })
                      }
                    />
                    <span className="block text-xs text-orange-700">
                      {t("Nasce in attesa, senza una scadenza già trascorsa.")}
                    </span>
                  </label>
                )}
              </section>
            </fieldset>
          </form>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCreating(false)}
              disabled={add.isPending}
            >
              {t("Annulla")}
            </Button>
            <Button
              form="nuova-attivita-ufficio"
              disabled={
                add.isPending ||
                !draft.title.trim() ||
                people.isError ||
                offices.isError ||
                offices.isLoading ||
                people.isLoading
              }
              type="submit"
            >
              {add.isPending ? t("Salvo…") : t("Crea attività")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
