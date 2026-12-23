import { describe, expect, it } from "vitest";
import { leggiMostraSe, leggiScelte, limitiNumero, operatorePer, rigaDiPartenza, scriviMostraSe, segnapostoSconosciuti } from "@/lib/surveys/editorModello";
import type { ElementTypeDefinition, FieldDefinition } from "@/types/surveys";

const tipo = {
  key: "infisso", label: "Infisso", label_plural: "Infissi", required_photos: [],
  sections: [{ key: "s", label: "S", fields: [
    { key: "tipologia", label: "T", type: "select", options: [] },
    { key: "larghezza_foro", label: "L", type: "dimension", unit: "cm" },
    { key: "altezza_foro", label: "H", type: "dimension", unit: "cm" },
  ] }],
} as unknown as ElementTypeDefinition;

describe("editor dei modelli", () => {
  it("la condizione semplice si legge e si riscrive uguale; quelle complesse si lasciano stare", () => {
    const f = { key: "lati", label: "L", type: "multiselect", show_if: { field: "complementi", operator: "contains", value: "tapparella" } } as FieldDefinition;
    const m = leggiMostraSe(f);
    expect(m).toEqual({ campo: "complementi", operatore: "contains", valore: "tapparella" });
    expect(scriviMostraSe(m as never)).toEqual(f.show_if);
    expect(leggiMostraSe({ ...f, show_if: { field: "x", operator: "in", value: ["a", "b"] } })).toBe("complessa");
    expect(leggiMostraSe({ ...f, show_if: [{ field: "x", operator: "truthy" }] })).toBe("complessa");
    expect(scriviMostraSe({ campo: "x", operatore: "eq", valore: "" })).toBeUndefined();
    expect(scriviMostraSe({ campo: "bagno", operatore: "truthy", valore: "" })).toEqual({ field: "bagno", operator: "truthy" });
  });
  it("l'operatore segue il campo che comanda", () => {
    expect(operatorePer({ key: "a", label: "a", type: "boolean" })).toBe("truthy");
    expect(operatorePer({ key: "a", label: "a", type: "multiselect" })).toBe("contains");
    expect(operatorePer({ key: "a", label: "a", type: "select" })).toBe("eq");
  });
  it("minimo e massimo: vuoti, virgola italiana, massimo sotto il minimo", () => {
    expect(limitiNumero("", "")).toEqual({ min: undefined, max: undefined });
    expect(limitiNumero("10", "2,5")).toEqual({ errore: "Il massimo è sotto il minimo" });
    expect(limitiNumero("0,5", "300")).toEqual({ min: 0.5, max: 300 });
    expect(limitiNumero("abc", "")).toEqual({ errore: "Scrivi un numero" });
  });
  it("riga del preventivo: proposta di partenza e segnaposto che non esistono", () => {
    expect(rigaDiPartenza(tipo).description_template).toBe("Infisso {tipologia} {larghezza_foro}x{altezza_foro} cm");
    expect(segnapostoSconosciuti("Infisso {tipologia} {colore} {larghezza_foro}", tipo)).toEqual(["colore"]);
  });
});

describe("leggiScelte", () => {
  const partenza = [{ value: "pvc", label: "PVC", estimate_code: "A1" }, { value: "legno", label: "Legno" }];
  it("stesso nome = stessa scelta, anche spostata", () => {
    expect(leggiScelte("Legno\nPVC", partenza)).toEqual([partenza[1], partenza[0]]);
  });
  it("un nome corretto al suo posto tiene il codice e il resto", () => {
    expect(leggiScelte("PVC bianco\nLegno", partenza)).toEqual([{ value: "pvc", label: "PVC bianco", estimate_code: "A1" }, partenza[1]]);
  });
  it("cancellare una riga e correggerne un'altra non scambia i codici", () => {
    expect(leggiScelte("Legno chiaro", partenza).map((o) => o.value)).toEqual(["legno_chiaro"]);
  });
  it("sostituire una scelta con tutt'altro dà un codice nuovo", () => {
    expect(leggiScelte("Alluminio\nLegno", partenza)).toEqual([{ value: "alluminio", label: "Alluminio" }, partenza[1]]);
  });
  it("un nome che contiene «|» resta la stessa scelta", () => {
    const conBarra = [{ value: "x", label: "A | B" }, { value: "y", label: "C" }];
    expect(leggiScelte("A | B\nC2", conBarra)).toEqual([conBarra[0], { value: "y", label: "C2" }]);
  });
  it("una riga aggiunta in cima è nuova e non ruba il codice a nessuno", () => {
    expect(leggiScelte("Acciaio\nPVC\nLegno", partenza).map((o) => o.value)).toEqual(["acciaio", "pvc", "legno"]);
  });
  it("due nomi uguali o già presi hanno codici diversi", () => {
    expect(leggiScelte("Blu\nBlu", []).map((o) => o.value)).toEqual(["blu", "blu_2"]);
  });
  it("«codice|nome» continua a valere", () => {
    expect(leggiScelte("allu|Alluminio", partenza)).toEqual([{ value: "allu", label: "Alluminio" }]);
  });
});
