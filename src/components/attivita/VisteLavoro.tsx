import {campoWorkDay,shiftWorkDay} from "@/lib/campo/workDay";
import { useSearchParams } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  pointerWithin,
} from "@dnd-kit/core";
import type { ReactNode } from "react";
import { lazy, Suspense, useState } from "react";
import { format, parseISO } from "date-fns";
import {
  CalendarDays,
  ChevronDown,
  FolderKanban,
  GripVertical,
  MessageSquare,
  Plus,
  Search,
  Users,
} from "lucide-react";
import { useDashboardTasks } from "@/hooks/useDashboardTasks";
import { dashboardTasksForAssignee, matchesTaskSearch, type DashboardTask } from "@/lib/attivita/dashboardTasks";
import { useTaskStatuses } from "@/hooks/useTaskStatuses";
import {
  getTaskStatusDefinition,
  isTaskDoneStatus,
  isTaskBlockedStatus,
  TASK_STATUS_TONE_CLASSES,
  type TaskStatusDefinition,
} from "@/lib/taskStatuses";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";


import { NewProject, useInternalProjects } from "./ProgettiInterni";

import { Squadra } from "./Squadra";
type Props = {
  search?: string;
  setSearch?: (value:string) => void;
  suspendedScope?: boolean;
  mode: "progetti" | "pipeline" | "gantt" | "squadra";
  companyId: string;
  userId: string;
  admin: boolean;
  team: boolean;
  readOnly: boolean;
  busy: boolean;
  canOpenOffice: boolean;
  canLink: boolean;
  planDrop?:(row:DashboardTask,target:string,value:string)=>void;
  substitute?:(row:DashboardTask,owner:string)=>void;
  open: (row: DashboardTask) => void;
  create: (project: string, who?: string,title?:string,date?:string,notes?:string) => void;
  move: (
    row: DashboardTask,
    status: string,
    definitions: TaskStatusDefinition[],
  ) => void;
};
const person = (row: DashboardTask) =>
  [row.assignee?.first_name, row.assignee?.last_name]
    .filter(Boolean)
    .join(" ") || "—";
const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");

const colors = [
  "bg-blue-100 text-blue-800",
  "bg-violet-100 text-violet-800",
  "bg-teal-100 text-teal-800",
  "bg-amber-100 text-amber-800",
];
function PlanTarget({id,label}:{id:string;label:string}){
 const {setNodeRef,isOver}=useDroppable({id});
 return <div ref={setNodeRef} className={"shrink-0 rounded-lg border border-dashed px-3 py-2 text-xs "+(isOver?"border-primary bg-primary/10 text-primary":"bg-card")}>{label}</div>
}
function Column({
  id,
  disabled,
  tone,
  children,
}: {
  id: string;
  disabled: boolean;
  tone: string;
  children: ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id, disabled });
  return (
    <section
      ref={setNodeRef}
      className={
        "min-h-64 min-w-[15rem] flex-1 rounded-xl border-t-[3px] p-2 transition-colors " +
        tone +
        (isOver
          ? " bg-blue-100 ring-2 ring-inset ring-blue-400"
          : " bg-muted/60")
      }
    >
      {children}
    </section>
  );
}
function CardTask({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: ReactNode;
}) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, disabled });
  return (
    <article
      ref={setNodeRef}
      {...listeners}
      className={
        "mb-2 space-y-2 rounded-lg border bg-card p-3 shadow-sm hover:border-blue-300 " +
        (disabled ? "" : isDragging ? "opacity-40" : "cursor-grab select-none")
      }
    >
      {children}
    </article>
  );
}

const TaskDiscussion = lazy(() => import("./TaskDiscussion"));
const TaskContext = lazy(() => import("./TaskDocuments").then(m => ({ default: m.TaskContext })));
const TaskGantt = lazy(() => import("./TaskGantt"));

