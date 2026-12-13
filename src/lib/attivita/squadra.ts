import {
  getTaskStatusDefinition,
  type TaskStatusDefinition,
} from "@/lib/taskStatuses";
import type { DashboardTask } from "./dashboardTasks";
const italianDate = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Europe/Rome",
});
export const giornoRoma = (date: Date) => italianDate.format(date);
export function lavoroSquadra(
  rows: DashboardTask[],
  statuses: TaskStatusDefinition[],
  today: string,
) {
  const grouped = new Map<string, DashboardTask[]>();
  for (const row of rows) {
    const id = row.assigned_to || "none";
    if (!grouped.has(id)) grouped.set(id, []);
    grouped.get(id)!.push(row);
  }
  const stage = (r: DashboardTask) =>
    getTaskStatusDefinition(r.status, statuses).stage;
  return Array.from(grouped, ([id, all]) => {
    const open = all.filter((r) => stage(r) !== "done");
    const completed = all.filter(
      (r) =>
        stage(r) === "done" &&
        r.completed_at &&
        giornoRoma(new Date(r.completed_at)) === today,
    );
    const overdue = open.filter(
      (r) => stage(r)!=="blocked" && !!r.due_date && r.due_date.slice(0, 10) < today,
    );
    return {
      id,
      open,
      completed,
      overdue,
      active: open.filter((r) => stage(r) === "active"),
      review: open.filter((r) => stage(r) === "review"),
      waiting: open.filter((r) => stage(r) === "blocked"),
      due: open.filter((r) => stage(r)!=="blocked" && r.due_date?.slice(0, 10) === today),
    };
  })
    .filter((g) => g.open.length || g.completed.length)
    .sort(
      (a, b) =>
        b.overdue.length - a.overdue.length || b.open.length - a.open.length,
    );
}
