import { useState } from "react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  filterDashboardTasks,
  type DashboardTask,
} from "@/lib/attivita/dashboardTasks";
import {
  getNextTaskStatusForQuickAction,
  isTaskBlockedStatus,
  type TaskStatusDefinition,
} from "@/lib/taskStatuses";
import { format } from "date-fns";

export function PrimeTre({
  rows,
  today,
  statuses,
  apri,
  procedi,
}: {
  rows: DashboardTask[];
  today: Date;
  statuses: TaskStatusDefinition[];
  apri: (r: DashboardTask) => void;
  procedi?: (r: DashboardTask) => void;
}) {
  const t = useT();
  const [mostra, setMostra] = useState(false);
  if (!rows.length) return null;
  const prime = mostra
    ? filterDashboardTasks(rows, "tutte", today, "", null, statuses)
        .filter(
          (r) => !r.completed_at && !isTaskBlockedStatus(r.status, statuses),
        )
        .slice(0, 3)
    : [];
  return (
    <section className="rounded-lg border bg-card text-sm">
      <button
        className="flex min-h-11 w-full bg-muted/30 items-center justify-between gap-2 px-3 text-start font-semibold"
        type="button"
        aria-expanded={mostra}
        onClick={() => setMostra(!mostra)}
      >
        {t("Le mie priorità")}{" "}
        <span className="text-xs font-normal text-primary">
          {t(mostra ? "Nascondi" : "Mostra le prime 3")}
        </span>
      </button>
      {mostra && (
        <div className="divide-y border-t">
          {!prime.length && (
            <p className="p-3">{t("Nessuna attività pronta nei risultati.")}</p>
          )}
          {prime.map((r, i) => (
            <div key={r.id} className="flex items-center gap-2 px-3">
              <span
                aria-hidden
                className="grid size-6 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary"
              >
                {i + 1}
              </span>
              <button
                type="button"
                className="min-w-0 flex-1 py-2 text-start"
                onClick={() => apri(r)}
              >
                <span className="block truncate font-medium">{r.title}</span>
                <span className="text-xs text-muted-foreground">
                  {r.order?.order_code}{" "}
                  {r.due_date &&
                    r.due_date.slice(0, 10) < format(today, "yyyy-MM-dd") &&
                    t("Scaduta")}{" "}
                  {r.due_date?.slice(0, 10).split("-").reverse().join("/") ??
                    t("Senza data")}
                </span>
              </button>
              {procedi && (
                <button
                  type="button"
                  className="min-h-11 max-w-[42%] px-2 text-xs font-medium text-primary"
                  onClick={() => procedi(r)}
                >
                  {t(
                    getNextTaskStatusForQuickAction(r.status, statuses)
                      .stage === "review"
                      ? "Invia in revisione"
                      : "Completa",
                  )}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