function groupRows(rows: DashboardTask[], key: (row: DashboardTask) => string) {
  const groups = new Map<string, DashboardTask[]>();
  for (const row of rows) {
    const id = key(row);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

const Office = lazy(() =>
  import("@/components/orders/OfficeWorkspace").then((m) => ({
    default: m.OfficeWorkspace,
  })),
);
export function VisteLavoro({
  search: queryText, setSearch: changeSearch, suspendedScope,
  mode,
  companyId,
  userId,
  admin,
  team,
  readOnly,
  busy,
  canLink,
  canOpenOffice,
  open,substitute,planDrop,
  create,
  move,
}: Props) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const [project, setProject] = useState(params.get("progetto") || "");
  const [localSearch, setLocalSearch] = useState("");
  const search = queryText ?? localSearch;
  const setSearch = changeSearch ?? setLocalSearch;
  const [who, setWho] = useState("");
  const [office, setOffice] = useState("");
  const [thread, setThread] = useState(params.get("commenti") || "");
  const [target,setTarget]=useState("day");
  const [drag, setDrag] = useState("");
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 230, tolerance: 7 },
    }),
  );
  const query = useDashboardTasks(team ? "projects" : "personal");
  const rows = team ? query.data ?? [] : dashboardTasksForAssignee(query.data ?? [], "me", userId);
  const { statuses } = useTaskStatuses(companyId, [
    ...new Set(rows.map((r) => r.status)),
  ]);
  const catalog = useInternalProjects(companyId, userId);
  const projectId = (r: DashboardTask) =>
    r.order_id ||
    (catalog.data?.byTask.has(r.id)
      ? "internal:" + catalog.data.byTask.get(r.id)
      : "none");
  const projects = new Map(
    rows.map((r) => [
      projectId(r),
      r.order_id
        ? r.order?.order_code || t("Commessa") + " · " + r.order_id.slice(0, 8)
        : t("Senza commessa"),
    ]),
  );
  for (const entry of catalog.data?.list ?? [])
    projects.set("internal:" + entry.id, entry.name);
  const createFor = (id: string) =>
    create(
      id.startsWith("internal:")
        ? admin
          ? id
          : ""
        : canLink && id !== "none"
          ? id
          : "",
      admin ? who : undefined,
    );
  const people = new Map(
    rows.filter((r) => r.assigned_to).map((r) => [r.assigned_to!, person(r)]),
  );
  const targets=target==="day"?Array.from({length:7},(_,i)=>{const date=shiftWorkDay(campoWorkDay(),i);return [date,format(parseISO(date),"EEE d MMM",{locale:dateFnsCampo()})]}):target==="person"?[...people]:[...projects].filter(([key])=>key!=="none"&&!key.startsWith("internal:"));
  const needle = search.trim().toLowerCase();
  const visible = rows.filter(
    (r) =>
      (!project || projectId(r) === project) &&
      (!who || r.assigned_to === who) &&
      matchesTaskSearch(r, needle, projects.get(projectId(r))),
  );
  if (mode === "progetti") {
    visible.sort((a,b) =>
      Number(isTaskDoneStatus(a.status, statuses)) - Number(isTaskDoneStatus(b.status, statuses)) ||
      Number(isTaskBlockedStatus(a.status, statuses)) - Number(isTaskBlockedStatus(b.status, statuses)) ||
      (a.sort_order ?? Infinity) - (b.sort_order ?? Infinity) ||
      (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999") || a.id.localeCompare(b.id));
  }
  const byProject = mode === "progetti" ? groupRows(rows, projectId) : null;
  const filtered = mode === "progetti" ? groupRows(visible, projectId)
    : mode === "pipeline" ? groupRows(visible, row => row.status) : null;
  const selected = rows.find((r) => r.id === thread);
  const done = (r: DashboardTask) => isTaskDoneStatus(r.status, statuses);
  const canMove = (r: DashboardTask) =>
    !busy &&
    !readOnly &&
    (admin || r.assigned_to === userId) &&
    !isTaskBlockedStatus(r.status, statuses);
  const destination = (r: DashboardTask, value: string) => {
    if (
      canMove(r) &&
      value !== r.status &&
      statuses.some((s) => s.value === value && s.stage !== "blocked")
    )
      move(r, value, statuses);
  };
  const date = (r: DashboardTask) =>
    r.due_date
      ? format(parseISO(r.due_date.slice(0, 10)), "d MMM", {
          locale: dateFnsCampo(),
        })
      : "—";
  const late = (r: DashboardTask) =>
    !done(r) &&
    !isTaskBlockedStatus(r.status, statuses) &&
    r.due_date &&
    r.due_date.slice(0, 10) < format(new Date(), "yyyy-MM-dd");
  const priority = (r: DashboardTask) =>
    ({
      alta: t("Alta"),
      urgente: t("Urgente"),
      normale: t("Normale"),
      bassa: t("Bassa"),
    })[r.priority || ""] || "—";
  const priorityClass = (r: DashboardTask) =>
    r.priority === "urgente"
      ? "text-red-700"
      : r.priority === "alta"
        ? "text-orange-700"
        : "text-muted-foreground";
  const comment = (r: DashboardTask) => (
    <button
      type="button"
      className="rounded-md p-1.5 text-muted-foreground hover:bg-blue-50 hover:text-blue-700"
      aria-label={t("Commenti") + " · " + r.title}
      title={t("Commenti")}
      onClick={() => setThread(r.id)}
    >
      <MessageSquare className="size-4" />
    </button>
  );
  const change = (r: DashboardTask) => {
    const def = getTaskStatusDefinition(r.status, statuses);
    return (
      <select
        aria-label={t("Stato") + " · " + r.title}
        value={r.status}
        disabled={!canMove(r)}
        onChange={(e) => destination(r, e.target.value)}
        className={
          "max-w-36 rounded-md border px-1.5 py-1 text-xs font-medium " +
          TASK_STATUS_TONE_CLASSES[def.tone].badge
        }
      >
        {statuses
          .filter((s) => s.stage !== "blocked" || s.value === r.status)
          .map((s) => (
            <option key={s.value} value={s.value}>
              {t(s.label)}
            </option>
          ))}
      </select>
    );
  };
  if (query.isError)
    return <Button onClick={() => void query.refetch()}>{t("Riprova")}</Button>;
  if (query.isLoading) return <p role="status">{t("Caricamento attività…")}</p>;
  return (
    <div className="min-w-0 space-y-4">
      <p className="text-sm text-muted-foreground" role="status">
        <strong>{team ? t("Attività del team") : t("Mie e delle mie aree")}</strong>
        {mode !== "squadra" && <> · {t("{n} risultati su {totale}", {n:visible.length, totale:rows.length})}</>}
        {suspendedScope && <> · {t("Filtro personale sospeso in questa vista")}</>}
      </p>
      {catalog.isError && (
        <Button variant="outline" onClick={() => catalog.refetch()}>
          {t("Progetti")} · {t("Riprova")}
        </Button>
      )}
      {mode === "squadra" ? (
        <Squadra
          substitute={substitute} create={!busy&&!readOnly?create:undefined} canLink={canLink}
          {...{
            companyId,
            userId,
            admin,
            rows,
            statuses,
            open,
            person,
            comment,
          }}
          project={(r) => projects.get(projectId(r)) ?? "—"}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-44 flex-1">
              <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                type="search"
                aria-label={t("Cerca attività")}
                className="h-9 bg-card pl-9"
                placeholder={t("Cerca attività...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <select
              aria-label={t("Progetto")}
              className="h-9 max-w-full rounded-lg border bg-card px-3 text-sm"
              value={project}
              onChange={(e) => setProject(e.target.value)}
            >
              <option value="">{t("Tutti i progetti")}</option>
              {Array.from(projects, ([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label={t("Persona")}
              className="h-9 rounded-lg border bg-card px-3 text-sm"
              value={who}
              onChange={(e) => setWho(e.target.value)}
            >
              <option value="">{t("Tutte le persone")}</option>
              {Array.from(people, ([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
            {mode === "progetti" && admin && !readOnly && catalog.data && (
              <NewProject
                companyId={companyId}
                onCreated={(id) => {
                  setWho("");
                  setSearch("");
                  setProject("internal:" + id);
                }}
              />
            )}
            <Button
              disabled={
                readOnly || busy || (project.startsWith("internal:") && !admin)
              }
              size="sm"
              className="gap-1 bg-orange-500 text-white hover:bg-orange-600"
              onClick={() => createFor(project)}
            >
              <Plus className="size-4" />
              {t("Nuova")}
            </Button>
          </div>
          {!visible.length &&
          !(
            mode === "progetti" &&
            !who &&
            !search &&
            (!project || project.startsWith("internal:")) &&
            catalog.data?.list.length
          ) ? (
            <p className="rounded-xl border bg-card p-10 text-center text-muted-foreground">
              {t("Nessuna attività")}
            </p>
          ) : mode === "gantt" ? (
            <TaskGantt company={companyId} all={rows} editable={admin&&!readOnly&&!busy}
              statuses={statuses}
              projectId={projectId}
              rows={visible}
              open={open}
              person={person}
              project={(r) => projects.get(projectId(r)) || "—"}
            />
          ) : mode === "progetti" ? (
            Array.from(projects, ([id, label], i) => {
              const items = filtered?.get(id) ?? [];
              const internal = id.startsWith("internal:");
              if (
                !items.length &&
                (!internal || !!who || !!search || (project && project !== id))
              )
                return null;
              const whole = byProject?.get(id) ?? [];
              const completed = whole.filter(done).length;
              const members = Array.from(
                new Map(
                  items
                    .filter((r) => r.assigned_to)
                    .map((r) => [r.assigned_to, person(r)]),
                ),
              );
              return (
                <details
                  key={id}
                  open
                  className="overflow-hidden rounded-xl border bg-card shadow-sm"
                >
                  <summary className="flex cursor-pointer flex-wrap items-center gap-3 border-b bg-muted/25 px-4 py-3 [&::-webkit-details-marker]:hidden">
                    <ChevronDown className="size-4" />
                    <span className={"rounded-lg p-2 " + colors[i % 4]}>
                      <FolderKanban className="size-4" />
                    </span>
                    <strong className="mr-auto text-sm">{label}</strong>
                    <span className="flex -space-x-1">
                      {members.map(([key, name], j) => (
                        <span
                          key={key}
                          title={name}
                          className={
                            "grid size-7 place-items-center rounded-full border-2 border-background text-[10px] font-semibold " +
                            colors[j % 4]
                          }
                        >
                          {initials(name)}
                        </span>
                      ))}
                    </span>
                    <span className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                      <span
                        className="block h-full bg-emerald-500"
                        style={{
                          width:
                            (completed / Math.max(1, whole.length)) * 100 + "%",
                        }}
                      />
                    </span>
                    <span className="text-xs tabular-nums">
                      {items.length !== whole.length && (
                        <span className="mr-2">
                          {t("Filtri")} · {items.length}/{whole.length}
                        </span>
                      )}
                      {completed}/{whole.length} {t("Completate").toLowerCase()}
                    </span>
                    {!readOnly &&
                      (internal ? admin : canLink) &&
                      id !== "none" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={t("Nuova attività") + " · " + label}
                          onClick={(e) => {
                            e.preventDefault();
                            createFor(id);
                          }}
                        >
                          <Plus className="size-4" />
                        </Button>
                      )}
                    {canOpenOffice && !internal && id !== "none" && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.preventDefault();
                          setOffice(id);
                        }}
                      >
                        {t("Ufficio")}
                      </Button>
                    )}
                  </summary>
                  <div className="overflow-auto">
                    <table className="w-full whitespace-nowrap text-left text-[13px] [&_td]:px-4 [&_td]:py-2 [&_th]:px-4 [&_th]:py-2">
                      <thead className="text-[11px] uppercase tracking-wide text-muted-foreground">
                        <tr>
                          {[
                            "Attività",
                            "Responsabile",
                            "Stato",
                            "Priorità",
                            "Scadenza",
                            "Commenti",
                          ].map((c) => (
                            <th key={c}>{t(c)}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y border-t">
                        {items.map((r) => (
                          <tr key={r.id} className="hover:bg-muted/30">
                            <td className="w-2/5">
                              <button
                                className="block max-w-[28rem] truncate text-left font-medium hover:text-primary"
                                onClick={() => open(r)}
                              >
                                {r.title}
                              </button>
                            </td>
                            <td>{person(r)}</td>
                            <td>{change(r)}</td>
                            <td className={priorityClass(r)}>{priority(r)}</td>
                            <td
                              className={
                                late(r) ? "font-semibold text-red-600" : ""
                              }
                            >
                              {date(r)}
                            </td>
                            <td>{comment(r)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              );
            })
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={pointerWithin}
              onDragStart={({ active }) => setDrag(String(active.id))}
              onDragCancel={() => setDrag("")}
              onDragEnd={({ active, over }) => {
                setDrag("");
                const row = visible.find((r) => r.id === active.id);
                if(!row||!over||!canMove(row))return;
                const id=String(over.id);
                if(id.startsWith("plan:")){
                  const value=id.slice(5);
                  if(targets.some(([key])=>key===value)&&(target==="day"||admin&&(target==="order"?canLink:!row.ufficio_id)))planDrop?.(row,target,value);
                }else destination(row,id);
              }}
            >
              {planDrop&&!readOnly&&<div className="mb-3 rounded-xl border bg-muted/30 p-2">
                <div className="flex flex-wrap items-center gap-2 text-xs"><select aria-label="Pianifica trascinando" className="rounded border bg-background p-2" value={target} onChange={e=>setTarget(e.target.value)}>
                <option value="day">Scadenza</option>{admin&&<option value="person">Responsabile</option>}{admin&&canLink&&<option value="order">Commessa</option>}</select>
                <span className="text-muted-foreground">Trascina su una destinazione e conferma nella scheda.</span></div>
                <div className="mt-2 flex gap-2 overflow-auto">{targets.map(([id,label])=><PlanTarget key={id} id={"plan:"+id} label={label}/>)}</div>
              </div>}
              <div className="flex items-stretch gap-3 overflow-x-auto pb-5">
                {statuses.map((s) => {
                  const items = filtered?.get(s.value) ?? [];
                  const tone = TASK_STATUS_TONE_CLASSES[s.tone];
                  return (
                    <Column
                      key={s.value}
                      id={s.value}
                      disabled={
                        s.stage === "blocked" ||
                        visible.some(
                          (r) => r.id === drag && r.status === s.value,
                        )
                      }
                      tone={tone.column}
                    >
                      <h3 className="mb-2 flex items-center gap-2 px-1 py-1.5 text-sm font-semibold">
                        <span className={"size-2 rounded-full " + tone.dot} />
                        {t(s.label)}
                        <span className="ml-auto rounded-full bg-background px-2 text-xs">
                          {items.length}
                        </span>
                      </h3>
                      {items.map((r) => (
                        <CardTask key={r.id} id={r.id} disabled={!canMove(r)}>
                          <div className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                            {canMove(r) && (
                              <GripVertical className="size-3.5 cursor-grab" />
                            )}
                            <span className="truncate">
                              {projects.get(projectId(r))}
                            </span>
                            <span className={"ml-auto " + priorityClass(r)}>
                              {priority(r)}
                            </span>
                          </div>
                          <button
                            onClick={() => open(r)}
                            className="block text-left text-sm font-semibold leading-5 hover:text-primary"
                          >
                            {r.title}
                          </button>
                          {r.notes && (
                            <p className="line-clamp-2 text-xs text-muted-foreground">
                              {r.notes}
                            </p>
                          )}
                          <div className="flex items-center gap-1 text-xs">
                            <Users className="size-3" />
                            {person(r)}
                            <CalendarDays className="ml-auto size-3" />
                            <span className={late(r) ? "text-red-600" : ""}>
                              {date(r)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between border-t pt-2">
                            {change(r)}
                            {comment(r)}
                          </div>
                        </CardTask>
                      ))}
                    </Column>
                  );
                })}
              </div>
              <DragOverlay dropAnimation={null}>
                {drag ? (
                  <div className="rounded-lg border border-blue-400 bg-card p-3 text-sm font-semibold shadow-lg">
                    {visible.find((r) => r.id === drag)?.title}
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          )}
        </>
      )}
      {canOpenOffice && office && projects.has(office) && (
        <Dialog
          open
          onOpenChange={(v) => {
            if (!v) setOffice("");
          }}
        >
          <DialogContent className="max-w-6xl max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {t("Ufficio")} · {projects.get(office)}
              </DialogTitle>
            </DialogHeader>
            <Suspense
              fallback={
                <div aria-busy className="h-48 animate-pulse bg-muted" />
              }
            >
              <Office orderId={office} />
            </Suspense>
          </DialogContent>
        </Dialog>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(v) => {
          if (!v) {
            setThread("");
            if (params.has("commenti")) {
              const next = new URLSearchParams(params);
              next.delete("commenti");
              setParams(next, { replace: true });
            }
          }
        }}
      >
        <DialogContent ampiezza="modulo" struttura="scorrevole" className="task-editor-dialog">
          <DialogHeader>
            <DialogTitle>{selected?.title}</DialogTitle>
          </DialogHeader>
          {selected && (
            <>
              <p className="text-xs text-muted-foreground">
                {projects.get(projectId(selected))} · {person(selected)} ·{" "}
                {date(selected)}
              </p>
              {selected.notes && (
                <div className="max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
                  {selected.notes}
                </div>
              )}
              <Suspense fallback={<p role="status">{t("Caricamento attività…")}</p>}>
              <TaskContext company={companyId} taskId={selected.id} />
              <TaskDiscussion orderId={selected.order_id} estimate={selected.estimated_hours} disabled={!!selected.completed_at||getTaskStatusDefinition(selected.status,statuses).stage==="blocked"} key={selected.id} id={selected.id} company={companyId}
                title={selected.title} name={person(selected)} assignee={selected.assigned_to}
                commentsReadOnly={readOnly} readOnly={readOnly||(!admin&&selected.assigned_to!==userId)} />
              </Suspense>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
