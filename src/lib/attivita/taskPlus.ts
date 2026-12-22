import {
  addDays,
  format,
  parseISO,
  differenceInCalendarDays,
  isWeekend,
} from "date-fns";
import { italianHolidays } from "@/lib/personale/calendarioLavorativo";
import type { Edge } from "./piano";
import type { DashboardTask } from "./dashboardTasks";

export function deadlineFor(date: string, days: number, business: boolean) {
  let d = addDays(parseISO(date), days);
  if (business)
    while (
      isWeekend(d) ||
      (d.getFullYear() >= 1900 &&
        d.getFullYear() <= 2199 &&
        italianHolidays(d.getFullYear()).some(
          (h) => h.data === format(d, "yyyy-MM-dd"),
        ))
    )
      d = addDays(d, 1);
  return format(d, "yyyy-MM-dd");
}

// CPM with finish-to-start dependencies, inclusive durations and a common project finish.
export function critical(
  rows: Pick<DashboardTask, "id" | "planned_start" | "due_date">[],
  edges: Edge[],
) {
  const nodes = new Map(
    rows.map((r) => [
      r.id,
      {
        duration:
          r.planned_start && r.due_date
            ? Math.max(
                1,
                1 +
                  differenceInCalendarDays(
                    parseISO(r.due_date),
                    parseISO(r.planned_start),
                  ),
              )
            : 1,
        early: 0,
        late: 0,
        parents: 0,
        next: [] as string[],
      },
    ]),
  );
  let missing = 0;
  for (const [a, b] of edges) {
    const x = nodes.get(a),
      y = nodes.get(b);
    if (!x || !y) {
      if (x || y) missing++;
      continue;
    }
    x.next.push(b);
    y.parents++;
  }
  const order = [...nodes.keys()].filter((k) => !nodes.get(k)!.parents);
  let days = 0;
  for (const id of order) {
    const n = nodes.get(id)!,
      finish = n.early + n.duration;
    days = Math.max(days, finish);
    for (const child of n.next) {
      const c = nodes.get(child)!;
      c.early = Math.max(c.early, finish);
      if (!--c.parents) order.push(child);
    }
  }
  if (order.length !== nodes.size) return null;
  const slack = new Map<string, number>();
  for (const id of order.reverse()) {
    const n = nodes.get(id)!;
    n.late =
      n.next.reduce((min, k) => Math.min(min, nodes.get(k)!.late), days) -
      n.duration;
    slack.set(id, n.late - n.early);
  }
  return { days, slack, missing };
}
