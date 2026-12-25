import { describe, expect, it } from "vitest";
import type { Asse, FaseCrono } from "@/lib/orders/cronoprogramma";
import { fasiVisibili, faseDellaSettimana, fineAllungata, giorniTestata, larghezzaTempo, mesiAsse, scalaDiBase, settimanaDi, ultimaFase } from "@/lib/orders/vistaCronoprogramma";

const fase = (id: string, extra: Partial<FaseCrono> = {}) => ({
  id, nome: id, stato: "da_iniziare", avanzamento: 0, previstoInizio: "2026-12-21", previstoFine: "2026-12-24", ...extra,
} as FaseCrono);
const OGGI = "2026-12-25"; // venerdì
const feriale = (d: string) => ![0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay());

describe("questa settimana", () => {
  it("va da lunedì a domenica, anche quando oggi è uno dei due", () => {
    const attesa = { da: "2026-12-21", a: "2026-12-27" };
    for (const d of ["2026-12-21", OGGI, "2026-12-27"]) expect(settimanaDi(d)).toEqual(attesa);
  });
  it("prende chi la tocca e chi è già in corso, mai le finite o quelle con date sbagliate", () => {
    expect(faseDellaSettimana(fase("a", { previstoInizio: "2026-12-27", previstoFine: "2027-01-10" }), OGGI)).toBe(true);
    expect(faseDellaSettimana(fase("a", { previstoInizio: "2026-12-28", previstoFine: "2027-01-10" }), OGGI)).toBe(false);
    expect(faseDellaSettimana(fase("a", { stato: "in_corso", previstoInizio: null, previstoFine: null }), OGGI)).toBe(true);
    expect(faseDellaSettimana(fase("a", { stato: "completata" }), OGGI)).toBe(false);
    expect(faseDellaSettimana(fase("a", { dateIncoerenti: true }), OGGI)).toBe(false);
  });
});

describe("ricerca", () => {
  const fasi = [fase("Scavi"), fase("Impianto Elettrico"), fase("Finiture")];
  const sotto = new Map([["Finiture", [{ id: "s1", name: "Placche elettriche" }, { id: "s2", name: "Battiscopa" }]]]);
  it("cerca nelle fasi e nelle sottofasi e tiene il numero del piano", () => {
    const v = fasiVisibili(fasi, sotto, { filtro: "tutte", cerca: " ELETTRIC ", oggi: OGGI });
    expect(v.map((x) => [x.fase.id, x.numero])).toEqual([["Impianto Elettrico", 2], ["Finiture", 3]]);
    expect(v[0].soloSottofasi).toBeNull(); expect([...v[1].soloSottofasi!]).toEqual(["s1"]);
  });
  it("vale insieme al filtro", () => {
    expect(fasiVisibili(fasi, sotto, { filtro: "fatte", cerca: "elettric", oggi: OGGI })).toEqual([]);
  });
});

describe("testata e scala", () => {
  const asse: Asse = { da: "2026-12-10", a: "2027-02-07", giorni: 60 };
  it("un cantiere corto entra nel riquadro, uno lungo parte dalle settimane e resta entro il limite", () => {
    expect([scalaDiBase(120), scalaDiBase(121)]).toEqual(["adatta", "settimane"]);
    expect(larghezzaTempo("giorni", 5000)).toBe(24_000);
  });
  it("i mesi coprono tutto il tempo senza buchi", () => {
    const mesi = mesiAsse(asse);
    expect(mesi.map((x) => x.data)).toEqual(["2026-12-10", "2027-01-01", "2027-02-01"]);
    expect(mesi.reduce((tot, x) => tot + x.width, 0)).toBeCloseTo(100, 5);
  });
  it("nella scala dei giorni ci sono tutti, nelle settimane solo i lunedì", () => {
    expect(giorniTestata(asse, "giorni")).toHaveLength(60);
    expect(giorniTestata(asse, "settimane").every((d) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1)).toBe(true);
  });
});

describe("allungare una fase", () => {
  it("la fine cade in un giorno di lavoro, in avanti se si allunga e indietro se si accorcia", () => {
    expect(fineAllungata(fase("a"), 2, feriale)).toBe("2026-12-28");
    expect(fineAllungata(fase("a", { previstoFine: "2026-12-29" }), -2, feriale)).toBe("2026-12-25");
  });
  it("non va mai prima dell'inizio, e senza date non propone nulla", () => {
    expect(fineAllungata(fase("a"), -30, feriale)).toBe("2026-12-21");
    expect(fineAllungata(fase("a", { previstoFine: null }), 1, feriale)).toBeNull();
  });
});

it("l'ultima fase dice di quanto si supera la fine lavori", () => {
  const fasi = [fase("a"), fase("b", { previstoFine: "2026-12-30" }), fase("c", { previstoFine: null })];
  expect(ultimaFase(fasi, "2026-12-28")).toEqual({ data: "2026-12-30", oltre: 2 });
  expect(ultimaFase(fasi, "2027-01-28")).toEqual({ data: "2026-12-30", oltre: 0 });
  expect(ultimaFase([], null)).toBeNull();
});
