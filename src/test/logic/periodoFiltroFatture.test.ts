import { describe, expect, it } from "vitest";
import { annoDelPeriodo, dataFiltroPlausibile, etichettaPeriodo, nelPeriodo } from "@/lib/fatturazione/periodoFiltro";
import { scadeNelPeriodo } from "@/lib/fatturazione/colonneRicevute";
import { sommaRicevute } from "@/lib/fatturazione/mesiRicevute";

describe("periodo dei filtri delle fatture", () => {
  it("non accetta l'anno scritto a metà", () => {
    expect(dataFiltroPlausibile("")).toBe(true);
    expect(dataFiltroPlausibile("2026-01-01")).toBe(true);
    expect(dataFiltroPlausibile("0002-01-01")).toBe(false);
    expect(dataFiltroPlausibile("0202-01-01")).toBe(false);
    expect(dataFiltroPlausibile("2026-02-31")).toBe(false);
  });
  it("il periodo può stare a cavallo di più anni", () => {
    expect(nelPeriodo("2027-03-10", "2026-01-01", "2027-11-30")).toBe(true);
    expect(nelPeriodo("2027-12-01", "2026-01-01", "2027-11-30")).toBe(false);
    expect(nelPeriodo("2025-12-31", "2026-01-01", "")).toBe(false);
    expect(nelPeriodo(null, "2026-01-01", "")).toBe(false);
    expect(annoDelPeriodo("2026-01-01", "2027-11-30")).toBe("all");
    expect(annoDelPeriodo("2026-01-01", "2026-06-30")).toBe("2026");
    expect(annoDelPeriodo("2026-01-01", "")).toBe("all");
    expect(etichettaPeriodo("2026-01-01", "2027-11-30")).toBe("01/01/2026 – 30/11/2027");
    expect(etichettaPeriodo("2026-01-01", "")).toBe("01/01/2026 →");
    expect(etichettaPeriodo("", "2027-11-30")).toBe("→ 30/11/2027");
  });
  it("per scadenza basta una rata nel periodo", () => {
    const piano = [{ scadenza: "2026-12-31" }, { scadenza: "2027-02-28" }];
    expect(scadeNelPeriodo(piano, "2027-01-01", "2027-11-30")).toBe(true);
    expect(scadeNelPeriodo(piano, "2027-03-01", "")).toBe(false);
    expect(scadeNelPeriodo(null, "2026-01-01", "")).toBe(false);
  });
  it("i numeri sono quelli dell'elenco filtrato", () => {
    const fatture = [
      { id: "a", data_fattura: "2026-12-01", stato: "ricevuta", tipo_documento: "TD01", totale_documento: 122, imponibile_totale: 100, iva_totale: 22, piano_pagamento: [{ scadenza: "2026-12-10", importo: 122 }] },
      { id: "b", data_fattura: "2027-01-05", stato: "ricevuta", tipo_documento: "TD01", totale_documento: 244, imponibile_totale: 200, iva_totale: 44, piano_pagamento: [{ scadenza: "2027-02-10", importo: 244 }] },
      { id: "c", data_fattura: "2027-01-06", stato: "rifiutata", tipo_documento: "TD01", totale_documento: 999, imponibile_totale: 999, iva_totale: 0 },
    ];
    const saldi = new Map([["a", { pagato: 22, residuo: 100 }], ["b", { pagato: 0, residuo: 244 }], ["c", { pagato: 0, residuo: 999 }]]);
    const s = sommaRicevute(fatture, saldi, "2026-12-18");
    expect(s.docCount).toBe(2);
    expect(s.totalAmount).toBe(366);
    expect(s.incassato).toBe(22);
    expect(s.daIncassare).toBe(344);
    expect(s.scaduto).toBe(100);
  });
});
