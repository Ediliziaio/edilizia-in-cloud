import { describe, it, expect } from "vitest";
import { schemaFinOps, bilancio, scenarios } from "@/lib/admin/finops";

const period = {
  mese: "2026-02",
  fonte: "Prova isolata",
  natura: "stima",
  giorni: 14,
  budget: 20,
  utenti: 4,
  criterio: "Operazioni",
  componenti: [
    { voce: "compute", classe: "condiviso", euro: 10 },
    { voce: "rete", classe: "generale", euro: 1 },
  ],
  aziende: ["A", "B", "C"].map((id) => ({
    id,
    piano: "base",
    ricavo: 6,
    diretto: 1,
    peso: 1,
  })),
};
const report = (p = period) =>
  bilancio(schemaFinOps.parse({ periodi: [p] }).periodi[0]);
describe("Riparto infrastruttura", () => {
  it("quadra i centesimi e non duplica le spese generali", () => {
    const r = report();
    expect(r.accounts.reduce((s, a) => s + a.quota, 0)).toBe(1000);
    expect(r.totale).toBe(1400);
    expect(r.plans.get("base")).toEqual({
      aziende: 3,
      ricavo: 1800,
      costo: 1300,
    });
    expect(r.avviso).toBe("Superamento previsto");
    expect(r.proiezione).toBe(2800);
  });
  it("senza pesi tiene il residuo separato", () => {
    const r = report({
      ...period,
      aziende: period.aziende.map((a) => ({ ...a, peso: 0 })),
    });
    expect(r.residuo).toBe(1000);
    expect(r.totale).toBe(1400);
  });
  it("senza ricavi non calcola il margine", () => {
    const r = bilancio(
      schemaFinOps.parse({
        periodi: [
          { ...period, aziende: [{ ...period.aziende[0], ricavo: null }] },
        ],
      }).periodi[0],
    );
    expect(r.ricavo).toBeNull();
    expect(r.accounts[0].margine).toBeNull();
  });
  it("rifiuta duplicati, periodi impossibili e contenuti fuori formato", () => {
    for (const p of [
      { ...period, giorni: 29 },
      { ...period, aziende: [...period.aziende, ...period.aziende] },
      { ...period, sql: "select" },
    ])
      expect(() => report(p)).toThrow();
    expect(schemaFinOps.safeParse({ periodi: [period, period] }).success).toBe(
      false,
    );
  });
  it("non trasforma il carico base in capacità garantita", () => {
    expect(scenarios(0, 10, 20, 0, 100)).toEqual([]);
    expect(
      scenarios(100, 10, 20, 0, 100).find((x) => x.n === 100),
    ).toMatchObject({ low: 30, high: 30 });
    const stress = scenarios(100, 10, 20, 50, 720).find((x) => x.n === 720)!;
    expect(stress.high).toBeGreaterThan(stress.low);
  });
});
