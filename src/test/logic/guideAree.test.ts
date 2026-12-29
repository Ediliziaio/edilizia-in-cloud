import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { raggruppaPerArea } from "@/lib/guide/aree";
import { guideDiTuttiIGiorni } from "@/lib/guide/categorie";

describe("guide ordinate come il menu", () => {
  it("mette ogni guida nell'area e nella pagina del suo percorso", () => {
    const aree = raggruppaPerArea([
      { percorso: "/azienda/impostazioni/persone" },
      { percorso: "/azienda/ordini/nuovo" },
      { percorso: "/azienda/pagina-che-non-esiste" },
    ]);
    expect(aree.map(a => a.titolo).slice(-2)).toEqual(["Impostazioni", "Altro"]);
    expect(aree[0].pagine[0].url).toBe("/azienda/ordini");
    expect(aree.reduce((n, a) => n + a.totale, 0)).toBe(3);
  });
});

describe("lavori di tutti i giorni", () => {
  it("ogni guida operativa pubblicata ha il suo argomento", () => {
    const { guide } = JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as { guide: { id: string }[] };
    const operative = guide.filter(g => !/^\d+$/.test(g.id));
    expect(guideDiTuttiIGiorni(operative).reduce((n, c) => n + c.guide.length, 0)).toBe(operative.length);
  });
});

it("il prezzo del subappaltatore nel computo sta con i preventivi, non con le fatture", () => {
  const corsi = guideDiTuttiIGiorni([{ id: "costi-computo-prezzo-subappaltatore" }, { id: "costi-fissi-ricorrenti" }]);
  expect(corsi.map(c => [c.id, c.guide.map(g => g.id)])).toEqual([
    ["clienti", ["costi-computo-prezzo-subappaltatore"]],
    ["fatture", ["costi-fissi-ricorrenti"]],
  ]);
});
