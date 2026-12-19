import { expect, it } from "vitest";
import { ciclo } from "../../../scripts/immobiliare/ciclo";
import { riepilogoVendite } from "@/lib/orders/generali/unitaConti";

it("riconcilia quattro unità, due DDT e fatture, mutuo, capitale e distribuzioni", () => {
  const r = ciclo("Base");
  expect(riepilogoVendite(r.iniziale)).toMatchObject({
    venduto: 402000,
    incassato: 208200,
    daIncassare: 193800,
  });
  expect(r.vendite).toMatchObject({
    venduto: 812000,
    incassato: 812000,
    daIncassare: 0,
  });
  expect(r.parziale.residuoOrdine).toBe(130000);
  expect(r.completo).toMatchObject({
    fatturato: 260000,
    maturato: 260000,
    residuoOrdine: 0,
    avvisi: [],
  });
  expect(r.piano.confronto.totali.costi.reale).toBe(512000);
  expect(r.investitori.costoDebito.interessi.adOggi).toBe(12000);
  expect(r.investitori.utile.stima).toBe(300000);
  expect(r.investitori.totali).toMatchObject({ dentro: 0, spettaAFine: 0 });
  expect(r.investitori.avvisi).toEqual([]);
  expect(
    r.movimenti.filter((m) => m.tipo === "distribuzione").map((m) => m.importo),
  ).toEqual([225000, 75000]);
  expect(r.chiusa).toBe(true);
  expect(r.saldo).toBe(0);
  expect(r.picco).toBe(0);
});
it("rileva la necessità di liquidità prima degli incassi anche se il risultato resta positivo", () => {
  const r = ciclo("Lavori +10%");
  expect(r.picco).toBe(26000);
  expect(r.mesi.find((m) => m.saldo < 0)?.mese).toBe("2025-07");
  expect(r.investitori.utile.stima).toBe(274000);
});
it("separa la vendita rinviata dal credito e sospende le distribuzioni", () => {
  const inAttesa = ciclo("Saldo A3 in ritardo");
  const invenduta = ciclo("Vendita A3 rinviata");
  expect(inAttesa.vendite.daIncassare).toBe(225000);
  expect(invenduta.vendite.daIncassare).toBe(0);
  expect(inAttesa.piano.confronto.totali.margine.reale).toBe(300000);
  expect(invenduta.piano.confronto.totali.margine.reale).toBe(75000);
  for (const r of [inAttesa, invenduta]) {
    expect(r.chiusa).toBe(false);
    expect(r.movimenti.some((m) => m.tipo === "distribuzione")).toBe(false);
    expect(r.saldo).toBe(275000);
    expect(r.investitori.totali.dentro).toBe(200000);
  }
});
