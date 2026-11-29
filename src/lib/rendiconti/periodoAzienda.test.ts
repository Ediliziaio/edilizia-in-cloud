import { describe, expect, it } from "vitest";
import { committentiDaFatturare } from "./periodoAzienda";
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
});
