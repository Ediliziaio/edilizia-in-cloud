import { describe, expect, it } from "vitest";
import {
  FILTRO_VUOTO, abbinabiInBlocco, conteggiPerStato, filtraRegistro, ordinaRegistro, type RigaRegistro,
} from "@/lib/finance/distinteRegistro";

const r = (o: Partial<RigaRegistro>): RigaRegistro => ({
  movimento_id: "m", data: "2026-09-30", strumento: "riba", importo_banca: 1000, riba_nostre: 3,
  importo_nostro: 1000, scarto: 0, scarto_pct: 0, stato: "da_abbinare", senza_rate: false, causale: null, ...o,
});

const RIGHE = [
  r({ movimento_id: "a", data: "2026-09-30", importo_banca: 148321.05, stato: "da_abbinare", causale: "RITIRO DISPOSIZIONE ELETTRONICA RIBA N. 0043" }),
  r({ movimento_id: "b", data: "2026-10-10", importo_banca: 94856.62, stato: "abbinata" }),
  r({ movimento_id: "c", data: "2026-11-02", importo_banca: 1593.87, strumento: "rid", stato: "con_scarto", causale: "ADDEBITO SDD FINANZIAMENTI" }),
];

describe("registro distinte", () => {
  it("filtra per stato, strumento e periodo", () => {
    expect(filtraRegistro(RIGHE, { ...FILTRO_VUOTO, stato: "abbinata" }).map((x) => x.movimento_id)).toEqual(["b"]);
    expect(filtraRegistro(RIGHE, { ...FILTRO_VUOTO, strumento: "rid" }).map((x) => x.movimento_id)).toEqual(["c"]);
    expect(filtraRegistro(RIGHE, { ...FILTRO_VUOTO, dal: "2026-10-01", al: "2026-10-31" }).map((x) => x.movimento_id)).toEqual(["b"]);
  });
  it("cerca nella causale e per importo, comunque scritto", () => {
    expect(filtraRegistro(RIGHE, { ...FILTRO_VUOTO, cerca: "0043" }).map((x) => x.movimento_id)).toEqual(["a"]);
    expect(filtraRegistro(RIGHE, { ...FILTRO_VUOTO, cerca: "148.321,05" }).map((x) => x.movimento_id)).toEqual(["a"]);
    expect(filtraRegistro(RIGHE, { ...FILTRO_VUOTO, cerca: "sdd" }).map((x) => x.movimento_id)).toEqual(["c"]);
    // due cifre non bastano a identificare un importo: niente falsi positivi
    expect(filtraRegistro(RIGHE, { ...FILTRO_VUOTO, cerca: "14" })).toHaveLength(0);
  });
  it("conta per stato e mette prima quello che chiede un'azione", () => {
    const c = conteggiPerStato(RIGHE);
    expect(c.tutte.quante).toBe(3);
    expect(c.da_abbinare.importo).toBeCloseTo(148321.05, 2);
    expect(ordinaRegistro(RIGHE).map((x) => x.movimento_id)).toEqual(["a", "c", "b"]);
  });
  it("filtra per conto e sceglie quelle abbinabili in blocco", () => {
    const conti = new Map([["a", "c1"], ["b", "c2"], ["c", "c1"]]);
    expect(filtraRegistro(RIGHE, { ...FILTRO_VUOTO, conto: "c1" }, conti).map((x) => x.movimento_id)).toEqual(["a", "c"]);
    expect(abbinabiInBlocco(RIGHE).map((x) => x.movimento_id)).toEqual(["a"]);
    expect(abbinabiInBlocco([r({ movimento_id: "z", scarto: 481.67 }), r({ movimento_id: "y", senza_rate: true })])).toHaveLength(0);
  });
});
