import { describe, expect, it } from "vitest";
import { rigaSoloTesto } from "../../../supabase/functions/_shared/documentoFiscaleVista";

describe("Riga descrittiva nel PDF", () => {
  it("quantità 0 e prezzo 0: solo la frase", () => {
    expect(rigaSoloTesto({ descrizione: "Lavori del primo piano", quantita: 0, prezzo_unitario: 0, unita_misura: "pz", aliquota_iva: "22" })).toBe(true);
  });
  it("una riga con quantità, con prezzo o col prezzo da definire resta intera", () => {
    expect(rigaSoloTesto({ quantita: 1, prezzo_unitario: 0 })).toBe(false);
    expect(rigaSoloTesto({ quantita: 0, prezzo_unitario: 10 })).toBe(false);
    expect(rigaSoloTesto({ quantita: 0, prezzo_unitario: 0, prezzo_da_definire: true })).toBe(false);
  });
});
