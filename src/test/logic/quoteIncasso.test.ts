import { describe, expect, it } from "vitest";
import { leggiCentesimiIncasso, verificaQuoteIncasso } from "@/lib/fatturazione/quoteIncasso";

const commesse = [
  { ordine_id: "a", nome: "Prima", totale: 60, incassato: 10 },
  { ordine_id: "b", nome: "Seconda", totale: 40, incassato: 0 },
];

describe("ripartizione esplicita dell'incasso", () => {
  it("accetta le quote scelte dall'utente, espresse in centesimi", () => {
    expect(verificaQuoteIncasso(commesse, { a: "20,50", b: "9.50" }, 3000)).toEqual({
      quote: [{ ordine_id: "a", centesimi: 2050 }, { ordine_id: "b", centesimi: 950 }],
      assegnato: 3000,
      valido: true,
    });
  });

  it("blocca quote superiori al residuo, totali diversi e commesse duplicate", () => {
    expect(verificaQuoteIncasso(commesse, { a: "50,01" }, 5001).valido).toBe(false);
    expect(verificaQuoteIncasso(commesse, { a: "20" }, 3000).valido).toBe(false);
    expect(verificaQuoteIncasso([...commesse, commesse[0]], { a: "20" }, 2000).valido).toBe(false);
    expect(verificaQuoteIncasso(commesse, { a: "20", rimossa: "5" }, 2000).valido).toBe(false);
  });

  it("con una commessa sola l'incasso è tutto suo, senza riscriverlo, e non oltre il residuo", () => {
    const una = [{ ordine_id: "a", nome: "Prima", totale: 400, incassato: 100 }];
    expect(verificaQuoteIncasso(una, {}, 30000)).toEqual({ quote: [{ ordine_id: "a", centesimi: 30000 }], valido: true, assegnato: 30000 });
    expect(verificaQuoteIncasso(una, {}, 10000).valido).toBe(true);
    expect(verificaQuoteIncasso(una, {}, 30001).valido).toBe(false);
    expect(verificaQuoteIncasso(una, {}, 0).valido).toBe(false);
  });

  it("non arrotonda frazioni di centesimo e rifiuta input non validi", () => {
    expect(leggiCentesimiIncasso("0,01")).toBe(1);
    expect(leggiCentesimiIncasso("0,001")).toBeNull();
    expect(leggiCentesimiIncasso("-1")).toBeNull();
    expect(leggiCentesimiIncasso("999999999999999999999")).toBeNull();
  });
});
