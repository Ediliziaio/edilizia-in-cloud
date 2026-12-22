import { shiftWorkDay } from "@/lib/campo/workDay";
import {
  workingDates,
  italianHolidays,
} from "@/lib/personale/calendarioLavorativo";
import type { DashboardTask } from "./dashboardTasks";
import { giornoRoma } from "./squadra";
import {
  isTaskDoneStatus,
  type TaskStatusDefinition,
} from "@/lib/taskStatuses";

export type Profile = {
  id: string;
  user_id: string | null;
  giorni_lavorativi: string[] | null;
  ore_giornaliere: number | null;
};
export type Leave = {
  profilo_id: string | null;
  user_id: string | null;
  data_inizio: string;
  data_fine: string;
  ore_richieste: number | null;
};
export type Attendance = {
  profilo_id: string;
  data: string;
  ore_lavorate: number | null;
  ore_previste: number | null;
};
export type Horizon = 14 | 30 | 60 | 90;
export const windows = (days:Horizon) => [7,14,30,60,90].filter(end=>end<=days);
function bucket(days:Horizon, index:number){
  return windows(days).findIndex(end=>index<end);
}
export function capacity(
  p: Profile,
  from: string,
  leaves: Leave[],
  days: Attendance[],
  horizon: Horizon = 14,
) {
  const until = shiftWorkDay(from, horizon - 1),
    startYear = +from.slice(0, 4);
  const holidays = [
    ...italianHolidays(startYear),
    ...italianHolidays(+until.slice(0, 4)),
  ];
  const mine = leaves.filter(
    (l) => l.profilo_id === p.id || (!!p.user_id && l.user_id === p.user_id),
  );
  const absent = mine.some((l) => l.data_inizio <= from && l.data_fine >= from);
  let slots: Set<string>;
  try {
    slots = new Set(
      workingDates(from, until, p.giorni_lavorativi ?? [], holidays),
    );
  } catch {
    return { absent, weeks: null };
  }
  if (!p.ore_giornaliere) return { absent, weeks: null };
  const weeks = windows(horizon).map(()=>0);
  for (let i = 0; i < horizon; i++) {
    const date = shiftWorkDay(from, i),
      record = days.find((d) => d.profilo_id === p.id && d.data === date);
    const planned =
      record?.ore_previste ?? (slots.has(date) ? p.ore_giornaliere : 0);
    let left = planned - (record?.ore_lavorate ?? 0);
    for (const l of mine.filter(
      (l) => l.data_inizio <= date && l.data_fine >= date,
    )) {
      if (l.data_inizio !== l.data_fine && l.ore_richieste)
        return { absent, weeks: null };
      left -= l.ore_richieste || planned;
    }
    weeks[bucket(horizon,i)] += Math.max(0, left);
  }
  return { absent, weeks };
}

export function indicators(
  rows: DashboardTask[],
  statuses: TaskStatusDefinition[],
  today: string,
  period: number,
  group: (r: DashboardTask) => string,
  horizon: Horizon = 14,
) {
  const since = shiftWorkDay(today, 1 - period);
  const groups = new Map<
    string,
    {
      planned: number;
      finished: number;
      onPlan: number;
      late: DashboardTask[];
      estimate: number;
      actual: number;
      unknown: number;
      load: number[];
      incomplete: number;
    }
  >();
  const limits=windows(horizon).map(end=>shiftWorkDay(today,end));
  for (const r of rows) {
    const key = group(r);
    const g = groups.get(key) ?? {
      planned: 0,
      finished: 0,
      onPlan: 0,
      late: [] as DashboardTask[],
      estimate: 0,
      actual: 0,
      unknown: 0,
      incomplete: 0,
      load: windows(horizon).map(()=>0),
    };
    groups.set(key, g);
    const due = r.due_date?.slice(0, 10),
      done = !!r.completed_at || isTaskDoneStatus(r.status, statuses);
    const completed = r.completed_at
      ? giornoRoma(new Date(r.completed_at))
      : null;
    if (due && due >= since && due <= today) {
      g.planned++;
      if (done) g.onPlan++;
    }
    if (completed && completed >= since && completed <= today) {
      g.finished++;
      g.estimate += r.estimated_hours ?? 0;
      g.actual += r.actual_hours ?? 0;
      if (r.actual_hours == null || r.estimated_hours == null) g.unknown++;
    }
    if(!done && (!due || (due<limits[limits.length-1] && r.estimated_hours==null))) g.incomplete++;
    if (!done && due) {
      if (due < today) g.late.push(r);
      const index=limits.findIndex(limit=>due<limit);
      if (index>=0)
        g.load[index] += Math.max(
          0,
          (r.estimated_hours ?? 0) - (r.actual_hours ?? 0),
        );
    }
  }
  return [...groups].sort(
    (a, b) =>
      b[1].late.length - a[1].late.length || b[1].planned - a[1].planned,
  );
}

export const triggers = {
  late: "Scadenza superata",
  absence: "Assegnatario assente oggi",
  deposit: "Acconto incassato",
  materials: "Materiali disponibili",
  closed: "Cantiere concluso",
};
export const prompts = {
  late: "Sollecitare il responsabile",
  absence: "Riassegnare il lavoro",
  deposit: "Verificare lo sblocco",
  materials: "Avvisare la squadra e proporre la posa",
  closed: "Verificare fine lavori e fatturazione",
};
export type Trigger = keyof typeof triggers;
export type Rule = {
  when: Trigger;
  title: string;
  days: number;
  owner: string;
};
export type Signal = {
  when: Trigger;
  order: string;
  label: string;
  row?: DashboardTask;
};
export function proposals(
  signals: Signal[],
  rules: Rule[],
  rows: DashboardTask[],
  today: string,
) {
  return rules
    .flatMap((rule) =>
      signals
        .filter((s) => s.when === rule.when)
        .map((s) => {
          const title = (rule.title.trim() + " · " + s.label).slice(0, 250);
          return {
            ...s,
            title,
            owner: rule.owner,
            due: shiftWorkDay(today, rule.days),
          };
        }),
    )
    .filter(
      (p) =>
        !rows.some(
          (r) => r.title === p.title && (r.order_id || "") === p.order,
        ),
    );
}

// Solo corrispondenze nello stesso contesto visibile. Nessuna unione automatica.
export function possibleDuplicates(active:DashboardTask[]) {
  const groups=new Map<string,DashboardTask[]>();
  for(const row of active){
    const title=row.title.trim().normalize("NFC").toLocaleLowerCase("it").replace(/\s+/g," ");
    if(!title) continue;
    const key=JSON.stringify([row.order_id,row.ufficio_id,title,row.due_date?.slice(0,10),row.assigned_to]);
    const group=groups.get(key)??[];
    group.push(row);
    groups.set(key,group);
  }
  return [...groups.values()].filter(group=>group.length>1);
}
