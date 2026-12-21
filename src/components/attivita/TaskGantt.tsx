import {critical} from "@/lib/attivita/taskPlus";
import { usePlan } from "./usePlan";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useState } from "react";
import {
  addDays,
  format,
  parseISO,
  differenceInCalendarDays,
  isWeekend,
} from "date-fns";
import { it } from "date-fns/locale";
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  CalendarDays,
  Flag,
  FolderKanban,
} from "lucide-react";
import { giornoRoma } from "@/lib/attivita/squadra";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import {
  getTaskStatusDefinition,
  type TaskStatusDefinition,
} from "@/lib/taskStatuses";

const colors = {
  active: "bg-blue-500",
  review: "bg-violet-500",
  blocked: "bg-amber-500",
  done: "bg-emerald-500",
  todo: "bg-slate-400",
};
const short = (day: string) => format(parseISO(day), "d MMM", { locale: it });
type Props = {
  company: string;
  all: DashboardTask[];
  editable: boolean;
  rows: DashboardTask[];
  open: (r: DashboardTask) => void;
  project: (r: DashboardTask) => string;
  person: (r: DashboardTask) => string;
  statuses: TaskStatusDefinition[];
  projectId: (r: DashboardTask) => string;
};
export default function TaskGantt({
  rows,
  open,
  project,
  person,
  statuses,
  projectId,
  company,
  all,
  editable,
}: Props) {
  const t = useT();
  const today = giornoRoma(new Date());
  const [offset, setOffset] = useState(-2);
  const [span, setSpan] = useState(14);
  const [collapsed, toggle] = useState<string[]>([]);
  const days = Array.from({ length: span }, (_, i) =>
    format(addDays(parseISO(today), offset + i), "yyyy-MM-dd"),
  );
  const groups = new Map<string, DashboardTask[]>();
  for (const r of [...rows].sort(
    (a, b) =>
      project(a).localeCompare(project(b)) ||
      (a.due_date || "z").localeCompare(b.due_date || "z"),
  )) {
    const k = projectId(r);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  }
  const status = (r: DashboardTask) =>
    getTaskStatusDefinition(r.status, statuses);
  const locked = (r: DashboardTask) =>
    !!r.completed_at || ["done", "blocked"].includes(status(r).stage);
  const plan = usePlan(company, all, editable, locked, rows);
  const active=rows.filter(r=>!locked(r));
  const path=plan.edges?.length?critical(active,plan.edges):undefined;
  const undated = rows.filter(r => !r.planned_start && !r.due_date).length;
  const inside = rows.filter(r => {
    const start = (r.planned_start || r.due_date)?.slice(0, 10);
    const end = (r.due_date || r.planned_start)?.slice(0, 10);
    return start && end && start <= days[span-1] && end >= days[0];
  }).length;
  const style = {
    gridTemplateColumns:
      "clamp(164px,24vw,300px) repeat(" + span + ",minmax(42px,1fr))",
  };
  const control =
    "rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-foreground";
  const dayColor = (d: string) =>
    d === today
      ? "bg-blue-50 dark:bg-blue-900/30"
      : isWeekend(parseISO(d))
        ? "bg-muted/60"
        : "";
  return (
    <section className="overflow-hidden rounded-2xl border bg-card text-sm shadow-sm">
      {plan.dialog}
{path===null?<p role="alert">Dipendenze circolari. Controlla il piano.</p>:path&&active.length>0&&<details className="rounded-lg border p-3 text-sm">
<summary className="cursor-pointer font-medium">Percorso critico · {path.days} giorni · {active.filter(r=>path.slack.get(r.id)===0).length} attività senza margine</summary>
<p className="my-2 text-xs text-muted-foreground">Simulazione sulle righe modificabili visibili. Partenza comune, giorni di calendario, un giorno se mancano date. Legami fuori selezione esclusi ({path.missing}).</p>
{active.sort((a,b)=>path.slack.get(a.id)!-path.slack.get(b.id)!).map(r=><button type="button" className="flex w-full justify-between gap-3 border-t py-2 text-left hover:bg-muted" key={r.id} onClick={()=>open(r)}><span>{r.title}</span><span className="shrink-0">{path.slack.get(r.id)?path.slack.get(r.id)+" gg di margine":"Critica"}</span></button>)}</details>}
      <p className="px-4 pt-3 text-muted-foreground" role="status">
        {t("{dentro} nel periodo · {fuori} fuori periodo · {senza} senza data", {dentro: inside, fuori: rows.length-inside-undated, senza: undated})}
      </p>
      {plan.failed && <p role="alert">Dipendenze non disponibili</p>}
      <div
        onDragOver={(e) => {
          if (editable) e.preventDefault();
        }}
        onDrop={plan.drop}
        onDragEnd={plan.reset}
      >
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex items-center gap-2">
            <CalendarDays className="size-5 text-blue-600" />
            <strong>
              {short(days[0])} – {short(days[span - 1])}{" "}
              {days[span - 1].slice(0, 4)}
            </strong>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-muted p-1">
              {[7, 14].map((n) => (
                <button
                  key={n}
                  className="rounded-md px-2 py-1 text-xs font-medium aria-pressed:bg-background aria-pressed:shadow-sm"
                  aria-pressed={span === n}
                  onClick={() => setSpan(n)}
                >
                  {n} giorni
                </button>
              ))}
            </div>
            <div className="flex items-center rounded-lg border">
              <button
                className={control}
                aria-label="Periodo precedente"
                onClick={() => setOffset(offset - span)}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                className="px-2 py-1 font-medium"
                onClick={() => setOffset(-2)}
              >
                Oggi
              </button>
              <button
                className={control}
                aria-label="Periodo successivo"
                onClick={() => setOffset(offset + span)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </div>
        <div className="max-h-[65vh] overflow-auto border-y">
          <div
            style={{
              minWidth: "calc(clamp(164px,24vw,300px) + " + span * 42 + "px)",
            }}
          >
            <div
              className="sticky top-0 z-20 grid border-b bg-card text-center text-xs"
              style={style}
            >
              <div className="sticky left-0 z-10 flex items-center bg-card px-4 font-semibold text-muted-foreground">
                Attività · {rows.length}
              </div>
              {days.map((d) => (
                <div
                  key={d}
                  className={
                    "flex flex-col items-center gap-1 border-l py-2 " +
                    dayColor(d)
                  }
                >
                  <span className="uppercase text-[10px] tracking-wide text-muted-foreground">
                    {format(parseISO(d), "EEE", { locale: it })}
                  </span>
                  <b
                    className={
                      "grid size-7 place-items-center rounded-full " +
                      (d === today ? "bg-blue-600 text-white" : "")
                    }
                  >
                    {d.slice(-2)}
                  </b>
                </div>
              ))}
            </div>
            {Array.from(groups, ([id, items]) => {
              const done = items.filter(
                (r) => status(r).stage === "done",
              ).length;
              const folded = collapsed.includes(id);
              return (
                <div key={id}>
                  <button
                    className="flex w-full items-center gap-2 border-b bg-muted/40 px-3 py-2 text-left font-semibold hover:bg-muted"
                    aria-expanded={!folded}
                    onClick={() =>
                      toggle(
                        folded
                          ? collapsed.filter((x) => x !== id)
                          : [...collapsed, id],
                      )
                    }
                  >
                    <ChevronDown
                      className={folded ? "-rotate-90" : ""}
                      size={15}
                    />
                    <FolderKanban size={16} className="text-blue-600" />
                    {project(items[0])}
                    <span className="ml-2 h-1.5 w-20 overflow-hidden rounded-full bg-slate-200">
                      <span
                        className="block h-full bg-emerald-500"
                        style={{ width: (100 * done) / items.length + "%" }}
                      />
                    </span>
                    <small className="font-normal text-muted-foreground">
                      {done}/{items.length} completate
                    </small>
                  </button>
                  {!folded &&
                    items.map((r) => {
                      const end = r.due_date?.slice(0, 10),
                        start = r.planned_start?.slice(0, 10);
                      const first = start || end,
                        last = end || start;
                      const outside =
                        first &&
                        last &&
                        (first > days[span - 1] || last < days[0]);
                      const state = status(r),
                        late =
                          end &&
                          end < today &&
                          state.stage !== "done" &&
                          state.stage !== "blocked";
                      const label = [
                        r.title,
                        person(r),
                        state.label,
                        start && "Inizio " + short(start),
                        end && "Scadenza " + short(end),
                      ]
                        .filter(Boolean)
                        .join(" · ");
                      const color = colors[state.stage];
                      return (
                        <div
                          key={r.id}
                          data-plan-row
                          className="group grid border-b last:border-b-0 hover:bg-muted/20"
                          style={style}
                        >
                          <button
                            onClick={() => open(r)}
                            aria-label={label}
                            title={label}
                            className="sticky left-0 z-10 min-w-0 bg-card px-3 py-2 text-left hover:text-blue-600"
                          >
                            {plan.parents.has(r.id) && (
                              <span
                                className="block truncate text-xs text-indigo-600"
                                title={plan.parents.get(r.id)?.join(", ")}
                              >
                                ↳ Dopo {plan.parents.get(r.id)?.join(", ")}
                              </span>
                            )}
                            {plan.conflict.has(r.id) && (
                              <span className="block text-xs text-amber-700">
                                Periodi sovrapposti
                              </span>
                            )}
                            <span className="block truncate font-medium">
                              {r.title}
                            </span>
                            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                              <span
                                className={
                                  "size-2 shrink-0 rounded-full " + color
                                }
                              />
                              <span className="truncate">
                                {person(r)} · {state.label}
                              </span>
                              {late && (
                                <Flag
                                  size={12}
                                  className="shrink-0 text-red-600"
                                />
                              )}
                            </span>
                          </button>
                          {!first || !last ? (
                            <button
                              onClick={() => open(r)}
                              className="border-l px-4 text-left text-xs text-muted-foreground hover:underline"
                              style={{ gridColumn: "2/-1" }}
                            >
                              + Pianifica · Senza data
                            </button>
                          ) : outside ? (
                            <button
                              onClick={() =>
                                setOffset(
                                  differenceInCalendarDays(
                                    parseISO(last),
                                    parseISO(today),
                                  ) - 2,
                                )
                              }
                              className="border-l px-4 text-left text-xs text-blue-700 hover:underline"
                              style={{ gridColumn: "2/-1" }}
                            >
                              {first > days[span - 1] ? "→ " : "← "}Vai al{" "}
                              {short(last)}
                            </button>
                          ) : (
                            <>
                              {days.map((d, i) => (
                                <div
                                  aria-hidden
                                  key={d}
                                  className={"border-l " + dayColor(d)}
                                  data-day
                                  style={{ gridRow: 1, gridColumn: i + 2 }}
                                />
                              ))}
                              <button
                                title={label}
                                draggable={editable && !locked(r)}
                                onDragStart={plan.start(r, "move")}
                                aria-label={
                                  (editable && !locked(r)
                                    ? "Ripianifica "
                                    : "Apri ") + label
                                }
                                onClick={() =>
                                  editable && !locked(r)
                                    ? plan.propose({
                                        id: r.id,
                                        delta: 1,
                                        mode: "move",
                                      })
                                    : open(r)
                                }
                                className={
                                  "relative mx-1 flex h-6 items-center justify-center self-center rounded-lg text-xs font-semibold text-white shadow-sm hover:brightness-90 " +
                                  color
                                }
                                style={{
                                  gridRow: 1,
                                  gridColumn:
                                    Math.max(
                                      0,
                                      differenceInCalendarDays(
                                        parseISO(first),
                                        parseISO(days[0]),
                                      ),
                                    ) +
                                    2 +
                                    " / " +
                                    (Math.min(
                                      span - 1,
                                      differenceInCalendarDays(
                                        parseISO(last),
                                        parseISO(days[0]),
                                      ),
                                    ) +
                                      3),
                                }}
                              >
                                {editable && !locked(r) && (
                                  <>
                                    <span
                                      draggable
                                      onDragStart={plan.start(r, "start")}
                                      title="Trascina inizio"
                                      className="absolute left-0 z-10 w-2 cursor-ew-resize rounded-l-lg bg-black/20 h-full"
                                    />
                                    <span
                                      draggable
                                      onDragStart={plan.start(r, "end")}
                                      title="Trascina scadenza"
                                      className="absolute right-0 z-10 w-2 cursor-ew-resize rounded-r-lg bg-black/20 h-full"
                                    />
                                  </>
                                )}
                                {end && end <= days[span - 1] && (
                                  <span
                                    className={
                                      "grid size-3 rotate-45 rounded-sm border-2 border-white " +
                                      (late ? "bg-rose-600" : "bg-slate-800") +
                                      (start && start !== end
                                        ? " absolute right-2"
                                        : "")
                                    }
                                  />
                                )}
                              </button>
                            </>
                          )}
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-xs text-muted-foreground">
          {editable && (
            <span>
              Trascina il centro per spostare, i bordi per ridimensionare. Tocca
              la barra per modificare le date.
            </span>
          )}
          <span>◆ Scadenza</span>
          <span className="text-rose-600">◆ Scaduta</span>
          <span>
            Le barre indicano il periodo previsto. Seleziona una riga per
            modificare l’attività.
          </span>
        </div>
      </div>
    </section>
  );
}
