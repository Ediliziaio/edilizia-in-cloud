import {TaskControl} from "./TaskControl";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { Direzione } from "./Direzione";
import { addDays, parseISO, format } from "date-fns";
import { Fragment, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight, ArrowUpRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  getTaskStatusDefinition,
  TASK_STATUS_TONE_CLASSES,
  type TaskStatusDefinition,
} from "@/lib/taskStatuses";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { lavoroSquadra, giornoRoma } from "@/lib/attivita/squadra";
import { z } from "zod";

type Props = {
  create?:(project:string,who?:string,title?:string,date?:string,notes?:string)=>void;canLink?:boolean;
  companyId: string;
  userId: string;
  admin: boolean;
  rows: DashboardTask[];
  statuses: TaskStatusDefinition[];
  person: (r: DashboardTask) => string;
  project: (r: DashboardTask) => string;
  substitute?:(row:DashboardTask,owner:string)=>void;
  open: (r: DashboardTask) => void;
  comment: (r: DashboardTask) => ReactNode;
};
const summary = z.object({
  riepilogo: z.array(
    z.object({
      user_id: z.string(),
      persona: z.string().nullable(),
      operazioni: z.array(z.object({ numero: z.number() })),
    }),
  ),
});
export function Squadra({
  companyId,
  userId,
  admin,
  rows,
  statuses,
  person,
  project,
  open,
  comment,create,canLink,substitute,
}: Props) {
  const t = useT(),
    today = giornoRoma(new Date());
  const [expanded, setExpanded] = useState("");
  const [control,showControl]=useState(false);
  const groups = lavoroSquadra(rows, statuses, today);
  const [hours, setHours] = useState<Record<string, string>>({});
  const until = format(addDays(parseISO(today), 6), "yyyy-MM-dd");
  const events = useQuery({
    enabled: companyId !== PLATFORM_ADMIN_COMPANY_ID,
    queryKey: ["registro-giornata", companyId, userId, "squadra", today, admin],
    retry: false,
    gcTime: 0,
    refetchInterval: 30000,
    queryFn: async () => {
      if (!admin) {
        const access = await supabase.rpc("registro_accesso", {
          p_company: companyId,
        });
        if (access.error || !access.data) return null;
      }
      const result = await supabase.rpc("attivita_registro_giorno", {
        p_company: companyId,
        p_day: today,
        p_person: null,
        p_area: "",
        p_search: "",
        p_offset: 0,
      });
      if (result.error) throw result.error;
      return summary.parse(result.data).riepilogo;
    },
  });
  const log = events.isError ? null : events.data;
  const actors = new Map(log?.map((a) => [a.user_id, a]));
  const ids = new Set(groups.map((g) => g.id));
  const [query, setQuery] = useState("");
  const matches = (name: string) => name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
  const extra = log?.filter((a) => !ids.has(a.user_id) && matches(a.persona ?? "")) ?? [];
  const stats = [
    ["open", t("Aperte"), "text-blue-700"],
    ["overdue", t("Scadute"), "text-red-600"],
    ["waiting", t("In attesa"), "text-amber-700"],
    ["completed", t("Completate") + " · " + t("Oggi"), "text-emerald-700"],
  ] as const;
  const [focus, setFocus] = useState<(typeof stats)[number][0] | null>(null);
  const filtered = groups.filter(g => (!focus || g[focus].length) &&
    matches(g.id === "none" ? t("Da assegnare") : person(g.open[0] ?? g.completed[0])));
  const operations = (id: string) =>
    id === "none" || !actors.has(id) ? (
      id === "none" ? (
        "—"
      ) : (
        "0"
      )
    ) : (
      <Link
        className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
        to={
          "/azienda/attivita?vista=squadra&tab=registro&giorno=" +
          today +
          "&persona=" +
          encodeURIComponent(id)
        }
      >
        {actors.get(id)?.operazioni.reduce((n, x) => n + x.numero, 0) ?? 0}
        <ArrowUpRight className="size-3" />
      </Link>
    );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([key, title, color]) => (
          <button
            type="button"
            aria-pressed={focus === key}
            onClick={() => {
              setFocus(focus === key ? null : key);
              setExpanded("");
            }}
            key={key}
            className="rounded-xl border bg-card px-4 py-3 text-left shadow-sm hover:border-blue-300 aria-pressed:border-blue-500 aria-pressed:bg-blue-50/60"
          >
            <p className="text-xs font-medium text-muted-foreground">{title}</p>
            <p className={"mt-1 text-2xl font-bold tabular-nums " + color}>
              {groups.reduce((n, g) => n + g[key].length, 0)}
            </p>
          </button>
        ))}
      </div>
      {admin&&create&&<details className="space-y-3 rounded-xl border bg-card p-4" onToggle={e=>showControl(e.currentTarget.open)}>
      <summary className="cursor-pointer font-semibold">Pianificazione, regole e report</summary>
      {control&&<TaskControl {...{companyId,userId,rows,statuses,person,project,open,today,create,substitute,canLink:!!canLink}}/>}
      </details>}
      <Direzione
        {...{
          groups,
          project,
          person,
          open,
          hours,
          today,
          until,
          admin,
          companyId,
          userId,
        }}
      />
      <input type="search" className="h-10 w-full rounded-lg border bg-background px-3 text-sm sm:max-w-sm"
        aria-label={t("Cerca una persona")} placeholder={t("Cerca una persona")} value={query}
        onChange={event => { setQuery(event.target.value); setExpanded(""); }}/>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Carico a 7 giorni · ore residue stimate sulle scadenze da oggi al{" "}
          {until}. Disponibilità simulata per persona.
        </span>
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full whitespace-nowrap text-center text-sm tabular-nums [&_td]:px-3 [&_td]:py-3 [&_th]:px-3 [&_th]:py-3">
          <thead className="bg-muted/50 text-xs font-medium text-muted-foreground">
            <tr>
              <th className="sticky left-0 bg-card text-left">
                {t("Persona")}
              </th>
              <th>Ore · 7 giorni / disponibili</th>
              {[
                t("Aperte"),
                t("Scadenza") + " · " + t("Oggi"),
                t("Scadute"),
                t("In corso"),
                t("In revisione"),
                t("In attesa"),
                t("Completate") + " · " + t("Oggi"),
              ].map((label) => (
                <th key={label}>{label}</th>
              ))}
              {log && (
                <th>
                  {t("Operazioni")} · {t("Oggi")}
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y">
            {filtered.map((g) => {
              const name =
                g.id === "none"
                  ? t("Da assegnare")
                  : person(g.open[0] ?? g.completed[0]);
              const active = expanded === g.id;
              const week = g.open.filter(
                (r) =>
                  r.due_date &&
                  r.due_date.slice(0, 10) >= today &&
                  r.due_date.slice(0, 10) <= until,
              );
              const missing = week.filter(
                (r) => r.estimated_hours == null,
              ).length;
              const remaining = week.reduce(
                (n, r) =>
                  n +
                  Math.max(0, (r.estimated_hours || 0) - (r.actual_hours || 0)),
                0,
              );

              return (
                <Fragment key={g.id}>
                  <tr
                    className={active ? "bg-blue-50/60" : "hover:bg-muted/30"}
                  >
                    <td className="sticky left-0 bg-card text-left">
                      <button
                        className="flex items-center gap-2 font-semibold"
                        aria-expanded={active}
                        onClick={() => setExpanded(active ? "" : g.id)}
                      >
                        <ChevronRight
                          className={"size-4 " + (active ? "rotate-90" : "")}
                        />
                        <span
                          aria-hidden
                          className="grid size-7 place-items-center rounded-full bg-blue-100 text-xs font-semibold text-blue-800"
                        >
                          {name
                            .split(" ")
                            .map((w) => w[0])
                            .slice(0, 2)
                            .join("")}
                        </span>
                        {name}
                      </button>
                    </td>
                    <td>
                      <span
                        className={
                          hours[g.id] && remaining > +hours[g.id]
                            ? "font-bold text-red-600"
                            : ""
                        }
                      >
                        {+remaining.toFixed(2)} h
                      </span>{" "}
                      /{" "}
                      <input
                        aria-label={"Ore disponibili · " + name}
                        className="w-16 rounded border px-1"
                        type="number"
                        min="0"
                        placeholder="—"
                        value={hours[g.id] ?? ""}
                        onChange={(e) =>
                          setHours({ ...hours, [g.id]: e.target.value })
                        }
                      />
                      {missing > 0 && (
                        <small className="ml-1">{missing} senza stima</small>
                      )}
                    </td>
                    {[
                      g.open,
                      g.due,
                      g.overdue,
                      g.active,
                      g.review,
                      g.waiting,
                      g.completed,
                    ].map((list, i) => (
                      <td
                        key={i}
                        className={
                          i === 2 && list.length
                            ? "font-bold text-red-600"
                            : i === 6
                              ? "font-semibold text-emerald-700"
                              : ""
                        }
                      >
                        {list.length}
                      </td>
                    ))}
                    {log && <td>{operations(g.id)}</td>}
                  </tr>
                  {active && (
                    <tr>
                      <td colSpan={log ? 10 : 9} className="bg-muted/20">
                        <div className="divide-y rounded-lg border bg-background px-3">
                          {[...(focus ? g[focus] : g.open)]
                            .sort((a, b) =>
                              (a.due_date || "z").localeCompare(
                                b.due_date || "z",
                              ),
                            )
                            .concat(focus ? [] : g.completed)
                            .map((r) => {
                              const status = getTaskStatusDefinition(
                                r.status,
                                statuses,
                              );
                              return (
                                <div
                                  className="grid grid-cols-[2fr_1fr_8rem_7rem_2rem] items-center gap-3 py-1 text-left"
                                  key={r.id}
                                >
                                  <button
                                    className="truncate text-left hover:underline"
                                    onClick={() => open(r)}
                                  >
                                    {r.title}
                                  </button>
                                  <span className="truncate text-xs text-muted-foreground">
                                    {project(r)}
                                  </span>
                                  <span
                                    className={
                                      "w-fit rounded-md px-2 py-1 text-xs " +
                                      TASK_STATUS_TONE_CLASSES[status.tone]
                                        .badge
                                    }
                                  >
                                    {t(status.label)}
                                  </span>
                                  <span
                                    className={
                                      g.overdue.includes(r)
                                        ? "text-red-600"
                                        : ""
                                    }
                                  >
                                    {r.due_date
                                      ?.slice(0, 10)
                                      .split("-")
                                      .reverse()
                                      .join("/") || "—"}
                                  </span>
                                  {comment(r)}
                                </div>
                              );
                            })}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {!focus &&
              extra.map((a) => (
                <tr key={a.user_id}>
                  <td className="text-left">{a.persona}</td>
                  <td colSpan={8} className="text-muted-foreground">
                    {t("Nessuna attività")}
                  </td>
                  <td>{operations(a.user_id)}</td>
                </tr>
              ))}
            {!filtered.length && (focus || !extra.length) && (
              <tr>
                <td className="text-muted-foreground" colSpan={log ? 10 : 9}>
                  {t("Nessuna attività")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {events.isError && (
        <button onClick={() => events.refetch()}>
          {t("Registro")} · {t("Riprova")}
        </button>
      )}
    </div>
  );
}
