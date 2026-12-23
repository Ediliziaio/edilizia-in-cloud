import { phaseProgress } from "@/lib/attivita/phaseProgress";
import { TaskCommands } from "@/components/attivita/TaskCommands";
import { useTaskRefresh } from "@/hooks/useTaskRefresh";
import { AudioNote } from "@/components/attivita/AudioNote";
import { ElencoInArrivo, ErroreElenco } from "@/components/attivita/StatiElenco";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { OfficeTaskList } from "./OfficeTaskList";
import { SchedaInArrivo } from "@/components/attivita/SchedaInArrivo";
import { useCambioRapido } from "@/components/attivita/useCambioRapido";
import { useRitornoFuoco } from "@/components/attivita/useRitornoFuoco";
import { quickIntent } from "@/lib/attivita/quickIntent";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import {
  isTaskDoneStatus,
  isTaskBlockedStatus,
  getTaskStatusDefinition,
} from "@/lib/taskStatuses";
import { lazy, Suspense, useMemo, useState, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, ClipboardList, ListTodo, Plus, Search, Settings2, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useUfficiAttivi } from "@/hooks/useUffici";
import { TaskAssignmentFields } from "@/components/tasks/TaskAssignmentFields";
import { taskAssignment } from "@/lib/attivita/taskAssignment";
import { campoWorkDay, shiftWorkDay } from "@/lib/campo/workDay";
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
import { BarraSezione, FiltriSezione } from "./SezioneCommessa";
import { RiquadroCommessa } from "./TabellaCommessa";
import {
  OFFICE_STAGES,
  officeStage,
  officeCounts,
  invalidateOfficeWorkspace,
} from "@/lib/orders/officeWorkspace";
import { logTaskActivity } from "@/lib/taskActivityLog";
import { PRIORITY_CONFIG } from "@/lib/taskPriorities";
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

const ESEMPI = [
  "Pianificare il sopralluogo",
  "Verificare i materiali",
  "Concordare la posa",
  "Preparare il verbale di consegna",
] as const;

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

