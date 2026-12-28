import { describe, expect, it } from "vitest";
import { righeTrasportoDdt } from "../../../shared/ddtTrasportoStampa";

const vettore = { tipo: "terzo", ragione_sociale: "Trasporti Prova", vat_number: "01234567890", address: "Via Roma 1, Milano", conducente_nome: "Mario Bianchi", targa_mezzo: "AB123CD", patente: "XY999", conducente_telefono: "+39 000" };

describe("bolla: i dati del vettore nell'anteprima e nella stampa", () => {
  it.each(["terzo", "subappaltatore"])("%s: escono nome, P.IVA, indirizzo, conducente e targa", (tipo) => {
    const righe = righeTrasportoDdt({ ddt_vettore: { ...vettore, tipo } });
    expect(righe).toEqual(expect.arrayContaining(["Vettore: Trasporti Prova", "P.IVA vettore: 01234567890", "Indirizzo vettore: Via Roma 1, Milano", "Conducente: Mario Bianchi", "Targa: AB123CD"]));
    expect(righe.join(" ")).not.toMatch(/XY999|\+39 000/);
  });
  it("i campi vuoti non lasciano righe", () => {
    const righe = righeTrasportoDdt({ ddt_vettore: { tipo: "terzo", ragione_sociale: "Trasporti Prova", conducente_nome: " ", targa_mezzo: null } });
    expect(righe.some((r) => /P\.IVA|Indirizzo|Conducente|Targa/.test(r))).toBe(false);
  });
  it("col mittente i dati rimasti da una scelta precedente non escono", () => {
    expect(righeTrasportoDdt({ ddt_vettore: { ...vettore, tipo: "mittente" } }).join(" ")).not.toMatch(/AB123CD|Mario/);
  });
});
