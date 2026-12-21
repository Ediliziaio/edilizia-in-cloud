import { useState } from "react";
import { ArrowUpRight, CheckCircle2, ChevronRight, CircleDashed, LockKeyhole, Plus } from "lucide-react";
import { Link } from "react-router-dom";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { Job } from "@/lib/attivita/workspace";

type Props = {
  jobs: Job[];
  total: number;
  person: (id: string) => string;
  add?: () => void;
  base: string;
};

const priority: Record<string, number> = { urgente: 4, alta: 3, normale: 2, bassa: 1 };

export function TaskJobSummary({ jobs, total, person, add, base }: Props) {
  const t = useT();
  const [sort, setSort] = useState("default");
  const [expanded, setExpanded] = useState(false);
  if (!jobs.length && !add) return null;
  const complete = jobs.length === total;
  const done = jobs.filter(j => j.done).length;
  const assignee = (j: Job) => j.task.assigned_to ? person(j.task.assigned_to) : t("Da assegnare");
  const ordered = [...jobs].sort((a, b) => {
    switch (sort) {
      case "date": return (a.due || "9999").localeCompare(b.due || "9999");
      case "person": return assignee(a).localeCompare(assignee(b));
      case "priority": return (priority[b.task.priority] ?? 0) - (priority[a.task.priority] ?? 0);
      default: return 0;
    }
  });
  return (
    <section aria-label={t("Incarichi")} className="min-w-0 border-y py-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex flex-1 items-center gap-2 text-sm font-semibold">
          {t("Incarichi")}
          {complete && total > 0 && <>
            <span className="text-xs font-normal tabular-nums text-muted-foreground">{done}/{total}</span>
            <progress aria-label={t("Completati")} className="h-1.5 w-14 accent-emerald-600" value={done} max={total} />
          </>}
        </h3>
        {jobs.length > 1 && (
          <select aria-label={t("Ordina per")} value={sort} onChange={e => setSort(e.target.value)}
            className="h-9 max-w-full rounded-lg border bg-background px-2 text-xs">
            <option value="default">{t("Ordina per")}</option>
            <option value="date">{t("Scadenza")}</option>
            <option value="person">{t("Responsabile")}</option>
            <option value="priority">{t("Priorità")}</option>
          </select>
        )}
        {add && <button type="button" onClick={add} className="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-xs font-medium text-primary hover:bg-primary/10">
          <Plus size={15} />{t("Delega")}
        </button>}
      </div>
      {(expanded ? ordered : ordered.slice(0, 4)).map(job => {
        const Icon = job.done ? CheckCircle2 : job.blocking ? LockKeyhole : CircleDashed;
        return (
          <Link key={job.task.id} to={base + "?tab=posta&scheda=" + encodeURIComponent(job.task.id)}
            target="_blank" rel="noopener noreferrer" title={t("Apri in una nuova scheda")}
            className="group flex min-h-12 items-center gap-3 border-t px-1 py-2 text-sm hover:bg-muted/50">
            <Icon size={16} aria-label={job.done ? t("Completati") : job.blocking ? t("Bloccante") : t("Aperti")}
              className={job.done ? "shrink-0 text-emerald-600" : job.blocking ? "shrink-0 text-destructive" : "shrink-0 text-muted-foreground"} />
            <span className="min-w-0 flex-1">
              <span className="block font-medium group-hover:text-primary [overflow-wrap:anywhere]">{job.task.title}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {assignee(job)}
                {!job.done && (job.task.priority === "urgente" || job.task.priority === "alta") && (
                  <span className="ms-2 font-medium text-amber-700 dark:text-amber-300">
                    {job.task.priority === "urgente" ? t("Urgente") : t("Alta")}
                  </span>
                )}
              </span>
            </span>
            <span className={job.late ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>
              {job.late && <span className="block">{t("In ritardo")}</span>}
              {job.due?.split("-").reverse().join("/") || t("Senza data")}
            </span>
            <ArrowUpRight size={14} className="shrink-0 text-muted-foreground" />
          </Link>
        );
      })}
      {jobs.length > 4 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="flex min-h-10 items-center gap-1 text-xs text-primary">
        <ChevronRight size={14} className={expanded ? "rotate-90" : ""} />
        {expanded ? t("Riduci") : t("Tutti") + " (" + jobs.length + ")"}
      </button>}
    </section>
  );
}
