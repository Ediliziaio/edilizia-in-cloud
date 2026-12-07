import { describe, expect, it } from "vitest";
import { isTaskInReview, isTaskCompletedThisWeek } from "@/lib/attivita/statFilters";
import type { TaskStatusDefinition } from "@/lib/taskStatuses";
const statuses = [
 { value: "verifica_tecnica", label: "Verifica tecnica", stage: "review", tone: "amber", order: 1 },
 { value: "collaudo", label: "Collaudo", stage: "review", tone: "amber", order: 2 },
 { value: "consegnata", label: "Consegnata", stage: "done", tone: "emerald", order: 3 },
 { value: "archiviata", label: "Archiviata", stage: "done", tone: "emerald", order: 4 },
] satisfies TaskStatusDefinition[];
describe("Contatori e filtri con stati aziendali personalizzati", () => {
 it("comprende tutti gli stati di revisione senza assumere in_revisione", () => {
  expect(isTaskInReview({ status: "verifica_tecnica" }, statuses)).toBe(true);
  expect(isTaskInReview({ status: "collaudo" }, statuses)).toBe(true);
  expect(isTaskInReview({ status: "consegnata" }, statuses)).toBe(false);
 });
 it("comprende tutti i done soltanto nella settimana da lunedì a domenica", () => {
  const now = new Date(2026, 11, 3, 12);
  const task = { status: "consegnata", completed_at: "2026-11-30T00:00:00" };
  expect(isTaskCompletedThisWeek(task, statuses, now)).toBe(true);
  expect(isTaskCompletedThisWeek({ ...task, status: "archiviata", completed_at: "2026-12-06T23:59:59" }, statuses, now)).toBe(true);
  for (const date of ["2026-11-29T23:59:59", "2026-12-07T00:00:00", "broken", null]) {
   expect(isTaskCompletedThisWeek({ ...task, completed_at: date }, statuses, now)).toBe(false);
  }
  expect(isTaskCompletedThisWeek({ ...task, status: "collaudo" }, statuses, now)).toBe(false);
 });
});
