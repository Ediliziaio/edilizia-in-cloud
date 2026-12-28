import { describe, expect, it } from "vitest";
import { raggruppaPerArea } from "@/lib/guide/aree";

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
