import { describe, expect, it } from "vitest";
import { disponiPannelli, leggiRigheStandard, ordinaPannelli, pannelliDaMostrare, PANNELLI, type DefPannello, type RigaStandard } from "@/lib/cruscotto/pannelli";

const p = (id: string, altro: Partial<DefPannello> = {}): DefPannello => ({ id, nome: id, ...altro });
const ids = (elenco: readonly DefPannello[]) => elenco.map((x) => x.id);

describe("riquadri delle dashboard: ordine scelto da chi le usa", () => {
  const base = [p("sintesi"), p("grafico"), p("da-fare"), p("tabella")];

  it("senza scelte resta l'ordine di partenza", () => {
    expect(ids(ordinaPannelli(base, null))).toEqual(["sintesi", "grafico", "da-fare", "tabella"]);
  });

  it("segue l'ordine salvato e ignora i riquadri che non esistono più", () => {
    expect(ids(ordinaPannelli(base, { ordine: ["tabella", "sparito", "sintesi", "grafico", "da-fare"], nascosti: [] })))
      .toEqual(["tabella", "sintesi", "grafico", "da-fare"]);
  });

  it("un riquadro aggiunto dopo il salvataggio entra vicino al suo precedente, non in fondo", () => {
    expect(ids(ordinaPannelli(base, { ordine: ["da-fare", "sintesi", "tabella"], nascosti: [] })))
      .toEqual(["da-fare", "sintesi", "grafico", "tabella"]);
  });

  it("toglie i nascosti, quelli da computer sul telefono e quelli senza contenuto", () => {
    const con = [p("sintesi"), p("grafico", { soloComputer: true }), p("da-fare"), p("tabella")];
    const presenti = new Set(["sintesi", "grafico", "tabella"]);
    expect(ids(pannelliDaMostrare(con, { ordine: [], nascosti: ["tabella"] }, { telefono: false, presenti }))).toEqual(["sintesi", "grafico"]);
    expect(ids(pannelliDaMostrare(con, null, { telefono: true, presenti }))).toEqual(["sintesi", "tabella"]);
  });
});

describe("riquadri delle dashboard: quelli spenti di partenza", () => {
  const con = [p("sintesi"), p("extra", { spento: true }), p("tabella")];
  const visti = (scelta: { ordine: string[]; nascosti: string[] } | null) =>
    ids(pannelliDaMostrare(con, scelta, { telefono: false, presenti: new Set(["sintesi", "extra", "tabella"]) }));

  it("si vedono solo dopo che qualcuno li ha accesi", () => {
    expect(visti(null)).toEqual(["sintesi", "tabella"]);
    expect(visti({ ordine: ["tabella", "sintesi"], nascosti: [] })).toEqual(["tabella", "sintesi"]);
    expect(visti({ ordine: ["sintesi", "extra", "tabella"], nascosti: [] })).toEqual(["sintesi", "extra", "tabella"]);
    expect(visti({ ordine: ["sintesi", "extra", "tabella"], nascosti: ["extra"] })).toEqual(["sintesi", "tabella"]);
  });
});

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

describe("riquadri delle dashboard: quello che si è salvato", () => {
  const riga = (altro: Partial<RigaStandard> & { ordine?: unknown; nascosti?: unknown }): RigaStandard => ({
    id: "r", icon: "standard:economico", scope: "company", owner_id: "altri", updated_at: "2026-12-20T10:00:00Z",
    dashboard_versions: [{ layout: { widgets: [], globalFilters: { pannelli: { ordine: altro.ordine ?? ["soldi"], nascosti: altro.nascosti ?? [] } } } }],
    ...altro,
  });

  it("la scelta personale vince su quella dell'azienda, e si ricorda di entrambe", () => {
    const righe = leggiRigheStandard([
      riga({ id: "az", nascosti: ["scaduto"] }),
      riga({ id: "mia", scope: "personal", owner_id: "io", nascosti: ["pareggio"] }),
    ], "io");
    expect(righe.economico).toEqual({ scelta: { ordine: ["soldi"], nascosti: ["pareggio"] }, personale: "mia", azienda: "az" });
  });

  it("senza una personale vale quella dell'azienda, la più recente", () => {
    const righe = leggiRigheStandard([
      riga({ id: "vecchia", updated_at: "2026-12-01T10:00:00Z", nascosti: ["soldi"] }),
      riga({ id: "nuova", updated_at: "2026-12-22T10:00:00Z", nascosti: ["margini"] }),
    ], "io");
    expect(righe.economico).toMatchObject({ scelta: { nascosti: ["margini"] }, azienda: "nuova", personale: null });
  });

  it("righe rovinate o di schede che non esistono non rompono la pagina", () => {
    expect(leggiRigheStandard([
      riga({ icon: "standard:altro" }),
      riga({ icon: "standard:marketing", dashboard_versions: [] }),
      riga({ icon: "standard:operativo", ordine: "x", nascosti: [1, "da-fare"] }),
    ], "io")).toEqual({ operativo: { scelta: { ordine: [], nascosti: ["da-fare"] }, personale: null, azienda: "r" } });
  });
});
