import { describe, it, expect } from "vitest";
import { calcPrezzoVoce, voceHaCosti } from "@/lib/preventivi/calcoliComputo";

/**
 * Il prezzo di una voce del listino lavorazioni (18/12/2026): dai costi se ci sono, altrimenti quello
 * scritto a mano, che l'editor ora lascia modificare. Un costo mai indicato (null) vale come zero.
 */
describe("prezzo della voce di listino", () => {
  it("con i costi il prezzo è costi × (1 + ricarico), qualunque prezzo a mano arrivi", () => {
    expect(calcPrezzoVoce({ costo_materiali: 0, costo_manodopera: 400, ricarico_pct: 50, prezzo_unitario: 999 })).toBeCloseTo(600, 9);
    expect(calcPrezzoVoce({ costo_materiali: 100, costo_manodopera: null, ricarico_pct: 0, prezzo_unitario: 0 })).toBe(100);
  });

  it("senza costi tiene il prezzo scritto a mano, anche con i costi null", () => {
    expect(calcPrezzoVoce({ costo_materiali: null, costo_manodopera: null, ricarico_pct: 0, prezzo_unitario: 157.5 })).toBe(157.5);
    expect(calcPrezzoVoce({ costo_materiali: 0, costo_manodopera: 0, ricarico_pct: 30, prezzo_unitario: 42 })).toBe(42);
  });

  it("senza costi e senza prezzo a mano resta a zero", () => {
    expect(calcPrezzoVoce({ costo_materiali: null, costo_manodopera: null, ricarico_pct: 0 })).toBe(0);
    expect(calcPrezzoVoce({ costo_materiali: null, costo_manodopera: null, ricarico_pct: 0, prezzo_unitario: -5 })).toBe(0);
  });

  it("voceHaCosti: null e costi negativi non contano come costi", () => {
    expect(voceHaCosti({ costo_materiali: null, costo_manodopera: null })).toBe(false);
    expect(voceHaCosti({ costo_materiali: -10, costo_manodopera: 0 })).toBe(false);
    expect(voceHaCosti({ costo_materiali: 0, costo_manodopera: 0.01 })).toBe(true);
  });
});
