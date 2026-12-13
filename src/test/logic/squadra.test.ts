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
  expect(groups[1].due).toEqual([]);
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

import { officeCounts } from "@/lib/orders/officeWorkspace";
it("stati aziendali di blocco e chiusura coerenti con Ufficio", () => {
  const custom = [
    ...statuses,
    { ...statuses[0], value: "consegnata", stage: "done" as const },
    { ...statuses[0], value: "sospesa", stage: "blocked" as const },
  ];
  const rows = [
    "completata",
    "consegnata",
    "sospesa",
    "in_attesa",
    "da_fare",
  ].map((status) => ({
    assigned_to: "a",
    ufficio_id: null as string | null,
    status,
    due_date: "2026-12-12",
    completed_at: "2026-12-13T10:00:00Z",
  }));
  const [g] = lavoroSquadra(rows as DashboardTask[], custom, "2026-12-13");
  const result = officeCounts(rows, "2026-12-13", custom);
  expect(result).toMatchObject({ done: 2, blocked: 2, ready: 1, late: 1 });
  expect([g.completed.length, g.waiting.length, g.overdue.length]).toEqual([
    result.done,
    result.blocked,
    result.late,
  ]);
});
