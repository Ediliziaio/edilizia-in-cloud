import { expect, it } from "vitest";
import { trackedMargin, successfulCalls } from "../../lib/revenueChecks";
it("esclude i servizi senza costo noto dalla base", () => {
  const rows = [
    { cost_tracked: true, cost: 8.94, revenue: 24.01 },
    { cost_tracked: false, cost: null, revenue: -1.73 },
    { cost_tracked: false, cost: null, revenue: 0.34 },
  ];
  expect(trackedMargin(rows, 15.08).percent).toBeCloseTo(62.81, 2);
});
it("evita percentuali senza ricavi", () =>
  expect(trackedMargin([], 0).percent).toBeNull());
it("somma chiamate aggregate", () =>
  expect(successfulCalls([{ chiamate: "42" }, { chiamate: 3 }])).toBe(45));
