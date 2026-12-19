import { ListTodo, AlertTriangle, Clock, CheckCircle2, Eye } from "lucide-react";
import { TASK_REVIEW_FILTER, TASK_COMPLETED_WEEK_FILTER } from "@/lib/attivita/statFilters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface TaskStatCardsProps {
  compact?: boolean;
  active: number;
  activeFilter?: string;
  inReview?: number;
  expiring: number;
  overdue: number;
  completedThisWeek: number;
  onFilterClick?: (filter: "active" | "expiring" | "overdue" | "done" | "review-stage" | "completed-week") => void;
}

/** Cinque indicatori compatti, navigabili e coerenti con gli stati aziendali. */
export function TaskStatCards({ compact, activeFilter, active, inReview = 0, expiring, overdue, completedThisWeek, onFilterClick }: TaskStatCardsProps) {
  const t = useT();
  // Etichette brevi sui display stretti; il periodo completo resta nel titolo.
  const stats: Array<{
    label: string; value: number; icon: typeof ListTodo; color: string;
    filter: "active" | "expiring" | "overdue" | "review-stage" | "completed-week";
    breve?: string; resto?: string;
  }> = [
    { label: "Attive", value: active, icon: ListTodo, color: "text-primary", filter: "active" as const },
    { label: "In revisione", value: inReview, icon: Eye, color: "text-amber-700", filter: TASK_REVIEW_FILTER },
    { label: "In scadenza 48h", value: expiring, icon: Clock, color: "text-warning", filter: "expiring" as const, breve: "In scadenza", resto: " 48h" },
    { label: "Scadute", value: overdue, icon: AlertTriangle, color: "text-destructive", filter: "overdue" as const },
    { label: "Completate settimana", value: completedThisWeek, icon: CheckCircle2, color: "text-success", filter: TASK_COMPLETED_WEEK_FILTER, breve: "Completate", resto: " settimana" },
  ];

  if(compact) return <div className="flex items-center gap-1 overflow-x-auto rounded-lg border bg-card p-1">
    {stats.map(stat=><button type="button" key={stat.filter} disabled={!onFilterClick} aria-pressed={stat.filter===activeFilter}
      onClick={()=>onFilterClick?.(stat.filter)}
      className={cn("flex flex-1 items-center justify-between gap-3 whitespace-nowrap rounded-md px-3 py-2 text-xs hover:bg-muted",stat.filter===activeFilter && "bg-primary/10 text-primary ring-1 ring-inset ring-primary/20")}>
      {t(stat.label)}<strong className={cn("tabular-nums",stat.color)}>{stat.value}</strong>
    </button>)}
  </div>;
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5" aria-label={t("Riepilogo attività")}>
      {stats.map((stat) => {
        const clickable = stat.value > 0 && !!onFilterClick;
        return (
          <button
            key={stat.label}
            type="button"
            disabled={!clickable}
            aria-pressed={stat.filter === activeFilter}
            title={clickable ? t("Mostra: {filtro}", { filtro: t(stat.label).toLowerCase() }) : undefined}
            onClick={clickable ? () => onFilterClick?.(stat.filter) : undefined}
            className={cn(
              "group flex min-w-0 items-center gap-3 rounded-xl border bg-card px-3 py-3 text-left transition-colors motion-reduce:transition-none",
              stat.filter === activeFilter ? "border-primary/40 bg-primary/5" : "border-border/70",
              clickable
                ? "cursor-pointer hover:border-primary/40 hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                : "cursor-default",
            )}
          >
            <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted/60", stat.color)}><stat.icon aria-hidden="true" className="h-4 w-4" /></span>
            <span className="min-w-0 space-y-1">
            <span className="block text-xl font-semibold tabular-nums leading-none tracking-tight">{stat.value}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {t(stat.breve ?? stat.label)}
              {stat.resto && <span className="hidden xl:inline">{" "}{t(stat.resto.trim())}</span>}
            </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
