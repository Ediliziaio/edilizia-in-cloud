import { describe, expect, it } from "vitest";
import { abbinaArticoliArrivo, proponiQuantitaEstratte } from "@/lib/orders/proposteArrivoOda";

const righe = [
  { id: "a", sku: "CEM", description: "Cemento" },
  { id: "b", sku: "ISO", description: "Pannello" },
];
const residuo = { a: 10, b: 5 };

describe("proposte di ricezione OdA", () => {
  it("con OCR non propone il residuo delle righe non lette", () => {
    expect(proponiQuantitaEstratte(righe, residuo, [{ code: "CEM", quantity: 3 }])).toEqual({ quantita: { a: "3", b: "0" }, abbinate: 1 });
  });
  it("lascia da verificare quantità eccedenti, righe duplicate e abbinamenti ambigui", () => {
    expect(proponiQuantitaEstratte(righe, residuo, [{ code: "CEM", quantity: 11 }]).quantita.a).toBe("0");
    expect(proponiQuantitaEstratte(righe, residuo, [{ code: "CEM", quantity: 2 }, { code: "CEM", quantity: 3 }]).quantita.a).toBe("0");
    expect(proponiQuantitaEstratte([...righe, { ...righe[0], id: "c" }], residuo, [{ code: "CEM", quantity: 2 }]).abbinate).toBe(0);
  });
  it("non abbina un codice diverso solo perché la descrizione somiglia", () => {
    expect(proponiQuantitaEstratte(righe, residuo, [{ code: "ALTRO", description: "Cemento", quantity: 2 }]).quantita.a).toBe("0");
  });
  it("accetta solo una corrispondenza univoca nel deposito già filtrato", () => {
    const stock = { id: "1", internal_code: "CEM", barcode: "CEM", name: "Cemento" };
    expect(abbinaArticoliArrivo(righe, [stock]).a.id).toBe("1");
    expect(abbinaArticoliArrivo(righe, [stock, { ...stock, id: "2" }]).a).toBeUndefined();
    expect(abbinaArticoliArrivo(righe, [{ ...stock, internal_code: "ALTRO", barcode: null }]).a).toBeUndefined();
  });
});
