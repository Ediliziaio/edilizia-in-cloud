import { addDays, isValid, parseISO, startOfWeek } from "date-fns";
import { isTaskDoneStatus, type TaskStatusDefinition } from "@/lib/taskStatuses";

/** Filtri dei contatori: semantica aziendale, non nome fisso dello stato. */
export const TASK_REVIEW_FILTER = "review-stage";
export const TASK_COMPLETED_WEEK_FILTER = "completed-week";
export function isTaskInReview(task: { status: string }, statuses: TaskStatusDefinition[]) {
  return statuses.some(status => status.value === task.status && status.stage === "review");
}
export function isTaskCompletedThisWeek(task: { status: string; completed_at?: string | null }, statuses: TaskStatusDefinition[], today: Date) {
  if (!isTaskDoneStatus(task.status, statuses) || !task.completed_at) return false;
  const completed = parseISO(task.completed_at);
  const start = startOfWeek(today, { weekStartsOn: 1 });
  return isValid(completed) && completed >= start && completed < addDays(start, 7);
}
