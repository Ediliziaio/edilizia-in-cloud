import { it, expect } from "vitest";
import {
  classificaPose,
  valutaPosa,
} from "@/components/fotovoltaico/tetto/valutaPose";
import { propostePosa } from "@/components/fotovoltaico/tetto/propostePosa";
import { posaCasaReale } from "../../../dev/fotovoltaico-locale/casaTettoReale";
const stima = {
  kwp: 2.25,
  produzione: 2000,
  totale: 5000,
  consumo: 3500,
  costo: 0.32,
};
const ps = propostePosa(posaCasaReale, "faccia-22", 5);
const opzioni = [
  { proposta: ps[0], stima },
  { proposta: ps[2], stima: { ...stima, produzione: 1800, totale: 4000 } },
];
it("distingue energia e risparmio per euro investito", () => {
  expect(classificaPose(opzioni, 55, "energia").righe[0].moduli).toBe(5);
  expect(classificaPose(opzioni, 55, "rendimento").righe[0].moduli).toBe(4);
});
it("limita il risparmio ai consumi effettivi", () => {
  expect(valutaPosa({ ...stima, consumo: 1000 }, 100).risparmio).toBe(320);
  expect(valutaPosa(stima, 0).risparmio).toBe(0);
});
it("prezzi e produzioni mancanti non diventano zero", () => {
  expect(valutaPosa({ ...stima, totale: 0 }, 60).rendimento).toBeNull();
  expect(
    classificaPose(
      [{ proposta: ps[0], stima: { ...stima, produzione: null } }],
      55,
      "risparmio",
    ).criterio,
  ).toBe("moduli");
  expect(
    classificaPose(
      [{ proposta: ps[0], stima: { ...stima, costo: null } }],
      55,
      "risparmio",
    ).criterio,
  ).toBe("energia");
});
