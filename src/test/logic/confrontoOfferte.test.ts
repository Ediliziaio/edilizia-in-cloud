import { describe, expect, it } from "vitest";
import { totaliConfronto } from "@/lib/subappaltatori/confrontoOfferte";

const o = (dittaId: string, quantita: number, prezzo: number) => ({ dittaId, quantita, prezzo });
describe("offerte a parità di perimetro", () => {
  it("caso A: 22 €/m² più 150 fissi perde contro 23 €/m²; chi quota 70 m² è parziale", () => {
    const [a, b, c] = totaliConfronto([[o("A", 100, 22), o("B", 100, 23), o("C", 70, 20)]], ["A", "B", "C"], { A: 150 });
    expect([a.totale, a.differenza, a.completa]).toEqual([2350, 50, true]);
    expect([b.totale, b.differenza]).toEqual([2300, 0]);
    expect([c.totale, c.differenza, c.ridotte, c.completa]).toEqual([1400, null, 1, false]);
  });
  it("una voce senza prezzo non vale zero: il totale è parziale", () => {
    const [a, b] = totaliConfronto([[o("A", 10, 5), o("B", 10, 6)], [o("B", 3, 0.1)]], ["A", "B"]);
    expect([a.mancanti, a.differenza, b.totale, b.differenza]).toEqual([1, null, 60.3, 0]);
  });
  it("nessuna offerta completa: nessuna è «la migliore»", () => {
    expect(totaliConfronto([[o("A", 1, 1)], [o("B", 1, 1)]], ["A", "B"]).map((d) => d.differenza)).toEqual([null, null]);
  });
  it("due offerte della stessa ditta: vale la più completa", () => {
    expect(totaliConfronto([[o("A", 70, 10), o("A", 100, 12)]], ["A"])[0].totale).toBe(1200);
  });
});
