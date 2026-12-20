import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  MessageSquare,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleDashed,
  Ellipsis,
  Flag,
  LockKeyhole,
  UserPlus,
  UserRound,
  X,
} from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { officeStatus } from "@/lib/orders/officeWorkspace";
import { labels, type Kind } from "@/lib/attivita/collaboration";
import { matchesTask, type Job, taskToday } from "@/lib/attivita/workspace";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { TaskSearch, TaskFilters } from "./TaskFilter";

type Shared = {
  jobs: Job[];
  person: (uid: string) => string;
  manage: boolean;
  loading: boolean;
  failed: boolean;
  retry: () => void;
  canDelegate: boolean;
  open: (kind: Kind, uid?: string) => void;
};
const empty =
  "rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground";
const action =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium hover:bg-muted";
function LoadState({
  loading,
  failed,
  retry,
}: Pick<Shared, "loading" | "failed" | "retry">) {
  const t = useT();
  if (failed)
    return (
      <button
        type="button"
        className="min-h-10 text-sm text-destructive"
        onClick={retry}
      >
        {t("Incarichi non disponibili · Riprova")}
      </button>
    );
  return loading ? (
    <p role="status" className="text-sm text-muted-foreground">
      {t("Caricamento…")}
    </p>
  ) : null;
}
type Filter = "all" | "open" | "late" | "done" | "blocking";
export function TaskJobs({
  jobs,
  person,
  manage,
  canDelegate,
  open,
  loading,
  failed,
  retry,
  total,
  owner,
  clearOwner,
}: Shared & { total: number; owner: string; clearOwner: () => void }) {
  const t = useT();
  const [search, change] = useState("");
  const [filter, select] = useState<Filter>(owner ? "open" : "all");
  const done = jobs.filter((j) => j.done).length;
  const today = taskToday();
  const list = jobs.filter(
    ({ task }) =>
      (!owner || task.assigned_to === owner) &&
      matchesTask(
        search,
        task.title,
        task.assigned_to && person(task.assigned_to),
      ),
  );
  const groups = {
    all: list,
    open: list.filter((j) => !j.done),
    done: list.filter((j) => j.done),
    late: list.filter((j) => j.late),
    blocking: list.filter((j) => j.blocking),
  };
  const priorities: Record<string, string> = {
    urgente: "Urgente",
    alta: "Alta",
  };
  return (
    <div className="space-y-3">
      {manage && (
        <div className="flex flex-wrap gap-2">
          {canDelegate && (
            <button
              type="button"
              className={action}
              onClick={() => open("review")}
            >
              <CheckCircle2 size={15} className="text-emerald-600" />
              {t(labels.review)}
            </button>
          )}
          <button
            type="button"
            className={action}
            onClick={() => open("request")}
          >
            <MessageSquare size={15} className="text-primary" />
            {t(labels.request)}
          </button>
        </div>
      )}
      <LoadState {...{ loading, failed, retry }} />
      {!loading && !failed && (
        <>
          {!total ? (
            <p className={empty}>{t("Nessun incarico delegato.")}</p>
          ) : (
            <>
              {jobs.length === total ? (
                <div className="rounded-xl bg-muted/50 p-3">
                  <div className="flex items-center justify-between text-xs font-medium">
                    <span>
                      {t("Incarichi conclusi ·")} {done} / {total}
                    </span>
                    <b className="tabular-nums text-primary">
                      {Math.round((100 * done) / total)}%
                    </b>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={t("Completati")}
                    aria-valuenow={done}
                    aria-valuemax={total}
                    className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted-foreground/15"
                  >
                    <div
                      className="h-full rounded-full bg-emerald-500"
                      style={{ width: (100 * done) / total + "%" }}
                    />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {t("Incarico non disponibile")} · {total - jobs.length}
                </p>
              )}
              {owner && (
                <button
                  type="button"
                  className={action}
                  onClick={() => {
                    clearOwner();
                    select("all");
                  }}
                >
                  <UserRound size={14} />
                  {person(owner)}
                  <X size={14} />
                </button>
              )}
              {(jobs.length > 2 || search) && (
                <TaskSearch
                  value={search}
                  change={change}
                  label={t("Cerca attività")}
                />
              )}
              {!!jobs.length && (
                <TaskFilters<Filter>
                  active={filter}
                  select={select}
                  items={[
                    ["all", "Tutti", list.length],
                    ["open", "Aperti", groups.open.length],
                    ["late", "In ritardo", groups.late.length],
                    ["done", "Conclusi", groups.done.length],
                    ...(groups.blocking.length || filter === "blocking"
                      ? [
                          [
                            "blocking",
                            "Bloccante",
                            groups.blocking.length,
                          ] as const,
                        ]
                      : []),
                  ]}
                />
              )}
              {!!jobs.length && !groups[filter].length && (
                <p className={empty}>{t("Nessun risultato")}</p>
              )}
              <div className="divide-y">
                {groups[filter].map(({ task, done, late, due, blocking }) => (
                  <Link
                    key={task.id}
                    className="group flex items-start gap-2.5 rounded-lg px-1 py-3 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-primary"
                    to={"/azienda/attivita?tab=posta&scheda=" + task.id}
                  >
                    {done ? (
                      <CheckCircle2
                        size={18}
                        className="mt-0.5 shrink-0 text-emerald-600"
                      />
                    ) : (
                      <CircleDashed
                        size={18}
                        className="mt-0.5 shrink-0 text-primary"
                      />
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="font-semibold group-hover:text-primary [overflow-wrap:anywhere]">
                        {task.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span className="flex min-w-0 items-center gap-1 [overflow-wrap:anywhere]">
                          <UserRound size={13} className="shrink-0" />
                          {task.assigned_to
                            ? person(task.assigned_to)
                            : t("Da assegnare")}
                        </span>
                        <span
                          className={
                            "inline-flex items-center gap-1 " +
                            (late ? "font-semibold text-destructive" : "")
                          }
                        >
                          <CalendarDays size={13} />
                          {late && t("In ritardo") + " · "}
                          {due === today
                            ? t("Oggi")
                            : due?.split("-").reverse().join("/") ||
                              t("Senza data")}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
                        <span className="rounded-md bg-muted px-2 py-1">
                          {t(officeStatus(task.status))}
                        </span>
                        {blocking && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-2 py-1 text-destructive">
                            <LockKeyhole size={12} />
                            {t("Bloccante")}
                          </span>
                        )}
                        {!done && priorities[task.priority] && (
                          <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                            <Flag size={12} />
                            {t(priorities[task.priority])}
                          </span>
                        )}
                      </div>
                    </div>
                    <ArrowUpRight
                      className="mt-1 shrink-0 text-muted-foreground group-hover:text-primary"
                      size={16}
                    />
                  </Link>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
export function TaskPeople({
  jobs,
  person,
  manage,
  canDelegate,
  open,
  loading,
  failed,
  retry,
  assignee,
  members,
  showJobs,
  remove,
  eligible,
  me,
}: Shared & {
  assignee?: string | null;
  members: Map<string, Kind>;
  showJobs: (id: string) => void;
  remove: (uid: string) => void;
  eligible: Set<string>;
  me: string;
}) {
  const t = useT();
  const [search, change] = useState("");
  const [confirm, ask] = useState("");
  const ids = [
    ...new Set([...(assignee ? [assignee] : []), ...members.keys()]),
  ];
  const [roleFilter, filterRole] = useState<"all" | "invite" | "watch">("all");
  const matching = ids.filter((uid) => matchesTask(search, person(uid)));
  const filtered = matching.filter(
    (uid) => roleFilter === "all" || members.get(uid) === roleFilter,
  );
  const counts = new Map<string, number>();
  for (const { task, done } of jobs)
    if (task.assigned_to && !done)
      counts.set(task.assigned_to, (counts.get(task.assigned_to) ?? 0) + 1);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">
          {t("Partecipanti")} · {ids.length}
        </h3>
        {manage && (
          <button
            type="button"
            className={action}
            onClick={() => open("invite")}
          >
            <UserPlus size={16} className="text-primary" />
            {t("Aggiungi persona")}
          </button>
        )}
      </div>
      {(ids.length > 3 || search) && (
        <TaskSearch
          label={t("Cerca per nome")}
          value={search}
          change={change}
        />
      )}
      {(ids.length > 3 || roleFilter !== "all") && (
        <TaskFilters<"all" | "invite" | "watch">
          active={roleFilter}
          select={filterRole}
          items={[
            ["all", "Tutti", matching.length],
            [
              "invite",
              "Collaboratore",
              matching.filter((id) => members.get(id) === "invite").length,
            ],
            [
              "watch",
              "Osservatore",
              matching.filter((id) => members.get(id) === "watch").length,
            ],
          ]}
        />
      )}
      <LoadState {...{ loading, failed, retry }} />
      {!ids.length && !loading && !failed && (
        <p className={empty}>{t("Nessun partecipante trovato.")}</p>
      )}
      {!!ids.length && !filtered.length && (
        <p className={empty}>{t("Nessun risultato")}</p>
      )}
      <div className="divide-y">
        {filtered.map((uid) => {
          const role = members.get(uid);
          const owner = assignee === uid;
          const name = person(uid);
          const canContact = eligible.has(uid);
          const count = counts.get(uid);
          return (
            <div key={uid} className="py-3">
              <div className="flex items-center gap-2.5">
                <span
                  aria-hidden
                  className={
                    "grid size-10 shrink-0 place-items-center rounded-full text-sm font-semibold " +
                    (owner
                      ? "bg-primary/10 text-primary"
                      : "bg-muted text-muted-foreground")
                  }
                >
                  {name
                    .split(/\s+/)
                    .slice(0, 2)
                    .map((v) => v[0])
                    .join("")
                    .toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold [overflow-wrap:anywhere]">
                    {name}
                  </p>
                  <div className="flex flex-wrap gap-1.5 text-xs [overflow-wrap:anywhere]">
                    {owner && (
                      <span className="font-medium text-primary">
                        {t("Responsabile")}
                      </span>
                    )}
                    {role && (
                      <span className="text-muted-foreground">
                        {t(labels[role])}
                      </span>
                    )}
                  </div>
                </div>
                {manage && canDelegate && canContact && (
                  <button
                    type="button"
                    className="min-h-10 rounded-lg px-2 text-xs font-medium text-primary hover:bg-primary/10"
                    onClick={() => open("delegate", uid)}
                  >
                    {t("Delega")}
                  </button>
                )}
                {manage && (role || (canContact && uid !== me)) && (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="grid size-10 shrink-0 place-items-center rounded-lg hover:bg-muted"
                        aria-label={t("Altre azioni") + " · " + name}
                      >
                        <Ellipsis size={17} />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {canContact && uid !== me && (
                        <>
                          <DropdownMenuItem
                            onSelect={() => open("request", uid)}
                          >
                            {t(labels.request)}
                          </DropdownMenuItem>
                          {canDelegate && (
                            <DropdownMenuItem
                              onSelect={() => open("review", uid)}
                            >
                              {t(labels.review)}
                            </DropdownMenuItem>
                          )}
                          {role && (
                            <DropdownMenuItem
                              onSelect={() =>
                                open(
                                  role === "invite" ? "watch" : "invite",
                                  uid,
                                )
                              }
                            >
                              {t("Ruolo")} ·{" "}
                              {t(
                                role === "invite"
                                  ? labels.watch
                                  : labels.invite,
                              )}
                            </DropdownMenuItem>
                          )}
                        </>
                      )}
                      {role && (
                        <DropdownMenuItem
                          className="text-destructive"
                          onSelect={() => ask(uid)}
                        >
                          {t("Rimuovi")} · {t(labels[role])}
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
              {count && (
                <button
                  type="button"
                  onClick={() => showJobs(uid)}
                  className="ms-12 flex min-h-9 items-center gap-1 text-xs font-medium text-primary"
                >
                  {t("Incarichi")} · {t("Aperti")} ({count})
                  <ChevronRight size={14} />
                </button>
              )}
              {manage && confirm === uid && role && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-muted p-2 text-xs">
                  <strong>
                    {t("Conferma rimozione")} · {t(labels[role])}
                  </strong>
                  <button
                    type="button"
                    className="min-h-9 px-2 font-semibold text-destructive"
                    onClick={() => {
                      ask("");
                      remove(uid);
                    }}
                  >
                    {t("Rimuovi")}
                  </button>
                  <button
                    type="button"
                    className="min-h-9 px-2"
                    onClick={() => ask("")}
                  >
                    {t("Annulla")}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <p className="rounded-xl bg-muted/50 p-3 text-xs leading-5 text-muted-foreground">
        {t(
          "Le notifiche non modificano i permessi. Scegli persone che possono già aprire questa attività.",
        )}
      </p>
    </div>
  );
}
