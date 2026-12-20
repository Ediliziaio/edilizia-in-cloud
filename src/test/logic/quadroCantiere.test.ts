import { describe, expect, it } from "vitest";
import { righeContratti, scenario, sintesi } from "@/lib/subappaltatori/quadroCantiere";
import type { DatiConfronto } from "@/lib/subappaltatori/confrontoCommessa";
describe("Conto economico · sintesi", () => {
  const d: DatiConfronto = {
    contratto: { importo_contrattuale: 18000, elenco_lavori: null },
    sal: [
      {
        id: "s",
        stato: "verificato",
        importo_lordo: 5400,
        importo_netto: 5400,
        ritenuta_importo: 0,
        pagato_registrato: 2000,
      },
    ],
    fatture: [{ id: "f", imponibile_totale: 4000, sal_subappaltatore_id: "s" }],
    ritenute: [],
    varianti: [],
    quadri: [],
    misure: [],
    storico: [],
  };
  it("distingue SAL, fattura, pagamento e budget assente", () => {
    expect(sintesi("a", "A", d)).toMatchObject({
      contratto: 18000,
      approvato: 5400,
      fatturato: 4000,
      pagato: 2000,
      delta: null,
    });
  });
  it("espone SAL e residuo del contratto, senza sommare fatture e pagamenti", () => {
    const lotto = sintesi("a", "A", d);
    const [prima, seconda] = righeContratti([lotto, {
      ...lotto, id: "b", nome: "B", budget: 17000, approvato: 18300.01,
    }]);
    expect(prima.valori).toEqual({ budget: 17000, consuntivo: 18300.01, aFinire: 0, finale: 18300.01, delta: 1300.01 });
    expect(seconda.valori).toEqual({ budget: null, consuntivo: 5400, aFinire: 12600, finale: 18000, delta: null });
  });
  it("usa la versione più recente anche se il budget è zero", () => {
    const r = {
      versione: 1,
      budget: 16000,
      offerta: 15000,
      motivo: "A",
      inserito_il: "",
    };
    expect(
      sintesi("a", "A", {
        ...d,
        storico: [r, { ...r, versione: 2, budget: 0 }, r],
      }).delta,
    ).toBe(18000);
  });
  it("non mostra importi parziali come completi", () =>
    expect(
      sintesi("a", "A", { ...d, fatture: [{ imponibile_totale: null }] })
        .fatturato,
    ).toBeNull());
  it("non somma duplicati", () =>
    expect(
      sintesi("a", "A", {
        ...d,
        sal: [...d.sal, ...d.sal],
        fatture: [...d.fatture, ...d.fatture],
      }),
    ).toMatchObject({ approvato: 5400, fatturato: 4000 }));
  it("separa la struttura e il margine", () =>
    expect(scenario(1000, 42, 25, 5, 2, 1000)).toMatchObject({
      ricavi: 42000,
      costi: 32000,
      margine: 10000,
      netto: 9000,
    }));
  it("gestisce vendita zero e perdita", () =>
    expect(scenario(1, 0, 20, 1, 3, 7)).toMatchObject({
      pct: null,
      margine: -24,
      netto: -31,
    }));
  it("rifiuta dati incompleti", () =>
    expect(scenario(1, 10, NaN, 0, 0, 0)).toBeNull());
});
