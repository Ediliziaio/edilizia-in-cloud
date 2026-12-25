import { describe, expect, it } from "vitest";
import { bloccoInsieme, valoriInsieme } from "@/lib/personale/correggiInsieme";
import type { CellaMensile } from "@/lib/personale/hrMensile";

const cella = (giornata?: Record<string, unknown>, altro: Partial<CellaMensile> = {}) =>
  ({ giornata, oreCantiere: [], timbrature: [], richieste: [], ...altro }) as unknown as CellaMensile;

describe("correzione di più giornate insieme", () => {
  it("lascia fuori assenze approvate e giornate con ore di cantiere", () => {
    expect(bloccoInsieme(undefined)).toBeNull();
    expect(bloccoInsieme(cella({ stato: "presente" }))).toBeNull();
    expect(bloccoInsieme(cella({ stato: "ferie" }))).toMatch(/assenza approvata/);
    expect(bloccoInsieme(cella(undefined, { richieste: [{ stato: "approvata" }] as never }))).toMatch(/assenza approvata/);
    expect(bloccoInsieme(cella(undefined, { richieste: [{ stato: "in_attesa" }] as never }))).toBeNull();
    expect(bloccoInsieme(cella({ stato: "presente" }, { oreCantiere: [{ hours: 8 }] as never }))).toMatch(/cantiere/);
  });
  it("ognuno prende le sue ore previste; senza ore previste non se ne inventano", () => {
    expect(valoriInsieme(undefined, 6, { stato: "presente", ore: null })).toMatchObject({ stato: "presente", ore: 6, straordinario: 0 });
    expect(valoriInsieme(undefined, null, { stato: "presente", ore: null })).toBeNull();
    expect(valoriInsieme(undefined, 0, { stato: "presente", ore: null })).toBeNull();
  });
  it("lo straordinario segue le ore, ma quello deciso dall'ufficio resta", () => {
    expect(valoriInsieme(cella({ ore_lavorate: 9.5, ore_straordinario: 1.5 }), 8, { stato: "presente", ore: 8 })).toMatchObject({ ore: 8, straordinario: 0 });
    expect(valoriInsieme(cella({ ore_lavorate: 8, ore_straordinario: 0 }), 8, { stato: "presente", ore: 10 })).toMatchObject({ ore: 10, straordinario: 2 });
    expect(valoriInsieme(cella({ ore_lavorate: 10, ore_straordinario: 1 }), 8, { stato: "presente", ore: 9 })).toMatchObject({ ore: 9, straordinario: 1 });
  });
  it("conserva gli orari validi e li toglie a chi risulta assente", () => {
    const c = cella({ ore_lavorate: 8, prima_entrata: "08:00:00", ultima_uscita: "17:00:00" });
    expect(valoriInsieme(c, 8, { stato: "presente", ore: 7 })).toMatchObject({ entrata: "08:00", uscita: "17:00" });
    expect(valoriInsieme(c, 8, { stato: "assente" })).toEqual({ stato: "assente", ore: 0, straordinario: 0, entrata: null, uscita: null });
    expect(valoriInsieme(cella({ prima_entrata: "08:00:00" }), 8, { stato: "presente", ore: 8 })).toMatchObject({ entrata: null, uscita: null });
  });
});
