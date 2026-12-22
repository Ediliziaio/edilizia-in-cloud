import { expect, it } from "vitest";
import { leggiPagine, verificaSal } from "./righeSal";

const sal = { righe_contate: 2, totale: 150.3, ritenuta: 7.52, netto: 142.78 };
const righe = [
  { id: "a", importo: 100.1 },
  { id: "b", importo: 50.2 },
];

it("prosegue anche se il server restituisce meno di 500 righe", async () => {
  const lette = await leggiPagine(async (da) => ({ data: righe.slice(da, da + 1), count: 2, error: null }));
  expect(lette).toEqual(righe);
  expect(() => verificaSal(sal, lette)).not.toThrow();
});
it("rifiuta pagine vuote premature, sovrapposte o con conteggio cambiato", async () => {
  const pagine: Array<(da: number) => { data: typeof righe; count: number; error: null }> = [
    () => ({ data: [], count: 2, error: null }),
    () => ({ data: [righe[0]], count: 2, error: null }),
    (da: number) => ({ data: [righe[da]], count: 2 + da, error: null }),
  ];
  for (const pagina of pagine) {
    await expect(leggiPagine(async (da) => pagina(da))).rejects.toThrow();
  }
});
it("blocca stampa e proposta parziali o con scarto anche di un centesimo", () => {
  expect(() => verificaSal(sal, righe.slice(0, 1))).toThrow();
  expect(() => verificaSal({ ...sal, netto: 142.79 }, righe)).toThrow();
  expect(() => verificaSal({ ...sal, totale: 150.31, netto: 142.79 }, righe)).toThrow();
});

it.each([499, 500, 501, 1001, 5001, 10000])("legge fino alla sentinella su %i righe", async (n) => {
  const origine = Array.from({ length: n }, (_, i) => ({ id: String(i), importo: i === n - 1 ? 99 : 1 }));
  const dati = await leggiPagine(async (da, a) => ({ data: origine.slice(da, a + 1), count: n, error: null }));
  expect(dati).toEqual(origine);
  verificaSal({ righe_contate: n, totale: n + 98, netto: n + 98, ritenuta: 0 }, dati);
});

it("usa la trattenuta congelata sul SAL anche se il contratto è cambiato", async () => {
  const { prefillFatturaDaRendiconto } = await import("./fattura");
  const fattura = prefillFatturaDaRendiconto({
    numero: 1,
    periodoDal: "2026-12-01",
    periodoAl: "2026-12-31",
    committente: {},
    regimeIva: "ordinaria",
    cantieri: [{ orderId: "A", codice: "A", descrizione: "Nord", etichetta: "A", righe: [], totale: 150.3 }],
    ritenutaPct: 5,
    trattenutaSal: 0,
  });
  expect(fattura.imponibile_totale).toBe(150.3);
  expect(fattura.totale_da_pagare).toBe(183.37);
});
