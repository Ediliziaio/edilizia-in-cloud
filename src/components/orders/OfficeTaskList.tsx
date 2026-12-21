import { CircleCheck, Play, RotateCcw } from "lucide-react";
import { useState, useRef } from "react";
import { ChevronRight, LockKeyhole, List, Columns3 } from "lucide-react";
import { TaskBranch } from "@/components/attivita/TaskBranch";
import { TaskSignals } from "@/components/attivita/TaskSignals";
import { useTaskSignals } from "@/hooks/useTaskSignals";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  getTaskStatusDefinition,
  isTaskBlockedStatus,
  isTaskDoneStatus,
  type TaskStatusDefinition,
} from "@/lib/taskStatuses";
import { PRIORITY_CONFIG } from "@/lib/taskPriorities";
import type { OfficeRow } from "./OfficeWorkspace";
import { shiftWorkDay } from "@/lib/campo/workDay";
export type Change =
  | { status: string }
  | { priority: string }
  | { due_date: string | null }
  | { assigned_to: string };
type Props = {
  company: string;
  user: string;
  scope: string;
  visible: OfficeRow[];
  today: string;
  editable: boolean;
  admin: boolean;
  pending: boolean;
  statuses: TaskStatusDefinition[];
  names: Map<string, string>;
  people: string[];
  who: (r: OfficeRow) => string;
  late: (r: OfficeRow) => boolean;
  blocked: (r: OfficeRow) => string;
  stage: (r: OfficeRow) => string;
  stages: readonly (readonly [string, string])[];
  open: (id: string) => void;
  save: (tasks: OfficeRow[], change: Change) => Promise<string[]>;
};
const ctl =
  "min-h-9 min-w-0 max-w-full truncate rounded-md border border-transparent bg-transparent px-1.5 text-xs hover:border-border hover:bg-background focus-visible:border-primary";
const segment =
  "inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-muted-foreground aria-pressed:bg-background aria-pressed:text-foreground aria-pressed:shadow-sm";
