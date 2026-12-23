import { TASK_REVIEW_FILTER, TASK_COMPLETED_WEEK_FILTER } from "@/lib/attivita/statFilters";
import { pillola } from "@/components/attivita/taskViewStyles";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Filtro = "active" | "expiring" | "overdue" | "review-stage" | "completed-week";

/** Le stesse pillole della pagina personale: il numero accanto al nome, un clic filtra. */
export function TaskStatCards({ activeFilter, active, inReview = 0, expiring, overdue, completedThisWeek, onFilterClick }: {
  activeFilter?: string;
  active: number; inReview?: number; expiring: number; overdue: number; completedThisWeek: number;
  onFilterClick: (filter: Filtro) => void;
}) {
  const t = useT();
  const pillole: [Filtro, string, number][] = [
    ["active", "Attive", active], [TASK_REVIEW_FILTER, "In revisione", inReview], ["expiring", "Oggi e domani", expiring],
    ["overdue", "Scadute", overdue], [TASK_COMPLETED_WEEK_FILTER, "Completate settimana", completedThisWeek],
  ];
  return <div role="group" aria-label={t("Riepilogo attività")} className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide sm:flex-wrap sm:gap-1 sm:overflow-visible">
    {pillole.map(([filtro, nome, numero]) => <button type="button" key={filtro} aria-pressed={filtro === activeFilter} onClick={() => onFilterClick(filtro)} className={cn(pillola, "max-sm:h-8 max-sm:px-3")}>
      {t(nome)}{numero > 0 && <> <span className={cn("tabular-nums", filtro === "overdue" && filtro !== activeFilter ? "font-semibold text-destructive" : "opacity-80")}>{numero}</span></>}
    </button>)}
  </div>;
}
