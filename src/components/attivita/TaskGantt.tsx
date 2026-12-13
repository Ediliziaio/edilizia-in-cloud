import { useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { giornoRoma } from "@/lib/attivita/squadra";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
export default function TaskGantt({
  rows,
  open,
  project,
  person,
}: {
  rows: DashboardTask[];
  open: (r: DashboardTask) => void;
  project: (r: DashboardTask) => string;
  person: (r: DashboardTask) => string;
}) {
  const today = giornoRoma(new Date());
  const [offset, setOffset] = useState(0);
  const days = Array.from({ length: 14 }, (_, i) =>
    format(addDays(parseISO(today), offset + i), "yyyy-MM-dd"),
  );
  const ordered = [...rows].sort(
    (a, b) =>
      project(a).localeCompare(project(b)) ||
      (a.due_date || "z").localeCompare(b.due_date || "z"),
  );
  return (
    <section className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={() => setOffset(offset - 14)}>← 14 giorni</button>
        <button
          className="rounded border px-3 py-1"
          onClick={() => setOffset(0)}
        >
          Oggi
        </button>
        <button onClick={() => setOffset(offset + 14)}>14 giorni →</button>
        <strong>
          {format(parseISO(days[0]), "dd/MM/yyyy")} –{" "}
          {format(parseISO(days[13]), "dd/MM/yyyy")}
        </strong>
      </div>
      <div className="overflow-auto rounded-xl border bg-card">
        <div className="min-w-[760px] divide-y">
          <div className="grid grid-cols-[200px_repeat(14,1fr)] bg-muted text-center text-xs">
            <b className="sticky left-0 bg-muted p-2 text-left">
              Progetto · Attività
            </b>
            {days.map((d) => (
              <span
                className={d === today ? "bg-blue-600 py-2 text-white" : "py-2"}
                key={d}
              >
                {d.slice(-2)}
              </span>
            ))}
          </div>
          {ordered.map((r) => {
            const end = r.due_date?.slice(0, 10);
            const start = r.planned_start?.slice(0, 10);
            const first = start || end,
              last = end || start;
            const outside =
              first && last && (first > days[13] || last < days[0]);
            return (
              <button
                aria-label={[project(r), person(r), r.title, start, end]
                  .filter(Boolean)
                  .join(" · ")}
                key={r.id}
                onClick={() => open(r)}
                className="grid w-full grid-cols-[200px_repeat(14,1fr)] items-stretch text-left hover:bg-muted/40"
              >
                <span
                  className="sticky left-0 z-10 truncate bg-card p-2"
                  title={r.title}
                >
                  <small className="block truncate text-muted-foreground">
                    {project(r)} · {person(r)}
                  </small>
                  {r.title}
                </span>
                {!first || outside ? (
                  <span className="col-span-14 self-center pl-3 text-xs text-muted-foreground">
                    {first
                      ? (first > days[13] ? "→ " : "← ") +
                        [start, end].filter(Boolean).join(" – ")
                      : "Senza data"}
                  </span>
                ) : (
                  days.map((d) => (
                    <span
                      aria-hidden
                      className={
                        "flex items-center border-l " +
                        (d === today ? "bg-blue-50" : "")
                      }
                      key={d}
                      title={[start, end].filter(Boolean).join(" – ")}
                    >
                      {first && last && d >= first && d <= last && (
                        <span
                          className={
                            "h-4 w-full " +
                            (d === first ? "rounded-l-full " : "") +
                            (d === last ? "rounded-r-full " : "") +
                            (d === end
                              ? "bg-indigo-700"
                              : start && end
                                ? "bg-blue-400"
                                : "bg-amber-500")
                          }
                        />
                      )}
                    </span>
                  ))
                )}
              </button>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Blu · periodo previsto　 Viola · scadenza　 Arancio · solo inizio.
        Seleziona un’attività per modificarla.
      </p>
    </section>
  );
}
