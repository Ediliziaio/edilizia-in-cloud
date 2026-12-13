import { it, expect } from "vitest";
import { lavoroSquadra } from "@/lib/attivita/squadra";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
import { DEFAULT_TASK_STATUS_DEFINITIONS as statuses } from "@/lib/taskStatuses";
it("raggruppa per assegnatario e usa la mezzanotte italiana per le chiusure", () => {
  const rows = [
    { assigned_to: "a", status: "in_corso", due_date: "2026-12-12" },
    {
      assigned_to: "a",
      status: "completata",
      completed_at: "2026-12-12T23:15:00Z",
    },
    {
      assigned_to: "b",
      status: "completata",
      completed_at: "2026-12-12T22:59:00Z",
    },
    { assigned_to: null, status: "in_attesa", due_date: "2026-12-13" },
  ] as DashboardTask[];
  const groups = lavoroSquadra(rows, statuses, "2026-12-13");
  expect(groups.map((g) => g.id)).toEqual(["a", "none"]);
  expect(groups[0].overdue).toEqual([rows[0]]);
  expect(groups[0].completed).toEqual([rows[1]]);
  expect(groups[1].waiting).toEqual([rows[3]]);
  expect(groups[1].due).toEqual([rows[3]]);
});

it("conta una scadenza con orario una sola volta nel giorno indicato", () => {
  const rows = [
    {
      assigned_to: "a",
      status: "da_fare",
      due_date: "2026-12-13T00:00:00.000Z",
    },
  ] as DashboardTask[];
  const [group] = lavoroSquadra(rows, statuses, "2026-12-13");
  expect(group.due).toHaveLength(1);
  expect(group.overdue).toHaveLength(0);
});
