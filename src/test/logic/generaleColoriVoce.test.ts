import { describe, expect, it } from "vitest";
import { DA_STIMARE } from "@/lib/orders/generali/budgetCompletezza";
import { coloreVoce, filtraPerColore, inMaggiorSpesa, proponiDefinitiva, statoVoceValido, totaliPerColore } from "@/lib/orders/generali/coloriVoce";
import { leggiVoci } from "@/lib/orders/generali/pianoLettura";

/** I colori delle voci: arancione la maggior spesa (calcolata), giallo le provvisorie, verde le definitive. */
type Stato = "provvisoria" | "definitiva" | null;
const riga = (p: { tipo?: "costo" | "ricavo"; previsto?: number; stima?: number; stato?: Stato; nota?: string | null; senzaVoce?: boolean;
  reale?: number; pagato?: number; daPagare?: number; aFinire?: number }) => ({
  tipo: p.tipo ?? "costo" as const,
  previsto: p.previsto ?? 1000,
  stima: p.stima ?? p.previsto ?? 1000,
  reale: p.reale ?? 0, pagato: p.pagato ?? 0, daPagare: p.daPagare ?? 0, aFinire: p.aFinire ?? 0,
  voce: p.senzaVoce ? null : { nota: p.nota ?? null, stato: p.stato ?? null },
});

describe("il colore di una voce", () => {
  it("senza stato e senza sforamento non ha colore", () => {
    expect(coloreVoce(riga({}))).toBeNull();
  });
  it("giallo se è segnata provvisoria", () => {
    expect(coloreVoce(riga({ stato: "provvisoria" }))).toBe("provvisoria");
  });
  it("giallo anche se ha il segno «da stimare», pure con spese già registrate", () => {
    const r = riga({ previsto: 0, stima: 4000, nota: `import ${DA_STIMARE}` });
    expect(inMaggiorSpesa(r)).toBe(false);
    expect(coloreVoce(r)).toBe("provvisoria");
  });
  it("verde se è segnata definitiva", () => {
    expect(coloreVoce(riga({ stato: "definitiva" }))).toBe("definitiva");
  });
  it("arancione quando la stima supera il previsto, e vince su provvisoria e definitiva", () => {
    expect(coloreVoce(riga({ stima: 1200 }))).toBe("maggior_spesa");
    expect(coloreVoce(riga({ stima: 1200, stato: "provvisoria" }))).toBe("maggior_spesa");
    expect(coloreVoce(riga({ stima: 1200, stato: "definitiva" }))).toBe("maggior_spesa");
  });
  it("una definitiva che sfora torna arancione, e torna verde se la stima rientra", () => {
    expect(coloreVoce(riga({ stato: "definitiva", stima: 1000 }))).toBe("definitiva");
    expect(coloreVoce(riga({ stato: "definitiva", stima: 1001 }))).toBe("maggior_spesa");
  });
  it("mezzo euro di differenza è arrotondamento, non maggior spesa", () => {
    expect(coloreVoce(riga({ stima: 1000.5, stato: "definitiva" }))).toBe("definitiva");
    expect(coloreVoce(riga({ stima: 1000.51 }))).toBe("maggior_spesa");
  });
  it("spendere meno del previsto non è maggior spesa", () => {
    expect(coloreVoce(riga({ stima: 800 }))).toBeNull();
  });
  it("sui ricavi l'arancione è la stima sotto il previsto", () => {
    expect(coloreVoce(riga({ tipo: "ricavo", previsto: 5000, stima: 4500 }))).toBe("maggior_spesa");
    expect(coloreVoce(riga({ tipo: "ricavo", previsto: 5000, stima: 5600, stato: "definitiva" }))).toBe("definitiva");
  });
  it("una riga fuori piano non ha colore", () => {
    expect(coloreVoce(riga({ senzaVoce: true, previsto: 0, stima: 300 }))).toBeNull();
  });
});

describe("la proposta «definitiva»", () => {
  const chiusa = { reale: 1000, pagato: 1000, daPagare: 0, aFinire: 0 };
  it("si propone per un costo tutto fatturato e tutto pagato", () => {
    expect(proponiDefinitiva(riga(chiusa), true)).toBe(true);
    expect(proponiDefinitiva(riga({ ...chiusa, stato: "provvisoria" }), true)).toBe(true);
  });
  it("non si propone se resta da pagare, da fatturare o non c'è ancora niente", () => {
    expect(proponiDefinitiva(riga({ ...chiusa, pagato: 600, daPagare: 400 }), true)).toBe(false);
    expect(proponiDefinitiva(riga({ ...chiusa, aFinire: 200 }), true)).toBe(false);
    expect(proponiDefinitiva(riga({}), true)).toBe(false);
  });
  it("non si propone a chi è già definitiva, ai ricavi, alle voci da stimare, o senza i pagamenti", () => {
    expect(proponiDefinitiva(riga({ ...chiusa, stato: "definitiva" }), true)).toBe(false);
    expect(proponiDefinitiva(riga({ ...chiusa, tipo: "ricavo" }), true)).toBe(false);
    expect(proponiDefinitiva(riga({ ...chiusa, nota: DA_STIMARE }), true)).toBe(false);
    expect(proponiDefinitiva(riga(chiusa), false)).toBe(false);
    expect(proponiDefinitiva(riga({ ...chiusa, senzaVoce: true }), true)).toBe(false);
  });
});

describe("totali e filtro per colore", () => {
  const righe = [
    riga({ previsto: 1000, stima: 1300 }),
    riga({ previsto: 500, stima: 500, stato: "provvisoria" }),
    riga({ previsto: 200, stima: 200, nota: DA_STIMARE }),
    riga({ previsto: 800, stima: 800, stato: "definitiva" }),
    riga({ previsto: 400, stima: 400 }),
    riga({ senzaVoce: true, previsto: 0, stima: 90 }),
  ];
  it("somma le stime per colore; della maggior spesa dà anche quanto si sfora", () => {
    const t = totaliPerColore(righe);
    expect(t.maggior_spesa).toEqual({ voci: 1, stima: 1300, differenza: 300 });
    expect(t.provvisoria).toEqual({ voci: 2, stima: 700, differenza: 0 });
    expect(t.definitiva).toEqual({ voci: 1, stima: 800, differenza: 0 });
    expect(t.senza).toEqual({ voci: 1, stima: 400, differenza: 0 });
  });
  it("il filtro tiene solo i colori scelti; vuoto = tutto", () => {
    expect(filtraPerColore(righe, [])).toHaveLength(6);
    expect(filtraPerColore(righe, ["provvisoria"])).toHaveLength(2);
    expect(filtraPerColore(righe, ["maggior_spesa", "definitiva"])).toHaveLength(2);
  });
});

describe("lo stato letto dal database", () => {
  it("accetta solo provvisoria e definitiva", () => {
    expect(statoVoceValido("provvisoria")).toBe("provvisoria");
    expect(statoVoceValido("boh")).toBeNull();
    const base = { tipo: "costo", categoria: "costruzione", descrizione: "x", importo: 1, ordine: 1 };
    const voci = leggiVoci([{ ...base, id: "a", stato_voce: "definitiva" }, { ...base, id: "b", stato_voce: "altro" }, { ...base, id: "c" }]);
    expect(voci.map((v) => v.stato)).toEqual(["definitiva", null, null]);
  });
});
