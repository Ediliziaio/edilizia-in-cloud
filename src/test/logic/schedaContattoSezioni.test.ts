import { describe, expect, it } from "vitest";
import { campiPerSezione } from "@/lib/custom-fields/schedaContatto";

const campo = (id: string, name: string, anagrafica: object = {}, extra: object = {}) => ({ id, name, field_type: "text", anagrafica, ...extra });
const divide = (campi: ReturnType<typeof campo>[], valori: Record<string, string> = {}, base: Record<string, unknown> = {}) => {
  const s = campiPerSezione(campi, (id) => valori[id] ?? "", base);
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.map((c) => c.id)]));
};

describe("campi personalizzati nella scheda contatto", () => {
  it("ognuno nella sezione scelta e nell'ordine ricevuto; senza scelta resta dov'era", () => {
    expect(divide([campo("b", "Bilanci", { sezione: "contatto" }), campo("a", "Data", { sezione: "contatto" }),
      campo("m", "MQ2", { sezione: "generali" }), campo("n", "Note", { sezione: "aggiuntive" }), campo("x", "Zona"), campo("y", "Vecchio", { sezione: "boh" })]))
      .toEqual({ contatto: ["b", "a"], generali: ["m"], aggiuntive: ["n"], altri: ["x", "y"] });
  });

  it("la copia di un campo già in scheda sparisce solo se è vuota o uguale", () => {
    const provincia = [campo("p", "Provincia")];
    expect(divide(provincia, { p: "na" }, { Provincia: "NA" }).altri).toEqual([]);
    expect(divide(provincia, {}, { Provincia: "NA" }).altri).toEqual([]);
    expect(divide(provincia, { p: "Salerno" }, { Provincia: "NA" }).altri).toEqual(["p"]);
    expect(divide([campo("p", "Provincia", {}, { is_required: true })], {}, { Provincia: "NA" }).altri).toEqual(["p"]);
  });

  it("la domanda che dipende da un'altra compare con la risposta giusta, e mai sparisce se ha già un valore", () => {
    const campi = [campo("i", "Immobile"), campo("a", "Autorizzazione", { mostraSe: { campo: "i", contiene: "affitto" } })];
    expect(divide(campi).altri).toEqual(["i"]);
    expect(divide(campi, { i: "Proprietà" }).altri).toEqual(["i"]);
    expect(divide(campi, { i: "In Affitto" }).altri).toEqual(["i", "a"]);
    expect(divide(campi, { i: "Proprietà", a: "sì" }).altri).toEqual(["i", "a"]);
    expect(divide([campi[1]]).altri).toEqual(["a"]);
  });
});
