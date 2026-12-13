import { expect, it } from "vitest";
import { teamWorkload } from "@/lib/attivita/teamWorkload";
import { DEFAULT_TASK_STATUS_DEFINITIONS as statuses } from "@/lib/taskStatuses";

it("distingue ore mancanti, zero, ritardi e blocchi per responsabile", () => {
  const task = { assigned_to: "a", assignee: null as null, status: "da_fare", due_date: "2026-12-10" };
  const rows = teamWorkload([
    { ...task, estimated_hours: 2, actual_hours: 0 },
    { ...task, status: "in_attesa" },
    { ...task, due_date: "2026-12-18", estimated_hours: 0 },
    { ...task, due_date: "2026-12-14", estimated_hours: 1.5 },
    { ...task, status: "completata", actual_hours: 3 },
    { ...task, assigned_to: null },
  ], "2026-12-13", statuses);
  expect(rows).toHaveLength(2);
  expect(rows.find(r => r.id === "a")).toMatchObject({
    open: 4, blocked: 1, overdue: 1, next: "2026-12-14", missing: 1, planned: 3.5, actual: 0,
  });
  expect(rows.find(r => !r.id)).toMatchObject({ open: 1, planned: null, actual: null, missing: 1 });
});
