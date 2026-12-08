import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { OPERATIONS_CATALOG, createOperationsPreset } from "@/lib/automations/operationsCatalog";

const ADMIN = "d2000000-0000-4000-a000-000000000010";
const trigger = (id: string) => createOperationsPreset(id, ADMIN).template.nodes[0].configJson as Record<string, unknown>;
const produttore = readFileSync("supabase/functions/check-scheduled-triggers/index.ts", "utf8");

describe("periodic catalog (increment 22)", () => {
  it("the periodic presets consider only recent delays, the event-driven ones nothing extra", () => {
    expect(trigger("site-overdue").finestra_giorni).toBe(7);
    expect(trigger("task-overdue").finestra_giorni).toBe(7);
    expect(trigger("phase-completed").finestra_giorni).toBeUndefined();
  });
  it("only the cases proven end to end are marked as such and are selectable", () => {
    const provati = OPERATIONS_CATALOG.filter(e => e.verification === "end_to_end").map(e => e.id).sort();
    expect(provati).toEqual(["phase-completed", "site-overdue", "task-overdue"]);
    expect(OPERATIONS_CATALOG.filter(e => e.availability === "configurable").every(e => e.verification === "end_to_end")).toBe(true);
  });
  it("stock and absences stay unavailable, with the real reason", () => {
    const scorta = OPERATIONS_CATALOG.find(e => e.id === "stock-below-minimum")!;
    const ferie = OPERATIONS_CATALOG.find(e => e.id === "leave-requested")!;
    expect(scorta.availability).not.toBe("configurable");
    expect(scorta.needs).toMatch(/lettore sicuro/);
    expect(ferie.availability).not.toBe("configurable");
    expect(ferie.needs).toMatch(/calendario del personale/);
    expect(() => createOperationsPreset("leave-requested", ADMIN)).toThrow();
  });
  it("the producer applies the lower bound to both periodic checks and reads the activation from the flow", () => {
    expect(produttore).toContain('.select("id, company_id, config_json")');
    expect(produttore.match(/periodicLowerBound\(/g)?.length).toBeGreaterThanOrEqual(3);
    expect(produttore).toContain('overdueQuery.gte("due_date", finestraTask)');
    expect(produttore).toContain('lateQuery.gte("work_end_date", finestraSite)');
    expect(produttore).toContain("operations_attivo_dal");
  });
});
