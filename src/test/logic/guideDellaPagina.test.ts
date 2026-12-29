import { describe, expect, it } from "vitest";
import { guideDellaPagina } from "@/components/guide/dellaPagina";

const guide = ["/azienda", "/azienda/orders", "/azienda/orders/:id?tab=sal", "/azienda/documenti"].map(percorso => ({ percorso }));
const trovate = (pagina: string) => guideDellaPagina(guide, pagina).map(g => g.percorso);

describe("le guide della pagina in cui sei", () => {
  it("prima quelle della pagina, poi quelle della sezione", () => {
    expect(trovate("/azienda/orders/abc")).toEqual(["/azienda/orders/:id?tab=sal", "/azienda/orders"]);
    expect(trovate("/azienda/documenti")).toEqual(["/azienda/documenti"]);
  });
  it("la pagina principale non si propone ovunque", () => {
    expect(trovate("/azienda")).toEqual(["/azienda"]);
    expect(trovate("/azienda/sconosciuta")).toEqual([]);
  });
});
