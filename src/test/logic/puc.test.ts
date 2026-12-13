import { it, expect } from "vitest";
import { matricePuc, puc } from "@/lib/prezzario/puc";
import { parsePrezzarioRegionale } from "@/lib/prezzario/import";
const testo =
  "Prezzario PUC26 - Pag. 1/1\nPR.A001.001   Esempio\nPR.A001.001.001    variante A                €/cad     € 1.275,05";
it("mantiene intestazione, unità e virgola italiana nel parser esistente", () => {
  const m = matricePuc(testo);
  expect(
    parsePrezzarioRegionale(m, { regione: puc.regione }).voci[0],
  ).toMatchObject({
    prezzo: 1275.05,
    descrizione: "Esempio · variante A",
    unita_misura: "cad",
  });
});
it("blocca duplicati e prezzi non riconosciuti", () => {
  expect(() => matricePuc(testo + "\n" + testo)).toThrow();
  expect(() => matricePuc(testo.replace("1.275,05", "n.d."))).toThrow();
});
