// La riga di una giacenza e il totale «Valore inventario» dicono lo stesso numero: un prezzo provvisorio (dall'ordine,
// in attesa della fattura) conta nel totale, quindi la riga non può dire «Da valorizzare».
import { describe, expect, it } from "vitest";
import { valoreGiacenza } from "@/lib/magazzino/valoreGiacenza";

describe("valore di una giacenza", () => {
  it("prezzo provvisorio: ha un valore, e lo dice", () => {
    expect(valoreGiacenza({ unit_cost: 6.4, quantity: 28, prezzo_da_definire: true })).toEqual({ costo: 6.4, valore: 179.2, provvisorio: true });
  });
  it("prezzo deciso", () => {
    expect(valoreGiacenza({ unit_cost: 23.5, quantity: 12.5, prezzo_da_definire: false })).toEqual({ costo: 23.5, valore: 293.75, provvisorio: false });
  });
  it("senza costo è «da valorizzare»: non è uno zero verificato", () => {
    expect(valoreGiacenza({ unit_cost: 0, quantity: 450, prezzo_da_definire: true })).toEqual({ costo: null, valore: null, provvisorio: false });
    expect(valoreGiacenza({ unit_cost: null, quantity: 1, prezzo_da_definire: true }).valore).toBeNull();
  });
  it("arrotonda al centesimo", () => {
    expect(valoreGiacenza({ unit_cost: 0.1, quantity: 3 }).valore).toBe(0.3);
  });
});
