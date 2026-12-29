import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDE_DELLE_SCHEDE, guideDellaPagina } from "@/components/guide/dellaPagina";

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

it("la scheda aperta porta avanti le sue guide, senza togliere le altre", () => {
  const elenco = [{ id: "a", percorso: "/azienda/ordini?tab=acquisto" }, { id: "b", percorso: "/azienda/ordini?tab=ddt" }, { id: "c", percorso: "/azienda/ordini" }];
  expect(guideDellaPagina(elenco, "/azienda/ordini?tab=ddt").map(g => g.id)).toEqual(["b", "c", "a"]);
});
it("dentro una commessa cambia con la vista aperta", () => {
  const elenco = ["comm-nuova", "comm-sal", "comm-variante", "comm-fasi"].map(id => ({ id, percorso: "/azienda/ordini" }));
  const prima = (indirizzo: string) => guideDellaPagina(elenco, indirizzo)[0].id;
  expect(prima("/azienda/ordini/123?tab=finanza&vista_economia=sal")).toBe("comm-sal");
  expect(prima("/azienda/ordini/123?tab=finanza&vista_economia=varianti")).toBe("comm-variante");
  expect(prima("/azienda/ordini/123?tab=cantiere")).toBe("comm-fasi");
});
it("le guide indicate per le schede della commessa esistono e sono pubblicate", () => {
  const online = new Set((JSON.parse(readFileSync("public/guide/indice.json", "utf8")) as { guide: { id: string }[] }).guide.map(g => g.id));
  expect(GUIDE_DELLE_SCHEDE.filter(id => !online.has(id))).toEqual([]);
});
