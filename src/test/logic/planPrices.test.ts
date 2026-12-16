import { it, expect } from "vitest";
import { cents, annualComparison, planEconomics, localPlanCost, portfolio } from "../../lib/admin/planPrices";
it.each(["", "-1", "1,222", "1e5", "nan", ".", "1.000,00"])("rifiuta %s", (v) => expect(cents(v)).toBeNull());
it("accetta centesimi italiani e punto", () => {
  expect(cents(" 29,99 ")).toBe(2999);
  expect(cents("29.9")).toBe(2990);
});
it.each([
  [3000, 30000, 6000, 2500],
  [24700, 236400, 60000, 19700],
  [0, 0, 0, 0],
  [2999, 29990, 5998, 2499],
  [1000, 13000, -1000, 1083],
])("confronto %i %i", (m, y, s, e) =>
  expect(annualComparison(m, y)).toMatchObject({
    saving: s,
    monthlyEquivalent: e,
  }),
);
it("non divide per zero", () => expect(annualComparison(0, 100).percent).toBeNull());
it.each([
  [100, 3, 2000, 6000, 4000, 40],
  [0, 2, 1250, 2500, -2500, null],
  [120, 2, null, null, null, null],
  [0, 0, null, 0, 0, null],
  [50, 2, 0, 0, 5000, 100],
  [10, 2, 750, 1500, -500, -50],
  [0.3, 3, 10, 30, 0, 0],
] as const)("MRR %s, aziende %s, costo %s", (m, n, c, cost, margin, percent) => {
  expect(planEconomics(m, n, c)).toEqual({ cost, margin, percent });
});
it("separa piani e utenti e distingue zero da costo assente", () => {
  const a = localPlanCost("test-a", "pro");
  a.write(1234);
  expect(localPlanCost("test-a", "pro").read()).toBe(1234);
  expect(localPlanCost("test-b", "pro").read()).toBeNull();
  expect(localPlanCost("test-a", "starter").read()).toBeNull();
  a.write(0);
  expect(a.read()).toBe(0);
  a.write(null);
  expect(a.read()).toBeNull();
});
it("somma anche i costi senza ricavi e pesa le percentuali", () => {
  const rows = [
    { paidMrr: 127, accessCompanies: 1, unit: 2540 },
    { paidMrr: 97, accessCompanies: 1, unit: 1010 },
    { paidMrr: 0, accessCompanies: 5, unit: 1250 },
  ];
  expect(portfolio(rows)).toEqual({ revenue: 22400, cost: 9800, missing: 0, margin: 12600, percent: 56.25 });
  expect(portfolio([...rows, { paidMrr: 0, accessCompanies: 1, unit: null }])).toMatchObject({
    margin: null,
    percent: null,
    missing: 1,
  });
  expect(portfolio([rows[2]])).toMatchObject({ margin: -6250, percent: null });
});
