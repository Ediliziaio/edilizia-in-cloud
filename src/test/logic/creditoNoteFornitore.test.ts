import { describe, expect, it } from "vitest";
import { creditoNoteNonUsato, statoFatture, type FatturaFornitore } from "@/lib/fornitori/estrattoConto";

const doc = (id: string, tipo_documento: string, totale: number) =>
  ({ id, numero_fattura: id, data_fattura: "2026-12-01", tipo_documento, totale_documento: totale, netto_a_pagare: null, stato: null, company_cost_id: null }) as FatturaFornitore;
const righe = statoFatture([doc("f", "TD01", 12410.7), doc("n", "TD04", 5467.77)], [], "2026-12-28");

describe("note di credito non usate del fornitore (difetto 104)", () => {
  it("una nota aperta vale tutta", () => expect(creditoNoteNonUsato(righe, [])).toBe(5467.77));
  it("la parte già tolta dalle rate non si toglie due volte", () => {
    expect(creditoNoteNonUsato(righe, [{ nota_id: "n", importo: 5467.77, credito_residuo: 0 }])).toBe(0);
    expect(creditoNoteNonUsato(righe, [{ nota_id: "n", importo: 5000, credito_residuo: 200 }])).toBe(667.77);
  });
});