export function OfficeWorkspace({ orderId, inFinestra }: {
  orderId: string;
  /** Aperto dai Progetti: il titolo e la ricerca veloce li ha già la finestra. */
  inFinestra?: boolean;
}) {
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
  const [suiMessaggi, setSuiMessaggi] = useState(false);
  const apri = (id: string, messaggi = false) => {
    setSuiMessaggi(messaggi);
    setSelected(id);
  };
  const [silvio, setSilvio] = useState(false);
  const [creating, setCreating] = useState(false);
  const dopoNuova = useRitornoFuoco(creating);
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
  const { cambia, cambiaMolte, inCorso } = useCambioRapido({
    companyId,
    userId: user?.id,
    // Chi può modificare la commessa cambia anche le attività degli altri: l'ultima parola è del database.
    admin: true,
    statuses,
    puo: (r) => editable && !waitingState(r.status) && !!r.updated_at,
    aggiorna: () =>
      Promise.all([
        invalidateOfficeWorkspace(qc, orderId),
        qc.invalidateQueries({ queryKey: ["task-mail", companyId] }),
        qc.invalidateQueries({ queryKey: ["task-children"] }),
      ]),
  });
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
  const cercata = (r: Task) =>
    [r.title, r.notes, who(r), names.get(r.assigned_to || ""), r.priority]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  const visible = rows.filter(
    (r) =>
      cercata(r) &&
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
  const chiuseDa = shiftWorkDay(today, -6);
  const recenti =
    filter === "aperte"
      ? rows.filter((r) => done(r.status) && cercata(r) && String(r.completed_at ?? "").slice(0, 10) >= chiuseDa)
      : [];
  const detail = rows.find((r) => r.id === selected);
  const rapida = editable && (
    <form
      className={cn("flex h-9 min-w-0 items-center gap-1 rounded-lg border bg-card pe-1 ps-2.5 focus-within:ring-2 focus-within:ring-ring", inFinestra ? "max-lg:order-last max-lg:w-full lg:flex-1" : "flex-1 max-sm:basis-full sm:min-w-72")}
      onSubmit={(e) => {
        e.preventDefault();
        if (intent.title) prepare(quick);
      }}
    >
      <Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <input
        className="h-full min-w-0 flex-1 bg-transparent px-1 text-sm outline-none"
        maxLength={250}
        aria-label={t("Aggiunta rapida in commessa")}
        placeholder={t("Es. Confermare la posa domani urgente")}
        value={quick}
        onChange={(e) => typeQuick(e.target.value)}
      />
      {intent.parsed && (
        <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
          {[intent.due && dataBreve(intent.due), intent.priority !== "normale" && t(PRIORITY_CONFIG[intent.priority]?.label ?? intent.priority)].filter(Boolean).join(" · ")}
        </span>
      )}
      {quick.trim() && (
        <Button type="submit" size="sm" variant="outline" className="h-7 shrink-0 px-2.5 text-xs">
          {t("Prepara attività")}
        </Button>
      )}
      <button
        type="button"
        aria-expanded={silvio}
        aria-label={t("Silvio · Crea da voce o messaggio")}
        title={t("Silvio · Crea da voce o messaggio")}
        className="tap-compact grid size-7 !min-h-0 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-muted aria-expanded:text-foreground"
        onClick={() => setSilvio(!silvio)}
      >
        <Sparkles aria-hidden className="size-4" />
      </button>
    </form>
  );
  const azioni = (
    <>
      {editable && (
        <Button variant="outline" size="sm" className="h-9 gap-1.5 max-sm:w-9 max-sm:p-0" aria-label={t("Applica modello")} title={t("Applica modello")} onClick={() => setApplyTemplate(true)}>
          <ClipboardList aria-hidden className="size-4" />
          <span className="max-sm:hidden">{t("Applica modello")}</span>
        </Button>
      )}
      {editable && permissions.canEditSettingsOrders && (
        <Button variant="outline" size="sm" className="h-9 gap-1.5 max-sm:hidden" onClick={() => setConfig(true)}>
          <Settings2 aria-hidden className="size-4" />
          {t("Modello aziendale")}
        </Button>
      )}
      {editable && (
        <Button
          size="sm"
          className="h-9 gap-1.5 max-sm:flex-1"
          onClick={() => {
            setDraft(emptyDraft());
            setCreating(true);
          }}
        >
          <Plus aria-hidden className="size-4" />
          {t("Nuova attività")}
        </Button>
      )}
    </>
  );
  const filtri = rows.length > 0 && !tasks.isError && (
    <FiltriSezione
      etichetta={t("Filtra attività")}
      scelto={filter}
      onScegli={setFilter}
      voci={(
        [
          ["aperte", "Aperte", 0],
          ["pronte", "Da fare adesso", counts.ready],
          ["scadute", "Scadute", counts.late],
          ["bloccate", "In attesa", counts.blocked],
          ["senza-responsabile", "Da assegnare", counts.unassigned],
          ["completate", "Completate", counts.done],
          ["tutte", "Tutte", 0],
        ] as const
      )
        // Un filtro che non troverebbe niente non si mostra, tranne quello in uso.
        .filter(([valore, , n]) => n > 0 || valore === "aperte" || valore === "tutte" || valore === filter)
        .map(([valore, nome, n]) => ({ valore, nome: t(nome), n: n > 0 ? n : null }))}
    />
  );
  const corpo = (
    <section aria-label={t("Attività della commessa")} className="space-y-3">
      {/* Dentro una finestra il titolo lo dice la finestra: comandi e aggiunta rapida su una riga. */}
      {inFinestra && (
        <div className="flex flex-wrap items-center gap-2">
          {rapida || <span className="flex-1" />}
          {azioni}
        </div>
      )}
      <BarraSezione>
        {!inFinestra && rapida}
        {filtri}
      </BarraSezione>
      {editable && silvio && (
        <div className="space-y-2 rounded-xl border bg-card p-3 text-sm">
          <p className="text-xs text-muted-foreground">
            {t("Scrivi o detta «A Marco controllare la posa domani urgente». Verifica la bozza prima di salvarla.")}
          </p>
          <AudioNote busy={inCorso} delegate={prepare} />
          <Textarea
            aria-label={t("Messaggio da trasformare in attività")}
            value={quick}
            onChange={(e) => typeQuick(e.target.value)}
            placeholder={t("Incolla un messaggio…")}
            rows={2}
          />
          <Button size="sm" variant="outline" disabled={!quick.trim()} onClick={() => prepare(quick)}>
            {t("Crea bozza")}
          </Button>
        </div>
      )}
      {tasks.isSuccess && rows.length > 0 && (
        <details className="group rounded-xl border bg-card text-sm">
          <summary className="flex min-h-10 cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-0.5 rounded-xl px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex items-center gap-2 font-medium">
              <ChevronRight aria-hidden className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
              {t("Avanzamento per fase")}
            </span>
            <span className="flex items-center gap-2 text-xs tabular-nums text-muted-foreground">
              <span
                role="progressbar"
                aria-label={t("Avanzamento ufficio")}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round((counts.done / counts.total) * 100)}
                className="h-1.5 w-24 overflow-hidden rounded-full bg-muted max-sm:hidden"
              >
                <span className="block h-full rounded-full bg-primary" style={{ width: `${(counts.done / counts.total) * 100}%` }} />
              </span>
              {inFinestra && <span>{t("{fatte} di {totale} completate", { fatte: counts.done, totale: counts.total })}</span>}
            </span>
            {blockedLate > 0 && <span className="text-xs text-destructive">{t("In attesa oltre il termine")} · {blockedLate}</span>}
          </summary>
          <div className="divide-y border-t px-3">
            {[...OFFICE_STAGES, ...GRUPPI_AMBITO].map(([key, label]) => {
              const g = progress.phases.get(key);
              if (!g) return null;
              const next = g.next;
              return (
                <div key={key} className="grid gap-x-6 gap-y-1 py-2.5 md:grid-cols-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{t(label)}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">{g.closed}/{g.total}</span>
                    </div>
                    <div role="progressbar" aria-label={t(label)} aria-valuemin={0} aria-valuemax={g.total} aria-valuenow={g.closed} className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(100 * g.closed) / g.total}%` }} />
                    </div>
                    <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground empty:hidden">
                      {g.last && <span>{t("Ultima scadenza")} · {dataBreve(g.last)}</span>}
                      {g.missing > 0 && <span>{t("Senza data")} · {g.missing}</span>}
                      {g.late > 0 && <span className="text-destructive">{t("Oltre il termine")} · {g.late}</span>}
                    </div>
                  </div>
                  {next ? (
                    <button type="button" className="min-w-0 rounded-lg px-2 py-1 text-start hover:bg-muted" onClick={() => apri(next.id)}>
                      <span className="block truncate text-xs text-muted-foreground">{t("Prossima attività")} · {who(next)}</span>
                      <span className="block truncate font-medium">{next.title}</span>
                    </button>
                  ) : (
                    <span className="self-center px-2 text-xs text-muted-foreground">{g.closed === g.total ? t("Completata") : t("In attesa")}</span>
                  )}
                </div>
              );
            })}
            {progress.blockers.map(({ row, count }) => (
              <button key={row.id} type="button" onClick={() => apri(row.id)} className="flex min-h-10 w-full items-center gap-2 text-start hover:text-primary">
                <span className="min-w-0 truncate font-medium">{row.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{t("Attività in attesa")} · {count}</span>
              </button>
            ))}
          </div>
        </details>
      )}
      {people.isError && (
        <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
          {t("Nomi dei responsabili non disponibili.")}{" "}
          <button type="button" className="font-medium underline" onClick={() => void people.refetch()}>
            {t("Riprova")}
          </button>
        </p>
      )}
      {tasks.isLoading ? (
        <ElencoInArrivo />
      ) : tasks.isError ? (
        <ErroreElenco riprova={() => void tasks.refetch()} />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          {rows.length ? (
            <OfficeTaskList
              key={scope}
              {...{ scope, visible, recenti, editable, admin, statuses, names, who, blocked, cambia, cambiaMolte }}
              pending={inCorso}
              tutte={rows}
              chiave={filter + "|" + search}
              company={companyId!}
              user={user?.id ?? ""}
              people={candidates}
              open={apri}
              stage={gruppoAttivita}
              stages={[...OFFICE_STAGES, ...GRUPPI_AMBITO]}
              apriCompletate={filter === "aperte" ? () => setFilter("completate") : undefined}
              cerca={
                <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
                  <Search aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    aria-label={t("Cerca tra le attività della commessa")}
                    placeholder={t("Cerca attività o responsabile…")}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="h-8 pe-8 ps-8 md:text-xs"
                  />
                  {search && (
                    <button type="button" aria-label={t("Pulisci ricerca")} onClick={() => setSearch("")} className="tap-compact absolute inset-y-0 end-1 my-auto grid size-6 !min-h-0 place-items-center rounded text-muted-foreground hover:text-foreground">
                      <X aria-hidden className="size-3.5" />
                    </button>
                  )}
                </div>
              }
              vuoto={
                <div className="px-4 py-8 text-center text-sm">
                  <p className="font-medium">{t("Nessuna attività per questa vista")}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{t("Cambia filtro o ricerca per vedere le altre attività.")}</p>
                  <Button
                    className="mt-3"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setFilter("tutte");
                      setSearch("");
                    }}
                  >
                    {t("Mostra tutte")}
                  </Button>
                </div>
              }
            />
          ) : (
            <div className="px-4 py-8 text-center text-sm">
              <ListTodo aria-hidden className="mx-auto mb-2 size-6 text-muted-foreground" />
              <p className="font-medium">{t("Nessuna attività su questa commessa")}</p>
              <p className="mx-auto mt-1 max-w-lg text-xs text-muted-foreground">
                {editable ? t("Parti da una fase del lavoro o applica il modello aziendale.") : t("Le attività collegate appariranno qui.")}
              </p>
              {editable && (
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {ESEMPI.map((esempio) => (
                    <Button
                      key={esempio}
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setDraft({ ...emptyDraft(), title: t(esempio) });
                        setCreating(true);
                      }}
                    >
                      <Plus aria-hidden className="size-3.5" />
                      {t(esempio)}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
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
        <Suspense fallback={<SchedaInArrivo chiudi={() => setSelected(null)} />}>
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
            messaggi={suiMessaggi}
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
          {...dopoNuova}
          ampiezza="modulo"
          struttura="scorrevole"
          className="task-editor-dialog gap-3"
        >
          <DialogHeader>
            <DialogTitle>{t("Nuova attività")}</DialogTitle>
            <DialogDescription className="sr-only">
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
                className="space-y-3"
                aria-label={t("Flusso della commessa")}
              >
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
                    <span className="block text-xs text-amber-700 dark:text-amber-400">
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
  if (inFinestra) return corpo;
  return (
    <RiquadroCommessa
      vista
      icona={<ListTodo />}
      titolo={t("Attività")}
      riassunto={tasks.isSuccess && rows.length > 0 ? t("{fatte} di {totale} completate", { fatte: counts.done, totale: counts.total }) : undefined}
      etichettaAzioni={t("Attività della commessa")}
      azioni={<>
        {/* Dentro una finestra ⌘K resta alla pagina che sta sotto. */}
        <TaskCommands
          className="max-sm:hidden"
          rows={rows}
          describe={who}
          open={(r) => apri(r.id)}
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
        {azioni}
      </>}
    >
      {corpo}
    </RiquadroCommessa>
  );
}
