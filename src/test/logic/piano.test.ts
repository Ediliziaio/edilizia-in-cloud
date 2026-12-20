import { it, expect } from "vitest";
import { planDates, overlaps } from "@/lib/attivita/piano";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
const row = (id: string) =>
  ({
    id,
    assigned_to: "unico",
    title: id,
    planned_start: "2026-12-30",
    due_date: "2026-12-31",
    updated_at: "v",
  }) as DashboardTask;
const rows = ["a", "b", "c", "d"].map(row);
it("sposta una sola volta le dipendenze condivise oltre fine anno", () => {
  const plan = planDates(
    rows,
    [
      ["a", "b"],
      ["a", "c"],
      ["c", "d"],
      ["b", "d"],
    ],
    "a",
    2,
    "move",
    true,
  );
  expect(plan).toHaveLength(4);
  expect(plan[3]).toMatchObject({ start: "2027-01-01", end: "2027-01-02" });
});
it("rifiuta date invertite e dipendenze non caricate", () => {
  expect(() => planDates(rows, [], "a", 2, "start", false)).toThrow();
  expect(() => planDates(rows, [["a", "x"]], "a", 1, "end", true)).toThrow();
  expect(planDates(rows, [], "a", 2, "end", false)[0].start).toBe("2026-12-30");
});
it("isola le persone e segnala le sovrapposizioni su 5000 schede", () => {
  const many = Array.from({ length: 5000 }, (_, i) => row(String(i)));
  many[0].assigned_to = "altro";
  expect(overlaps(many).size).toBe(4999);
});
it("rifiuta un ciclo raggiungibile anche tra successori fuori filtro", () => {
  const edges: [string,string][] = [["a","b"],["b","c"],["c","b"]];
  expect(() => planDates(rows,edges,"a",3,"move",true)).toThrow(/ciclo/i);
  expect(planDates(rows,edges,"d",3,"move",true)).toHaveLength(1);
});
