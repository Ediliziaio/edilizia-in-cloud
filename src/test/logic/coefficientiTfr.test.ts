import { describe, expect, it } from "vitest";
import { anniTfr, coefficienteAnno, erroreCoefficiente, meseFinito, meseMancante, meseUscito, parseCoefficiente, saltoSospetto, spiegaStima } from "@/lib/controlloGestione/coefficientiTfr";

describe("coefficienti ISTAT del TFR", () => {
  it("legge il coefficiente scritto all'italiana o col punto", () => {
    expect(parseCoefficiente("4,285617")).toBe(4.285617);
    expect(parseCoefficiente("4.285617")).toBe(4.285617);
    expect(parseCoefficiente(" 2,320017 % ")).toBe(2.320017);
    expect(parseCoefficiente("")).toBeNull();
    for (const no of ["abc", "0x1A", "1e1", "-1", "4,28,5", "4.285.617"]) expect(parseCoefficiente(no)).toBeNull();
    expect(parseCoefficiente("1.234,5")).toBe(1234.5);
  });

  it("usa dicembre quando c'è", () => {
    expect(coefficienteAnno([{ mese: 9, coefficiente_pct: 1.8 }, { mese: 12, coefficiente_pct: 2.311148 }]))
      .toEqual({ valore: 2.311148, stimato: false, mese: 12 });
  });

  it("senza dicembre stima dall'ultimo mese, con l'1,5% per l'anno intero (come il database)", () => {
    const r = coefficienteAnno([{ mese: 8, coefficiente_pct: 3.710988 }, { mese: 9, coefficiente_pct: 4.285617 }]);
    expect(r.stimato).toBe(true);
    expect(r.mese).toBe(9);
    expect(r.valore).toBeCloseTo(4.660617, 6);
  });

  it("senza mesi vale l'1,5% fisso", () => {
    expect(coefficienteAnno([])).toEqual({ valore: 1.5, stimato: true, mese: null });
  });
});

describe("cosa manca", () => {
  const oggi = new Date(2026, 11, 22);
  it("un mese esce a metà del mese dopo; dicembre a gennaio dell'anno dopo", () => {
    expect(meseUscito(2026, 11, new Date(2026, 11, 15))).toBe(false);
    expect(meseUscito(2026, 11, new Date(2026, 11, 16))).toBe(true);
    expect(meseUscito(2026, 12, new Date(2027, 0, 15))).toBe(false);
    expect(meseUscito(2026, 12, new Date(2027, 0, 16))).toBe(true);
  });
  it("si può inserire appena il mese è finito", () => {
    expect(meseFinito(2026, 11, new Date(2026, 10, 30))).toBe(false);
    expect(meseFinito(2026, 11, new Date(2026, 11, 1))).toBe(true);
    expect(meseFinito(2026, 12, new Date(2027, 0, 1))).toBe(true);
  });
  it("chiede solo l'ultimo mese uscito, non quelli saltati prima", () => {
    expect(meseMancante(2026, [{ mese: 8 }, { mese: 9 }], oggi)).toBe(11);
    expect(meseMancante(2026, [{ mese: 11 }], oggi)).toBeNull();
    expect(meseMancante(2025, [{ mese: 11 }], oggi)).toBe(12);
    expect(meseMancante(2025, [{ mese: 12 }], oggi)).toBeNull();
    expect(meseMancante(2027, [], new Date(2027, 0, 20))).toBeNull();
  });
  it("mostra anche gli anni senza coefficienti", () => {
    const r = (anno: number) => ({ anno, mese: 12, coefficiente_pct: 2 });
    expect(anniTfr([r(2023), r(2025)], oggi).map((a) => [a.anno, a.righe.length])).toEqual([[2026, 0], [2025, 1], [2024, 0], [2023, 1]]);
    expect(anniTfr([], oggi, 2025).map((a) => a.anno)).toEqual([2026, 2025]);
  });
});

describe("controllo del numero", () => {
  it("rifiuta vuoto, sotto la parte fissa e fuori scala", () => {
    expect(erroreCoefficiente(null, 9)).toMatch(/percentuale/);
    expect(erroreCoefficiente(1.1, 9)).toMatch(/parte fissa è 1,125000%/);
    expect(erroreCoefficiente(1.125, 9)).toBeNull();
    expect(erroreCoefficiente(4285617, 9)).toMatch(/virgola/);
    expect(erroreCoefficiente(5.135123, 11)).toBeNull();
  });
  it("avvisa di un salto, ma non di un normale calo", () => {
    const righe = [{ mese: 9, coefficiente_pct: 4.285617 }, { mese: 10, coefficiente_pct: 5.234938 }];
    expect(saltoSospetto(5.135123, 11, righe)).toBeNull();
    expect(saltoSospetto(8.1, 11, righe)).toMatch(/ottobre/);
    expect(saltoSospetto(8.1, 11, [])).toBeNull();
    expect(saltoSospetto(4.285617, 1, [])).toMatch(/gennaio/);
    expect(saltoSospetto(0.4, 1, [])).toBeNull();
  });
  it("spiega la stima, e tace quando l'anno è definitivo", () => {
    expect(spiegaStima([{ mese: 9, coefficiente_pct: 4.285617 }])).toBe("set 4,285617 + 0,375 fissa");
    expect(spiegaStima([{ mese: 12, coefficiente_pct: 2.3 }])).toBeNull();
    expect(spiegaStima([])).toBeNull();
  });
});
