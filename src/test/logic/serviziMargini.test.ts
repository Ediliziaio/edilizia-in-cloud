import { describe, it, expect } from "vitest";
import {
  saldo,
  centesimi,
  type Movimento,
} from "../../modules/servizi/calcoloMargini";
const m = (
  tipo: Movimento["tipo"],
  importo: number,
  pratica = "a",
): Movimento => ({
  tipo,
  importo,
  pratica,
  servizio: "enea",
  voce: "Infissi",
  titolo: "ENEA",
  partner: "Pratica Rapida",
  giorno: "2026-12-31",
  id: "x",
});
describe("Movimenti servizi", () => {
  it("mantiene nullo il margine ENEA a parità di importo", () =>
    expect(saldo([m("Incasso", 6000), m("Costo", 6000)])).toMatchObject({
      margine: 0,
      percentuale: 0,
    }));
  it("sottrae rimborsi e rettifica i costi", () =>
    expect(
      saldo([
        m("Incasso", 12000),
        m("Rimborso", 2000),
        m("Costo", 8000),
        m("Storno costo", 1000),
      ]),
    ).toMatchObject({
      ricavi: 10000,
      costi: 7000,
      margine: 3000,
      percentuale: 0.3,
    }));
  it("distingue costo mancante da zero", () =>
    expect(saldo([m("Incasso", 400), m("Costo", 0, "b")])).toMatchObject({
      mancanti: 1,
      percentuale: null,
    }));
  it("preserva perdite senza incasso", () =>
    expect(saldo([m("Costo", 120)])).toMatchObject({
      margine: -120,
      percentuale: null,
    }));
  it("gestisce incassi parziali e costo zero", () =>
    expect(
      saldo([m("Incasso", 30), m("Incasso", 10), m("Costo", 0)]),
    ).toMatchObject({ margine: 40, percentuale: 1 }));
  it("interpreta solo importi decimali non negativi", () =>
    expect(
      ["1,04", "0.1", "1.999", "-1", "1e3", "", "0"].map(centesimi),
    ).toEqual([104, 10, null, null, null, null, 0]));
});
