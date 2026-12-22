import { describe, expect, it } from "vitest";
import { cercaCommittenti, committentiDaFatturare } from "./periodoAzienda";
import type { RigaInput } from "./riepilogoCommittenti";

const r = (o: Partial<RigaInput> = {}): RigaInput => ({
  id: "x", order_id: "o1", data: "2026-11-01", stato: "confermato", totale: 100, senza_prezzo: 0, sal_id: null, sal_stato: null,
  commessa_nome: "C", commessa_codice: null, committente_id: "a", committente_nome: "Alfa", ...o,
});

describe("committentiDaFatturare", () => {
  it("somma solo le giornate confermate fuori da un rendiconto di periodo, in ordine di importo", () => {
    const out = committentiDaFatturare([
      r({ data: "2026-11-05", totale: 50 }), r({ totale: 100 }), r({ stato: "bozza" }), r({ sal_id: "s", sal_stato: "bozza" }),
      r({ committente_id: "b", committente_nome: "Beta", totale: 500 }),
    ], new Map());
    expect(out.map((x) => x.nome)).toEqual(["Beta", "Alfa"]);
    expect(out[1]).toMatchObject({ giornate: 2, importo: 150, primaData: "2026-11-01", ultimaData: "2026-11-05" });
    expect(out[1].inAttesa.map((x) => x.data)).toEqual(["2026-11-01", "2026-11-05"]);
  });
  it("tiene chi ha solo rendiconti aperti, in fondo", () => {
    const out = committentiDaFatturare([r({ sal_id: "s", sal_stato: "bozza" })], new Map([["a", 2]]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ giornate: 0, aperti: 2, inAttesa: [] });
  });
  it("divide per commessa, con i rendiconti aperti di ciascuna", () => {
    const out = committentiDaFatturare([
      r({ order_id: "al", commessa_codice: "25000015", commessa_nome: "TECHBAU ALESSANDRIA", totale: 30 }),
      r({ order_id: "sp", commessa_codice: "25000052", commessa_nome: "TECHBAU SAN PIETRO MOSEZZO", totale: 80, senza_prezzo: 1 }),
      r({ order_id: "al", commessa_codice: "25000015", commessa_nome: "TECHBAU ALESSANDRIA", totale: 20, data: "2026-11-09" }),
      r({ order_id: "vc", commessa_codice: "00012", commessa_nome: "VERCELLI", sal_id: "s", sal_stato: "bozza" }),
    ], new Map([["a", 3]]), new Map([["vc", 1]]));
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ giornate: 3, importo: 130, senzaPrezzo: 1, aperti: 3 });
    expect(out[0].commesse.map((c) => [c.orderId, c.giornate, c.importo, c.aperti])).toEqual([
      ["sp", 1, 80, 0], ["al", 2, 50, 0], ["vc", 0, 0, 1],
    ]);
    expect(out[0].commesse[1]).toMatchObject({ primaData: "2026-11-01", ultimaData: "2026-11-09" });
  });
});

describe("cercaCommittenti", () => {
  const base = committentiDaFatturare([
    r({ order_id: "al", commessa_codice: "25000015", commessa_nome: "Alessandria", totale: 30, data: "2026-11-03" }),
    r({ order_id: "sp", commessa_codice: "25000052", commessa_nome: "San Pietro Mosezzo", totale: 80, data: "2026-11-07" }),
    r({ committente_id: "b", committente_nome: "Città di Novara", order_id: "nv", commessa_nome: "Scuola", totale: 10 }),
  ], new Map());
  it("senza testo non toglie niente", () => expect(cercaCommittenti(base, "  ")).toHaveLength(2));
  it("il committente trovato tiene tutte le sue commesse", () => {
    expect(cercaCommittenti(base, "alfa")[0].commesse).toHaveLength(2);
  });
  it("una commessa trovata rifà i totali del committente; accenti e maiuscole non contano", () => {
    const out = cercaCommittenti(base, "pietro 52");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ giornate: 1, importo: 80, primaData: "2026-11-07", ultimaData: "2026-11-07" });
    expect(cercaCommittenti(base, "citta")[0].nome).toBe("Città di Novara");
  });
});

it("conta righe senza prezzo e aperti delle sole commesse trovate", () => {
  const gruppi = committentiDaFatturare([
    r({order_id:"A",commessa_nome:"Nord",senza_prezzo:2}),
    r({order_id:"B",commessa_nome:"Sud"}),
  ],new Map([["a",3]]),new Map([["B",3]]));
  expect(cercaCommittenti(gruppi,"Nord")[0]).toMatchObject({senzaPrezzo:2,aperti:0});
});