export function OfficeTaskList({
  company,
  user,
  scope,
  visible,
  today,
  editable,
  admin,
  pending,
  statuses,
  names,
  people,
  who,
  late,
  blocked,
  stage,
  stages,
  open,
  save,
}: Props) {
  const t = useT();
  const [mode, setMode] = useState("phase"),
    [asc, sort] = useState(false),
    [selected, select] = useState<Record<string, string>>({});
  const [limit, more] = useState(50);
  const drag = useRef<OfficeRow | null>(null);
  const board = mode === "board";
  const waiting = (r: OfficeRow) => isTaskBlockedStatus(r.status, statuses);
  const done = (r: OfficeRow) => isTaskDoneStatus(r.status, statuses);
  const ordered = asc
    ? [...visible].sort((a, b) =>
        (a.due_date || "9999").localeCompare(b.due_date || "9999"),
      )
    : visible;
  const rows = ordered.slice(0, limit);
  const signals = useTaskSignals(
    company,
    user,
    scope,
    rows.map((r) => r.id),
    editable,
  );
  const enabled = (r: OfficeRow) => editable && !waiting(r) && !!r.updated_at;
  const available = rows.filter(enabled);
  const chosen = available.filter((r) => selected[r.id] === r.updated_at);
  const bulk = async (change: Change) => {
    const failed = await save(chosen, change);
    select(
      Object.fromEntries(
        chosen
          .filter((r) => failed.includes(r.id))
          .map((r) => [r.id, r.updated_at]),
      ),
    );
  };
  const columns = new Map<string, { name: string; items: OfficeRow[] }>();
  if (mode === "phase")
    for (const [id, name] of stages)
      columns.set(id, { name: t(name), items: [] });
  if (board)
    for (const s of statuses)
      columns.set(s.value, { name: t(s.label), items: [] });
  for (const r of rows) {
    const id = board
      ? r.status
      : mode === "person"
        ? r.assigned_to || r.ufficio_id || "-"
        : stage(r);
    if (!columns.has(id))
      columns.set(id, {
        name: board
          ? t(getTaskStatusDefinition(r.status, statuses).label)
          : mode === "person"
            ? names.get(id) || who(r)
            : id,
        items: [],
      });
    columns.get(id)!.items.push(r);
  }
  const priorities = Object.entries(PRIORITY_CONFIG);
  const options = statuses.filter((s) => s.stage !== "blocked");
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <div
          role="group"
          aria-label="Organizza attività"
          className="flex flex-wrap rounded-lg bg-muted p-1"
        >
          <button
            className={segment}
            aria-pressed={mode === "phase"}
            onClick={() => setMode("phase")}
          >
            <List size={14} />
            Fase
          </button>
          <button
            className={segment}
            aria-pressed={mode === "person"}
            onClick={() => setMode("person")}
          >
            Responsabile
          </button>
          <button
            className={segment}
            aria-pressed={board}
            onClick={() => setMode("board")}
          >
            <Columns3 size={14} />
            Bacheca
          </button>
        </div>
        <button
          className={ctl + " aria-pressed:text-primary"}
          aria-pressed={asc}
          onClick={() => sort(!asc)}
        >
          Scadenza {asc ? "↑" : "↕"}
        </button>
        {editable && available.length > 0 && (
          <label className="ms-auto flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              disabled={pending}
              checked={chosen.length === available.length}
              onChange={(e) =>
                select(
                  e.target.checked
                    ? Object.fromEntries(
                        available.map((r) => [r.id, r.updated_at]),
                      )
                    : {},
                )
              }
            />
            Seleziona modificabili ({available.length})
          </label>
        )}
      </div>
      {chosen.length > 0 && (
        <fieldset
          disabled={pending}
          className="flex min-w-0 flex-wrap items-center gap-2 border-b bg-primary/5 px-3 py-2 text-xs"
        >
          <strong>{chosen.length} selezionate</strong>
          <select
            aria-label="Stato selezione"
            className={ctl}
            value=""
            onChange={(e) => void bulk({ status: e.target.value })}
          >
            <option disabled value="">
              Stato
            </option>
            {options.map((s) => (
              <option key={s.value} value={s.value}>
                {t(s.label)}
              </option>
            ))}
          </select>
          <select
            aria-label="Priorità selezione"
            className={ctl}
            value=""
            onChange={(e) => void bulk({ priority: e.target.value })}
          >
            <option disabled value="">
              Priorità
            </option>
            {priorities.map(([id, p]) => (
              <option key={id} value={id}>
                {t(p.label)}
              </option>
            ))}
          </select>
          {admin && chosen.every((r) => !r.ufficio_id) && (
            <select
              aria-label="Responsabile selezione"
              className={ctl}
              value=""
              onChange={(e) => void bulk({ assigned_to: e.target.value })}
            >
              <option disabled value="">
                Assegna a
              </option>
              {people.map((id) => (
                <option key={id} value={id}>
                  {names.get(id)}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className={ctl}
            onClick={() => void bulk({ due_date: shiftWorkDay(today, 1) })}
          >
            A domani
          </button>
          <button type="button" className={ctl} onClick={() => select({})}>
            Deseleziona
          </button>
        </fieldset>
      )}
      <div
        className={board ? "flex gap-3 overflow-x-auto bg-muted/30 p-3" : ""}
      >
        {[...columns].map(([key, { name, items }]) => {
          const target = board && options.some((s) => s.value === key);
          if (!items.length && !target) return null;
          return (
            <details
              key={mode + key}
              open
              className={
                board
                  ? "w-80 max-w-full shrink-0 rounded-xl border bg-card"
                  : "group border-b last:border-b-0"
              }
              onDragOver={(e) => {
                if (target && drag.current) e.preventDefault();
              }}
              onDrop={(e) => {
                const r = drag.current;
                drag.current = null;
                if (target && r && enabled(r) && !pending && r.status !== key) {
                  e.preventDefault();
                  void save([r], { status: key });
                }
              }}
            >
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-t-xl bg-muted/30 px-3 py-2.5 text-sm font-medium">
                <ChevronRight size={15} className="group-open:rotate-90" />
                {name}
                <span className="rounded-full bg-muted px-2 text-xs tabular-nums">
                  {items.length}
                </span>
                {!board && (
                  <span className="ms-auto text-xs font-normal text-muted-foreground">
                    {items.filter(done).length}/{items.length} completate
                  </span>
                )}
              </summary>
              <ul className="divide-y">
                {items.map((r) => {
                  const can = enabled(r) && !pending;
                  const write = (patch: Change): void => {
                    void save([r], patch);
                  };
                  const assignee = names.get(r.assigned_to || "") || who(r);
                  const picked = chosen.includes(r);
                  return (
                    <li
                      key={r.id}
                      className={
                        "min-w-0 px-3 py-2 hover:bg-muted/20 " +
                        (picked ? "bg-primary/5" : "")
                      }
                    >
                      <TaskBranch
                        company={company}
                        scope={scope}
                        row={signals.get(r.id)}
                      >
                        <div
                          className={
                            "flex min-w-0 flex-wrap items-center gap-2 " +
                            (board ? "" : "xl:flex-nowrap")
                          }
                        >
                          <div className="flex min-w-0 basis-full items-center gap-2 xl:flex-1">
                            {editable &&
                              (waiting(r) ? (
                                <LockKeyhole
                                  size={15}
                                  className="shrink-0 text-amber-600"
                                />
                              ) : (
                                <input
                                  type="checkbox"
                                  aria-label={"Seleziona " + r.title}
                                  disabled={!can}
                                  checked={picked}
                                  onChange={(e) =>
                                    select({
                                      ...selected,
                                      [r.id]: e.target.checked
                                        ? r.updated_at
                                        : "",
                                    })
                                  }
                                />
                              ))}
                            <div className="min-w-0 flex-1">
                              <button
                                type="button"
                                draggable={can && board}
                                onDragStart={(e) => {
                                  drag.current = r;
                                  e.dataTransfer.setData("text/plain", r.id);
                                }}
                                onDragEnd={() => {
                                  drag.current = null;
                                }}
                                className="block w-full break-words text-start text-sm font-medium hover:text-primary"
                                aria-label={t("Apri attività: {titolo}", {
                                  titolo: r.title,
                                })}
                                onClick={() => open(r.id)}
                              >
                                {r.title}
                              </button>
                              {waiting(r) && (
                                <span className="text-xs text-amber-700">
                                  {blocked(r)}
                                </span>
                              )}
                              {editable && (
                                <TaskSignals
                                  row={signals.get(r.id)}
                                  open={() => open(r.id)}
                                />
                              )}
                            </div>
                            {editable && !waiting(r) && (
                              <div className="flex items-center gap-1">
                                {r.status === "da_fare" &&
                                  options.some(
                                    (s) => s.value === "in_corso",
                                  ) && (
                                    <button
                                      type="button"
                                      className="grid size-9 place-items-center rounded-lg text-muted-foreground hover:bg-primary/10 hover:text-primary"
                                      disabled={!can}
                                      aria-label={t("Inizia")}
                                      title={t("Inizia")}
                                      onClick={() =>
                                        write({ status: "in_corso" })
                                      }
                                    >
                                      <Play size={16} />
                                    </button>
                                  )}
                                <button
                                  type="button"
                                  className="grid size-9 place-items-center rounded-lg text-emerald-700 hover:bg-emerald-500/10"
                                  disabled={!can}
                                  title={done(r) ? t("Riapri") : t("Completa")}
                                  aria-label={
                                    done(r) ? t("Riapri") : t("Completa")
                                  }
                                  onClick={() =>
                                    write({
                                      status: done(r)
                                        ? "da_fare"
                                        : "completata",
                                    })
                                  }
                                >
                                  {done(r) ? (
                                    <RotateCcw size={17} />
                                  ) : (
                                    <CircleCheck size={18} />
                                  )}
                                </button>
                              </div>
                            )}
                          </div>
                          <div
                            className={
                              "grid w-full min-w-0 grid-cols-2 items-center gap-1 " +
                              (board ? "" : "sm:grid-cols-4 xl:w-[34rem]")
                            }
                          >
                            {admin &&
                            editable &&
                            !r.ufficio_id &&
                            !waiting(r) ? (
                              <select
                                className={ctl}
                                aria-label={"Responsabile · " + r.title}
                                disabled={!can}
                                value={r.assigned_to || ""}
                                onChange={(e) =>
                                  write({ assigned_to: e.target.value })
                                }
                              >
                                {(!r.assigned_to ||
                                  !people.includes(r.assigned_to)) && (
                                  <option disabled value={r.assigned_to || ""}>
                                    {assignee}
                                  </option>
                                )}
                                {people.map((id) => (
                                  <option value={id} key={id}>
                                    {names.get(id)}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className={ctl}>
                                {who(r)}
                                {r.ufficio_id &&
                                r.assigned_to &&
                                names.has(r.assigned_to)
                                  ? " · " + assignee
                                  : ""}
                              </span>
                            )}
                            <select
                              aria-label={"Stato · " + r.title}
                              value={r.status}
                              disabled={!can}
                              className={
                                ctl +
                                (done(r)
                                  ? " bg-emerald-500/10 text-emerald-700"
                                  : waiting(r)
                                    ? " bg-amber-500/10"
                                    : " bg-primary/5 text-primary")
                              }
                              onChange={(e) =>
                                write({ status: e.target.value })
                              }
                            >
                              {!options.some((s) => s.value === r.status) && (
                                <option value={r.status}>
                                  {t(
                                    getTaskStatusDefinition(r.status, statuses)
                                      .label,
                                  )}
                                </option>
                              )}
                              {options.map((s) => (
                                <option key={s.value} value={s.value}>
                                  {t(s.label)}
                                </option>
                              ))}
                            </select>
                            <select
                              className={
                                ctl +
                                (r.priority === "urgente"
                                  ? " font-semibold text-red-600"
                                  : r.priority === "alta"
                                    ? " text-allerta-700"
                                    : "")
                              }
                              disabled={!can}
                              aria-label={"Priorità · " + r.title}
                              value={r.priority || "normale"}
                              onChange={(e) =>
                                write({ priority: e.target.value })
                              }
                            >
                              {priorities.map(([id, p]) => (
                                <option key={id} value={id}>
                                  {t(p.label)}
                                </option>
                              ))}
                            </select>
                            {waiting(r) ? (
                              <span className="text-xs text-muted-foreground">
                                {t("Scadenza dallo sblocco")}
                              </span>
                            ) : (
                              <input
                                className={
                                  ctl +
                                  (late(r) ? " font-semibold text-red-600" : "")
                                }
                                type="date"
                                disabled={!can}
                                aria-label={"Scadenza · " + r.title}
                                value={r.due_date?.slice(0, 10) || ""}
                                onChange={(e) => {
                                  if (!e.target.validity.badInput)
                                    write({ due_date: e.target.value || null });
                                }}
                              />
                            )}
                          </div>
                        </div>
                      </TaskBranch>
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        })}
      </div>
      {rows.length < visible.length && (
        <button
          className="w-full border-t py-3 text-sm text-primary"
          onClick={() => more(limit + 50)}
        >
          Mostra altre attività ({rows.length} di {visible.length})
        </button>
      )}
    </>
  );
}
