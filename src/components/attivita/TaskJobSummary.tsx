import { useState, type ReactNode } from "react";
import { ChevronRight, ListTree, Plus } from "lucide-react";
import { taskRow } from "./TaskSection";
import { SubtaskList } from "./SubtaskList";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Job } from "@/lib/attivita/workspace";

type Props = {
  jobs: Job[];
  total: number;
  person: (id: string) => string;
  add?: () => void;
  /** Il modulo della delega è aperto qui sotto: la riga resta e lo richiude. */
  open?: boolean;
  disabled?: boolean;
  failed?: boolean;
  retry?: () => void;
  base: string;
  company: string;
  readOnly: boolean;
  /** Modulo della delega, subito sotto la riga che l'ha aperto. */
  children?: ReactNode;
};

const priority: Record<string, number> = { urgente: 4, alta: 3, normale: 2, bassa: 1 };

export function TaskJobSummary({ jobs, total, person, add, open = false, disabled, failed, retry, base, company, readOnly, children }: Props) {
  const t = useT();
  const [sort, setSort] = useState("default");
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState(false);
  if (failed && !jobs.length) return <button type="button" onClick={retry} className={taskRow}>
    <ListTree size={16} aria-hidden className="shrink-0 text-muted-foreground" />{t("Incarichi non disponibili · Riprova")}
  </button>;
  if (!jobs.length) return add ? <><button type="button" data-delega="" onClick={add} disabled={disabled} aria-expanded={open} className={taskRow}>
    <ListTree size={16} aria-hidden className="shrink-0 text-muted-foreground" />{t("+ Delega attività").replace(/^\+ */, "")}
    <Plus size={15} aria-hidden className={"ms-auto shrink-0 transition-transform " + (open ? "rotate-45 " : "") + "text-eic-orange-deep dark:text-orange-300"} />
  </button>{children}</> : null;
  const complete = jobs.length === total;
  const done = jobs.filter(j => j.done).length;
  const assignee = (j: Job) => j.task.assigned_to ? person(j.task.assigned_to) : t("Da assegnare");
  const late = jobs.filter(j => j.late).length;
  const ordered = jobs.filter(j => filter === "all" || (filter === "late" ? j.late : !j.done)).sort((a, b) => {
    switch (sort) {
      case "date": return (a.due || "9999").localeCompare(b.due || "9999");
      case "person": return assignee(a).localeCompare(assignee(b));
      case "priority": return (priority[b.task.priority] ?? 0) - (priority[a.task.priority] ?? 0);
      default: return 0;
    }
  });
  return (
    <section aria-label={t("Incarichi")} className="task-jobs min-w-0 px-2 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex flex-1 items-center gap-2.5 text-sm font-semibold">
          <ListTree size={16} aria-hidden className="shrink-0 text-muted-foreground" />
          {t("Incarichi")}
          {complete && total > 0 && <>
            <span className="text-xs font-normal tabular-nums text-muted-foreground">{done}/{total}</span>
            <progress aria-label={t("Completati")} className="task-barra h-1.5 w-14" value={done} max={total} />
          </>}
        </h3>
        {add && <button type="button" data-delega="" onClick={add} disabled={disabled} aria-expanded={open} className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-medium text-eic-orange-deep hover:bg-orange-50 hover:text-orange-800 dark:text-orange-300 dark:hover:bg-orange-950">
          <Plus size={15} aria-hidden className={"transition-transform" + (open ? " rotate-45" : "")} />{t("Delega")}
        </button>}
      </div>
      {children}
      {(jobs.length > 1 || filter !== "all") && <div className="my-2 flex flex-wrap items-center gap-1">
        {([["all",t("Tutti"),jobs.length],["open",t("Aperti"),jobs.length-done],["late",t("In ritardo"),late]] as const).filter(([id,,count]) => id !== "late" || count > 0 || filter === "late").map(([id,label,count]) =>
          <button key={id} type="button" aria-pressed={filter === id}
            onClick={() => { setFilter(id); setExpanded(false); }}
            className={"min-h-8 rounded-full px-3 text-xs hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary" + (id === "late" && count > 0 ? " font-medium text-destructive" : "")}>
            {label} · {count}
          </button>)}
        {jobs.length > 1 && (
          <select aria-label={t("Ordina per")} value={sort} onChange={e => setSort(e.target.value)} className="task-quiet-select ms-auto">
            <option value="default">{t("Ordina per")}</option>
            <option value="date">{t("Scadenza")}</option>
            <option value="person">{t("Responsabile")}</option>
            <option value="priority">{t("Priorità")}</option>
          </select>
        )}
      </div>}
      {!ordered.length && !!jobs.length && <p role="status" className="py-2 text-sm text-muted-foreground">{t("Nessuna attività")}</p>}
      {!!ordered.length && <SubtaskList rows={expanded ? ordered : ordered.slice(0, 4)}
        company={company} readOnly={readOnly} base={base} newTab />}
      {ordered.length > 4 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="flex min-h-10 items-center gap-1 text-xs text-primary">
        <ChevronRight size={14} className={expanded ? "rotate-90" : ""} />
        {expanded ? t("Riduci") : t("Tutti") + " (" + ordered.length + ")"}
      </button>}
    </section>
  );
}
