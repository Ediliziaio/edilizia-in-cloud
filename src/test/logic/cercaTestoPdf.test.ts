import { describe, expect, it } from "vitest";
import { cercaNelTesto } from "@/lib/pdf/cercaTesto";

describe("ricerca nel testo di un PDF", () => {
  it("trova senza badare a maiuscole e accenti", () => {
    expect(cercaNelTesto([{ testo: "Quantità e quantita" }], "QUANTITÀ")).toEqual([
      { da: { pezzo: 0, pos: 0 }, fino: { pezzo: 0, pos: 8 } },
      { da: { pezzo: 0, pos: 11 }, fino: { pezzo: 0, pos: 19 } },
    ]);
  });
  it("trova una frase spezzata in più pezzi e mandata a capo", () => {
    expect(cercaNelTesto([{ testo: "Stato di ", aCapo: false }, { testo: "avanzamento", aCapo: true }, { testo: "lavori" }], "di avanzamento lavori"))
      .toEqual([{ da: { pezzo: 0, pos: 6 }, fino: { pezzo: 2, pos: 6 } }]);
  });
  it("una ricerca vuota non trova niente", () => expect(cercaNelTesto([{ testo: "abc" }], "  ")).toEqual([]));
});
