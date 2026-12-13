import {
  isTaskBlockedStatus,
  isTaskDoneStatus,
  type TaskStatusDefinition,
} from "@/lib/taskStatuses";
import { dashboardDateKey, type DashboardTask } from "./dashboardTasks";

type Task = Pick<
  DashboardTask,
  | "assigned_to"
  | "assignee"
  | "status"
  | "due_date"
  | "estimated_hours"
  | "actual_hours"
>;

type Workload = {
  id: string | null;
  name: string;
  open: number;
  overdue: number;
  blocked: number;
  planned: number | null;
  actual: number | null;
  missing: number;
  next: string | null;
};

export function teamWorkload(
  tasks: Task[],
  today: string,
  statuses: TaskStatusDefinition[],
) {
  const groups = new Map<string | null, Workload>();
  for (const task of tasks) {
    if (task.status === "completata" || isTaskDoneStatus(task.status, statuses))
      continue;
    const id = task.assigned_to;
    const row: Workload = groups.get(id) ?? {
      id,
      name: [task.assignee?.first_name, task.assignee?.last_name]
        .filter(Boolean)
        .join(" "),
      open: 0,
      overdue: 0,
      blocked: 0,
      planned: null,
      actual: null,
      missing: 0,
      next: null,
    };
    row.open++;
    if (task.estimated_hours == null) row.missing++;
    else row.planned = (row.planned ?? 0) + task.estimated_hours;
    if (task.actual_hours != null)
      row.actual = (row.actual ?? 0) + task.actual_hours;
    const due = dashboardDateKey(task.due_date);
    if (isTaskBlockedStatus(task.status, statuses)) row.blocked++;
    else if (due && due < today) row.overdue++;
    else if (due && (!row.next || due < row.next)) row.next = due;
    groups.set(id, row);
  }
  return [...groups.values()].sort((a, b) =>
    a.name.localeCompare(b.name, "it"),
  );
}
