import { describe, expect, it } from "vitest";
import { breadcrumbFor } from "@/hooks/useBreadcrumb";
import { disponiPannelli, PANNELLI, type DefPannello } from "@/lib/cruscotto/pannelli";
import { nelCruscotto } from "@/lib/cruscotto/schede";

const p = (id: string, altro: Partial<DefPannello> = {}): DefPannello => ({ id, nome: id, ...altro });
const ids = (elenco: readonly DefPannello[]) => elenco.map((x) => x.id);

describe("riquadri delle dashboard: come si dispongono", () => {
  it("due riquadri che si adattano stanno alla pari, gli altri in due colonne indipendenti", () => {
    const bande = disponiPannelli([p("a", { stira: true }), p("b", { stira: true }), p("c"), p("d"), p("e")]);
    expect(bande.map((b) => [b.tipo, ids(b.sinistra), ids(b.destra)])).toEqual([
      ["pari", ["a"], ["b"]],
      ["colonne", ["c"], ["d"]],
      ["largo", ["e"], []],
    ]);
  });

  it("accanto a un riquadro alto ne stanno due, uno sotto l'altro", () => {
    const bande = disponiPannelli([p("coda", { alto: true }), p("a"), p("b"), p("c"), p("d")]);
    expect(bande.map((b) => [b.tipo, ids(b.sinistra), ids(b.destra)])).toEqual([["colonne", ["coda", "c"], ["a", "b", "d"]]]);
  });

  it("l'ultimo rimasto spaiato prende la riga: sotto gli altri lascerebbe un vuoto a fianco", () => {
    const bande = disponiPannelli([p("coda", { alto: true }), p("a"), p("b"), p("c"), p("tabella", { largo: true }), p("d"), p("e", { alto: true }), p("f")]);
    expect(bande.map((b) => [b.tipo, ids(b.sinistra), ids(b.destra)])).toEqual([
      ["colonne", ["coda"], ["a", "b"]],
      ["largo", ["c"], []],
      ["largo", ["tabella"], []],
      ["colonne", ["d", "f"], ["e"]],
    ]);
  });

  it("un riquadro largo prende la riga intera e spezza le colonne", () => {
    const bande = disponiPannelli([p("a"), p("b"), p("largo", { largo: true }), p("c")]);
    expect(bande.map((b) => [b.tipo, ids(b.sinistra), ids(b.destra)])).toEqual([
      ["colonne", ["a"], ["b"]],
      ["largo", ["largo"], []],
      ["colonne", ["c"], []],
    ]);
  });
});

describe("riquadri delle dashboard: il registro", () => {
  it("ogni dashboard comincia dai numeri in sintesi e non ripete un identificativo", () => {
    for (const [scheda, elenco] of Object.entries(PANNELLI)) {
      expect(new Set(ids(elenco)).size, scheda).toBe(elenco.length);
      expect(elenco.some((x) => x.id === "sintesi"), scheda).toBe(true);
    }
  });
});

describe("due riquadri bassi fanno coppia", () => {
  it("stanno uno sotto l'altro, accanto a uno normale: nessuno resta mezzo vuoto", () => {
    const [banda] = disponiPannelli([p("pochi numeri", { basso: true }), p("soldi"), p("da guardare", { basso: true }), p("percorso")]);
    expect(banda.sinistra.map((d) => d.id)).toEqual(["pochi numeri", "da guardare"]);
    expect(banda.destra.map((d) => d.id)).toEqual(["soldi"]);
  });

  it("uno basso da solo accanto a uno alto starebbe mezzo vuoto: ognuno prende la sua riga", () => {
    expect(disponiPannelli([p("due numeri", { basso: true }), p("percorso")]).map((b) => [b.tipo, ids(b.sinistra)])).toEqual([["largo", ["due numeri"]], ["largo", ["percorso"]]]);
  });
});

describe("dove si è, in alto e nel menu", () => {
  it("le quattro pagine e quelle create sono tutte «Cruscotto»", () => {
    const dove = ["/azienda/cruscotto/aziendale", "/azienda", "/azienda/marketing", "/azienda/call-center", "/azienda/cruscotto"].map((x) => breadcrumbFor(x));
    expect(dove.map((d) => d.area)).toEqual(Array(5).fill("Cruscotto"));
    expect(dove.map((d) => d.page)).toEqual(["Economico", "Operativo", "Marketing", "Call center", null]);
  });

  it("le altre pagine restano dove erano", () => {
    expect(breadcrumbFor("/azienda/marketing/contatti").area).toBe("Marketing & Vendita");
    expect(["/azienda/marketing/contatti", "/azienda/attivita", "/azienda/cruscotto-x"].some(nelCruscotto)).toBe(false);
  });
});
