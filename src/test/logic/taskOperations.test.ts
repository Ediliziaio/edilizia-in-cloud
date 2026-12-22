import { expect, it } from "vitest";
import { absorbDelay, schedulePreview, type Edge } from "@/lib/attivita/piano";
import { procedureRules } from "@/lib/attivita/procedure";
import { capacityPlan, planningDraft } from "@/lib/attivita/capacity";
import { lavoroSquadra } from "@/lib/attivita/squadra";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
const day = (n: number) => "2026-10-" + String(n).padStart(2, "0");
const task = (id: string, a: number, b: number, h = 2) =>
  ({
    id,
    title: "Riservato " + id,
    planned_start: day(a),
    due_date: day(b),
    assigned_to: id,
    estimated_hours: h,
    updated_at: "v1",
    status: "da_fare",
  }) as DashboardTask;
const jobs = [
  task("a", 1, 2),
  task("b", 4, 5),
  task("c", 9, 10),
  task("d", 2, 6),
];
const edges: Edge[] = [
  ["a", "b"],
  ["b", "c"],
];
it("assorbe il ritardo senza trascinare le attività con margine", () => {
  expect(absorbDelay(jobs, edges, "a", 1, "end")).toHaveLength(1);
  const result = absorbDelay(jobs, edges, "a", 3, "end");
  expect(result).toHaveLength(2);
  expect(result[1]).toMatchObject({ id: "b", start: day(6), end: day(7) });
});
it("considera tutti i predecessori e preserva la durata a valle", () => {
  const result = absorbDelay(jobs, [...edges, ["d", "b"]], "a", 2, "move");
  expect(result[1]).toMatchObject({ start: day(7), end: day(8) });
  expect(result).toHaveLength(2);
});
it("ferma cicli, versioni assenti e ritardi frazionari", () => {
  expect(() =>
    absorbDelay(jobs, [...edges, ["c", "a"]], "a", 1, "move"),
  ).toThrow(/Ciclo/);
  expect(() => absorbDelay(jobs.slice(0, 2), edges, "a", 1, "move")).toThrow();
  expect(() => absorbDelay(jobs, edges, "a", 1.5, "end")).toThrow();
});
it("ripianifica mantenendo la versione e blocca date impossibili", () => {
  expect(schedulePreview(jobs, "", 2)[0]).toMatchObject({
    version: "v1",
    end: day(4),
    valid: true,
  });
  expect(schedulePreview(jobs, day(3), 0)[1].valid).toBe(false);
  expect(schedulePreview([{ id: "u", updated_at: "v1" }], "", 1)[0].valid).toBe(
    false,
  );
  expect(
    schedulePreview([{ id: "u", updated_at: "v1" }], day(3), 0)[0].valid,
  ).toBe(true);
  expect(schedulePreview([{ id: "u" }], day(3), 0)[0].valid).toBe(false);
});
it("non assegna due volte le stesse ore e non propone chi ha arretrati o stime mancanti", () => {
  const rows = [
    task("a", 1, 2, 10),
    task("b", 1, 3, 7),
    task("c", 1, 4, 1),
    task("d", 1, 1),
    { ...task("e", 2, 3), estimated_hours: null },
  ];
  const groups = lavoroSquadra(rows, [], day(2));
  const plan = capacityPlan(
    groups,
    { a: "4", b: "3", c: "9", d: "30", e: "20" },
    day(2),
    day(8),
  );
  expect(plan.proposals.map((p) => p.target.group.id)).toEqual(["c", "c"]);
  expect(plan.proposals.reduce((n, r) => n + r.amount, 0)).toEqual(8);
  expect(planningDraft(plan, "oggi")).not.toContain("Riservato");
  expect(capacityPlan(groups, {}, day(2), day(8)).proposals).toHaveLength(0);
});
it("genera procedure con responsabile e scadenze relative alla conferma", () => {
  const rules = procedureRules("Serramenti", "u", 3);
  expect(rules.map((r) => r.days)).toEqual([0, 3, 6, 9, 12]);
  expect(rules.every((r) => r.owner === "u" && r.title.length <= 150)).toBe(
    true,
  );
});
