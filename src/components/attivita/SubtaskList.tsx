import { Fragment, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CheckCircle2, Circle, Flag, Loader2, LockKeyhole, UserRound } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { getTaskStatusDefinition, TASK_STATUS_TONE_CLASSES, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { cn } from "@/lib/utils";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { taskToday } from "@/lib/attivita/workspace";
import { dataBreve } from "@/lib/attivita/dataBreve";
import { canReceiveTask } from "@/lib/attivita/recipients";
import type { MailRow } from "@/lib/attivita/collaboration";
import { editable, editSubtask, failed, priorities, type Field, type Access } from "@/lib/attivita/editSubtask";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { FieldPicker, PRIORITY_DOT, etichetteCampo as labels, type Option } from "./CampoRapido";
import "./subtask-list.css";

type Item = { task: MailRow; blocking?: boolean };
type Props = {
  company: string;
  readOnly?: boolean;
  rows: Item[];
  base?: string;
  newTab?: boolean;
  wrap?: (task: MailRow, child: ReactNode) => ReactNode;
};

export function SubtaskList({ company, readOnly, rows, base = "/azienda/attivita", newTab, wrap }: Props) {
  const t = useT();
  const { user, effectiveCompany } = useAuth();
  const permissions = usePermissions();
  const access: Access = {
    user: user?.id ?? "", company, admin: permissions.isAdmin,
    locked: !!(readOnly || permissions.isLoading || permissions.solaLettura || effectiveCompany?.id !== company),
  };
  const { statuses } = useTaskStatuses(company);
  const { data: staff = [] } = useCompanyStaffUsers(company);
  const names = new Map(staff.map(p => [p.id, [p.first_name, p.last_name].filter(Boolean).join(" ") || t("Utente")]));
  const name = (id: string) => id === access.user ? t("Io") : names.get(id) || t("Utente");
  const people = staff.filter(canReceiveTask).map(p => ({ value: p.id, label: name(p.id) }));
  const options: Record<Field, Option[]> = {
    assigned_to: people,
    priority: Object.entries(priorities).map(([value, label]) => ({ value, label: t(label) })),
    status: statuses.filter(s => s.stage !== "blocked").map(s => ({ value: s.value, label: t(s.label) })),
    due_date: [],
  };
  return <div className={wrap ? "min-w-0 divide-y" : "subtask-table"}>
    {!wrap && <div className="subtask-row subtask-head" aria-hidden>
      <div className="subtask-line">
        <span className="subtask-title">{t("Titolo")}</span>
        <div className="subtask-fields">
          <span>{t("Responsabile")}</span><span>{t("Stato")}</span>
          <span title={t("Priorità")}><Flag className="subtask-flag" /><span className="subtask-priority">{t("Priorità")}</span></span>
          <span>{t("Scadenza")}</span>
        </div>
      </div>
    </div>}
    {rows.map(({ task, blocking }) => {
      const row = <SubtaskRow task={task} blocking={blocking} access={access} statuses={statuses}
        name={task.assigned_to ? name(task.assigned_to) : t("Da assegnare")}
        options={options} base={base} newTab={newTab} />;
      return <Fragment key={task.id}>{wrap ? wrap(task, row) : row}</Fragment>;
    })}
  </div>;
}

function SubtaskRow({ task, blocking, access, statuses, name, options, base, newTab }: Item & {
  access: Access; statuses: TaskStatusDefinition[]; name: string;
  options: Record<Field, Option[]>; base: string; newTab?: boolean;
}) {
  const t = useT();
  const client = useQueryClient();
  const key = ["edit-subtask", access.company, task.id];
  const busy = useIsMutating({ mutationKey: key }) > 0;
  const saving = useRef(false);
  const [active, setActive] = useState<Field | null>(null);
  const [snapshot, setSnapshot] = useState(task);
  const update = useMutation({ meta: { avvisoProprio: true },
    mutationKey: key,
    retry: false,
    mutationFn: ({ field, value, source }: { field: Field; value: string; source?:MailRow }) =>
      editSubtask({ task: source??snapshot, field, value }, access, statuses, new Set(options.assigned_to.map(p => p.value))),
    onSuccess: () => { toast.success(t("Attività aggiornata")); },
    onError: (error) => { toast.error(t(error.message || failed)); },
    onSettled: async () => {
      try {
        await Promise.all([
          invalidateOfficeWorkspace(client, task.order_id),
          client.invalidateQueries({ queryKey: ["task-children"] }),
          client.invalidateQueries({ queryKey: ["task-mail", access.company] }),
        ]);
      } finally { saving.current = false; }
    },
  });
  const done = task.stage === "done";
  const due = task.due_date?.slice(0, 10);
  const today = taskToday();
  const late = !done && task.stage !== "blocked" && task.status !== "in_attesa" && due && due < today;
  const control = (field: Field, icon: ReactNode, text: string, tone = "", badge = "") => {
    const enabled = editable(task, field, access, statuses) && (field === "due_date" || !!options[field].length);
    const label = t(labels[field]) + " · " + task.title;
    const style = "subtask-value " + tone;
    const hint = field === "due_date" && late ? t("In ritardo") + " · " + text : text;
    const content = <>{icon}<span className={cn("truncate", badge)}>{text}</span></>;
    if (!enabled) return <span className={style} title={hint}>{content}</span>;
    return <Popover modal open={active === field} onOpenChange={open => {
      if (open) { setSnapshot(task); setActive(field); }
      else setActive(current => current === field ? null : current);
    }}>
      <PopoverTrigger asChild>
        <button type="button" className={style} title={hint} aria-label={label} aria-description={hint} disabled={busy}>{content}</button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className="w-64 max-w-[calc(100vw-24px)] p-2" aria-label={label}>
        <FieldPicker field={field} current={snapshot[field] ?? ""} options={options[field]}
          save={value => {
            if (busy || saving.current) return;
            setActive(null);
            if ((snapshot[field] ?? "") === value) return;
            saving.current = true;
            update.mutate({ field, value });
          }} />
      </PopoverContent>
    </Popover>;
  };
  // La posta unisce «da fare» e «in corso»: per il colore vale lo stato vero.
  const stato = getTaskStatusDefinition(task.status, statuses);
  const next = statuses.find(s => s.stage === (done ? "todo" : "done"));
  const canToggle = !!next && editable(task, "status", access, statuses);
  const toggle = t(done ? "Riapri" : "Segna come fatta");
  const mark = busy ? <Loader2 aria-hidden className="animate-spin" /> : done ? <CheckCircle2 aria-hidden /> : <Circle aria-hidden />;
  const initials = name.split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
  const dueText = !due ? t("Senza data") : due === today ? t("Oggi") : dataBreve(due, today);
  return <div className="subtask-row" aria-busy={busy}>
    <div className="subtask-line">
      <div className="subtask-title">
        {canToggle ? <button type="button" className="subtask-mark" data-done={done || undefined} disabled={busy}
          title={toggle} aria-label={toggle + " · " + task.title}
          onClick={() => {
            if (busy || saving.current) return;
            saving.current = true;
            update.mutate({ field: "status", value: next.value, source: task });
          }}>{mark}</button> : <span className="subtask-mark" data-done={done || undefined}>{mark}</span>}
        <Link to={base + "?tab=posta&scheda=" + encodeURIComponent(task.id)}
          target={newTab ? "_blank" : undefined} rel={newTab ? "noopener noreferrer" : undefined}
          title={task.title}
          className={"subtask-link hover:text-primary" + (done ? " text-muted-foreground line-through" : "")}>
          {blocking && !done && <LockKeyhole size={14} className="shrink-0 text-destructive" aria-label={t("Bloccante")} />}
          <span className="line-clamp-2 [overflow-wrap:anywhere]">{task.title}</span>
          <ArrowUpRight size={14} aria-hidden className="subtask-open" />
        </Link>
      </div>
      <div className="subtask-fields">
        {control("assigned_to", task.assigned_to ? <span aria-hidden className="subtask-avatar">{initials}</span> : <UserRound aria-hidden />, name,
          task.assigned_to ? "" : "text-muted-foreground")}
        {control("status", null, t(stato.label), "", "rounded-md border px-2 py-0.5 " + TASK_STATUS_TONE_CLASSES[stato.tone].badge)}
        {control("priority", <span aria-hidden className={cn("size-2 shrink-0 rounded-full", PRIORITY_DOT[task.priority] ?? PRIORITY_DOT.normale)} />,
          options.priority.find(o => o.value === task.priority)?.label ?? t("Normale"), "subtask-prio text-muted-foreground")}
        {control("due_date", null, dueText, "tabular-nums " + (late ? "text-destructive" : due === today && !done ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"))}
      </div>
    </div>
  </div>;
}
