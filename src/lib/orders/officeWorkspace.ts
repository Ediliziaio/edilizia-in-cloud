import {isTaskDoneStatus,isTaskBlockedStatus,type TaskStatusDefinition} from "@/lib/taskStatuses";
import type { QueryClient } from "@tanstack/react-query";
import { TASK_UFFICIO_PIPELINE, queryConteggioPipeline } from "./conteggiPipeline";
export const OFFICE_STAGES = [
  ["avvio", "Avvio commessa"],
  ["acquisti", "Acquisti"],
  ["preparazione", "Preparazione cantiere"],
  ["amministrazione", "Amministrazione"],
  ["chiusura", "Chiusura"],
  ["altro", "Da organizzare"],
] as const;
export type OfficeStage = (typeof OFFICE_STAGES)[number][0];
export const officeStage = (value?: string | null): OfficeStage =>
  OFFICE_STAGES.some(([key]) => key === value)
    ? (value as OfficeStage)
    : "altro";
export const officeStatus = (status: string) =>
  ({
    da_fare: "Da fare",
    in_corso: "In corso",
    in_revisione: "In revisione",
    in_attesa: "In attesa",
    completata: "Completata",
  })[status] ?? status;
export function invalidateOfficeWorkspace(
  qc: QueryClient,
  orderId?: string | null,
) {
  const keys = [
    orderId ? ["commessa-fasi-ufficio", orderId] : ["commessa-fasi-ufficio"],
    orderId ? ["order-next-task", orderId] : ["order-next-task"],
    ["tasks"], ["my-task-count"], ["ufficio-cantieri-oggi"], ["registro-giornata"],
    ["my-tasks-all"], ["my-tasks"], ["calendar-tasks"], ["team-tasks"], ["team-task-pulse"],
  ];
  return Promise.all([
    ...keys.map(queryKey => qc.invalidateQueries({ queryKey })),
    qc.invalidateQueries({ predicate: ({ queryKey }) => queryConteggioPipeline(queryKey, TASK_UFFICIO_PIPELINE, orderId) }),
  ]);
}
export interface OfficeTaskLike {
  status: string;
  due_date: string | null;
  assigned_to: string | null;
  ufficio_id: string | null;
  office_stage?: string | null;
}
export function officeCounts(rows: OfficeTaskLike[], today: string,statuses?:TaskStatusDefinition[]) {
  const open = rows.filter((r) => !isTaskDoneStatus(r.status,statuses));
  return {
    total: rows.length,
    done: rows.length - open.length,
    ready: open.filter((r) => !isTaskBlockedStatus(r.status,statuses)).length,
    blocked: open.filter((r) => isTaskBlockedStatus(r.status,statuses)).length,
    late: open.filter(
      (r) => !isTaskBlockedStatus(r.status,statuses) && r.due_date && r.due_date.slice(0,10) < today,
    ).length,
    unassigned: open.filter((r) => !r.assigned_to && !r.ufficio_id).length,
  };
}
