import { Fragment, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useIsMutating, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CalendarDays, Check, CheckCircle2, CircleDashed, Flag, Loader2, LockKeyhole, UserRound } from "lucide-react";
import { addDays, format, parseISO } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { getTaskStatusLabel, type TaskStatusDefinition } from "@/lib/taskStatuses";
import { invalidateOfficeWorkspace } from "@/lib/orders/officeWorkspace";
import { matchesTask, taskToday } from "@/lib/attivita/workspace";
import { canReceiveTask } from "@/lib/attivita/recipients";
import type { MailRow } from "@/lib/attivita/collaboration";
import { editable, editSubtask, failed, priorities, type Field, type Access } from "@/lib/attivita/editSubtask";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
type Option = { value: string; label: string };
const labels = {
  assigned_to: "Cambia assegnatario", status: "Cambia stato",
  priority: "Cambia priorità", due_date: "Cambia scadenza",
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
  return <div className="min-w-0 divide-y">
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
  const update = useMutation({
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
  const control = (field: Field, icon: ReactNode, text: string, tone = "") => {
    const enabled = editable(task, field, access, statuses) && (field === "due_date" || !!options[field].length);
    const label = t(labels[field]) + " · " + task.title;
    const style = "subtask-value " + tone;
    const hint = field === "due_date" && late ? t("In ritardo") + " · " + text : text;
    const content = <>{icon}<span className="truncate">{text}</span></>;
    if (!enabled) return <span className={style} title={hint}>{content}</span>;
    return <Popover open={active === field} onOpenChange={open => {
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
  const action=task.stage==="review"&&access.admin?["done","Verifica e completa"]:task.assigned_to===access.user&&task.stage==="todo"?["active","Prendi in carico"]:task.assigned_to===access.user&&task.stage==="active"?["review","Invia in verifica"]:null;
  const destination=action&&statuses.find(s=>s.stage===action[0]);
  return <div className="subtask-row" aria-busy={busy}>
    <div className="subtask-line">
      <Link to={base + "?tab=posta&scheda=" + encodeURIComponent(task.id)}
        target={newTab ? "_blank" : undefined} rel={newTab ? "noopener noreferrer" : undefined}
        title={newTab ? t("Apri in una nuova scheda") : task.title}
        className="flex min-h-9 min-w-0 items-center gap-2 text-sm font-medium hover:text-primary">
        {busy && <Loader2 aria-label={t("Salvataggio in corso…")} size={15} className="shrink-0 animate-spin" />}
        {blocking && !done && <LockKeyhole size={14} className="shrink-0 text-destructive" aria-label={t("Bloccante")} />}
        <span className="[overflow-wrap:anywhere]">{task.title}</span>
        <ArrowUpRight size={14} aria-hidden className="shrink-0 text-muted-foreground" />
      </Link>
      <div className="subtask-fields">
        {control("assigned_to", <UserRound />, name)}
        {control("status", done ? <CheckCircle2 /> : <CircleDashed />, t(getTaskStatusLabel(task.status, statuses)),
          done ? "text-emerald-700 dark:text-emerald-300" : "text-primary")}
        {control("priority", <Flag />, options.priority.find(o => o.value === task.priority)?.label ?? t("Normale"),
          task.priority === "urgente" ? "text-destructive" : task.priority === "alta" ? "text-amber-700 dark:text-amber-300" : "")}
        {control("due_date", <CalendarDays />, !due ? t("Senza data") : due === today ? t("Oggi") : due.split("-").reverse().join("/"),
          late ? "text-destructive" : "")}
      </div>
    </div>
  </div>;
}

function FieldPicker({ field, current, options, save }: {
  field: Field; current: string; options: Option[]; save: (value: string) => void;
}) {
  const t = useT();
  const [search, setSearch] = useState("");
  const [date, setDate] = useState(current.slice(0, 10));
  const results = options.filter(o => matchesTask(search, o.label));
  const item = "flex min-h-10 w-full items-center gap-2 rounded-md px-2 text-start text-sm hover:bg-muted focus-visible:bg-muted aria-pressed:bg-primary/10";
  return <div className="space-y-1" onKeyDown={e => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
    <p className="px-2 py-1 text-xs font-medium text-muted-foreground">{t(labels[field])}</p>
    {field === "due_date" ? <>
      <input type="date" aria-label={t("Scadenza")} className="w-full rounded-md border bg-background p-2"
        value={date} onChange={e => setDate(e.target.value)} />
      <button type="button" className="min-h-10 w-full rounded-md bg-primary text-sm text-primary-foreground disabled:opacity-50"
        disabled={!date} onClick={() => save(date)}>{t("Salva")}</button>
      <button type="button" className={item} onClick={() => save(taskToday())}>{t("Oggi")}</button>
      <button type="button" className={item} onClick={() => save(format(addDays(parseISO(taskToday()), 1), "yyyy-MM-dd"))}>{t("Domani")}</button>
      {current && <button type="button" className={item + " text-destructive"} onClick={() => save("")}>{t("Rimuovi data")}</button>}
    </> : <>
      {field === "assigned_to" && <input type="search" value={search} onChange={e => setSearch(e.target.value)}
        placeholder={t("Cerca una persona…")} aria-label={t("Cerca una persona")} className="w-full rounded-md border bg-background p-2" />}
      <div className="max-h-56 overflow-y-auto">
        {results.map(o => <button key={o.value} type="button" className={item}
          aria-pressed={o.value === current} onClick={() => save(o.value)}>
          <span className="flex-1 [overflow-wrap:anywhere]">{o.label}</span>
          {o.value === current && <Check size={15} />}
        </button>)}
        {!results.length && <p className="p-2 text-sm">{t("Nessun risultato")}</p>}
      </div>
    </>}
  </div>;
}
