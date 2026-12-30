import { describe, it, expect } from "vitest";
import { bilancio } from "@/lib/admin/finops";
import {
  budgetServizi,
  proiezioniCosto,
  sogliaSpesa,
} from "@/lib/admin/budgetServizi";

const riga = {
  azienda: "A",
  servizio: "OCR" as const,
  unita: 10,
  incluse: 5,
  microEuro: 100000,
  fissiCent: 100,
  budgetCent: 300,
};
describe("Limiti di sola osservazione", () => {
  it.each([
    [49, null],
    [50, 50],
    [51, 50],
    [79, 50],
    [80, 80],
    [81, 80],
    [99, 80],
    [100, 100],
    [101, 100],
  ])("consumo %i centesimi", (n, atteso) =>
    expect(sogliaSpesa(n, 100)).toBe(atteso),
  );
  it("distingue tetto nullo, assente e raggiunto", () => {
    expect(sogliaSpesa(0, 0)).toBeNull();
    expect(sogliaSpesa(1, 0)).toBe(100);
    expect(sogliaSpesa(500, null)).toBeNull();
  });
  it("mantiene distinti i limiti e non triplica i costi fissi", () => {
    const righe = budgetServizi.parse([
      riga,
      { ...riga, azienda: "B", budgetCent: 150 },
    ]);
    expect(proiezioniCosto(righe[0]).map((x) => x.costoCent)).toEqual([
      150, 350, 1050,
    ]);
    expect(righe.map((r) => proiezioniCosto(r)[0].livello)).toEqual([50, 100]);
  });
  it("un prezzo mancante non equivale a zero e una coppia duplicata viene respinta", () => {
    expect(
      proiezioniCosto({ ...riga, microEuro: null })[0].costoCent,
    ).toBeNull();
    expect(budgetServizi.safeParse([riga, riga]).success).toBe(false);
    expect(budgetServizi.safeParse([{ ...riga, unita: -1 }]).success).toBe(
      false,
    );
  });
  it("segnala il raggiungimento esatto del budget della piattaforma", () => {
    const dati: Parameters<typeof bilancio>[0] = {
      mese: "2026-01",
      giorni: 31,
      fonte: "test",
      natura: "stima" as const,
      utenti: null,
      criterio: "test",
      budget: 100,
      aziende: [],
      componenti: [{ voce: "compute", euro: 100, classe: "generale" as const }],
    };
    expect(bilancio(dati).avviso).toBe("Budget raggiunto");
    expect(bilancio({ ...dati, budget: 200 }).avviso).toBe(
      "Raggiunto il 50% del budget",
    );
  });
});
