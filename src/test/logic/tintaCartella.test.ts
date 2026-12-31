import { expect, it } from "vitest";
import { tintaCartella } from "@/lib/documenti/tintaCartella";

it("il colore della cartella segue l'argomento e non cambia mai per lo stesso nome", () => {
  expect(["Contratti", "Fatture e pagamenti", "Foto cantiere", "Pratiche edilizie", "Certificazioni e garanzie", "Sicurezza"].map(tintaCartella))
    .toEqual(["blu", "oro", "cielo", "acqua", "verde", "verde"]);
  expect(tintaCartella("Varie Rossi")).toBe(tintaCartella("Varie Rossi"));
});
