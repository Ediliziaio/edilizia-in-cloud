import { describe, expect, it } from "vitest";
import { calendarioAnno, cambiaChiusura, giorniFra, haPatrono, nomeChiusura, quantiGiorni } from "@/lib/personale/calendarioAziendale";
import { isoDay, italianHolidays } from "@/lib/personale/calendarioLavorativo";
import { patronoDi } from "@/lib/personale/santiPatroni";
import type { HrFestivita } from "@/types/hr";

let n = 0;
const f = (data: string, descrizione: string, ricorrente = false): HrFestivita => ({ id: `f${++n}`, company_id: "a", data, descrizione, ricorrente, created_at: "" });
const chiusura = (dal: string, al: string, nome = "Chiusura natalizia") => giorniFra(dal, al).map((g) => f(g, nome));
const breve = (righe: HrFestivita[], anno: number) => calendarioAnno(righe, anno).map((v) => [v.dal, v.al, v.descrizione, v.tipo]);

describe("calendario dell'azienda", () => {
  it("una chiusura è una riga sola, con Natale dentro, e si vede nei due anni che tocca", () => {
    const righe = [f("2020-12-25", "Natale", true), ...chiusura("2026-12-24", "2027-01-06"), ...chiusura("2025-12-27", "2025-12-31")];
    expect(breve(righe, 2026)).toEqual([
      ["2026-12-24", "2027-01-06", "Chiusura natalizia", "chiusura"],
      ["2026-12-25", "2026-12-25", "Natale", "nazionale"],
    ]);
    expect(breve(righe, 2027).map((v) => v[2])).toEqual(["Chiusura natalizia", "Natale"]);
    expect(breve(righe, 2025)[0]).toEqual(["2025-12-25", "2025-12-25", "Natale", "nazionale"]);
    expect(breve(righe, 2025)[1]).toEqual(["2025-12-27", "2025-12-31", "Chiusura natalizia", "chiusura"]);
  });

  it("distingue feste nazionali, giorni che si ripetono e giorni di una volta", () => {
    const righe = [...italianHolidays(2026).map((h) => f(h.data, h.descrizione, h.ricorrente)), f("2020-12-07", "Sant’Ambrogio", true), f("2026-06-01", "Ponte"), f("2024-02-29", "Bisesto", true)];
    const voci = calendarioAnno(righe, 2026);
    expect(voci.filter((v) => v.tipo === "nazionale")).toHaveLength(13);
    expect(voci.filter((v) => v.tipo !== "nazionale").map((v) => [v.descrizione, v.tipo])).toEqual([["Ponte", "una_volta"], ["Sant’Ambrogio", "ogni_anno"]]);
  });

  it("San Francesco e Santo Stefano non sono il patrono", () => {
    const nazionali = italianHolidays(2026).map((h) => f(h.data, h.descrizione, h.ricorrente));
    expect(haPatrono(calendarioAnno(nazionali, 2026))).toBe(false);
    expect(haPatrono(calendarioAnno([...nazionali, f("2020-12-07", "Sant’Ambrogio", true)], 2026))).toBe(true);
    // Bologna: il patrono cade lo stesso giorno di San Francesco.
    expect(haPatrono(calendarioAnno([...nazionali, f("2026-10-04", "Santo patrono · San Petronio", true)], 2026))).toBe(true);
  });

  it("spostare una chiusura cambia solo i giorni che servono, e riprovare non fa doppioni", () => {
    const prima = chiusura("2026-08-10", "2026-08-14", "Chiusura estiva");
    const c = cambiaChiusura({ prima, tutte: prima, dal: "2026-08-12", al: "2026-08-16", descrizione: "Chiusura estiva" });
    expect(c).toEqual({ aggiungi: ["2026-08-15", "2026-08-16"], rinomina: [], togli: [prima[0].id, prima[1].id] });
    // I giorni nuovi erano già stati salvati al tentativo prima.
    const meta = [...prima, ...chiusura("2026-08-15", "2026-08-16", "Chiusura estiva")];
    expect(cambiaChiusura({ prima, tutte: meta, dal: "2026-08-12", al: "2026-08-16", descrizione: "Chiusura estiva" }).aggiungi).toEqual([]);
    expect(cambiaChiusura({ prima, tutte: prima, dal: "2026-08-10", al: "2026-08-14", descrizione: "Ferie d’agosto" })).toEqual({ aggiungi: [], rinomina: prima.map((r) => r.id), togli: [] });
    expect(cambiaChiusura({ prima: [], tutte: [f("2020-12-25", "Natale", true)], dal: "2026-12-24", al: "2026-12-26", descrizione: "Chiusura natalizia" }).aggiungi).toHaveLength(3);
  });

  it("conta i giorni anche a cavallo dell'ora legale e propone il nome dal periodo", () => {
    expect(quantiGiorni("2026-12-24", "2027-01-06")).toBe(14);
    expect(quantiGiorni("2026-03-28", "2026-03-30")).toBe(3);
    expect(quantiGiorni("2026-08-20", "2026-08-10")).toBeLessThan(1);
    expect(["2026-12-24", "2026-08-10", "2026-05-02"].map(nomeChiusura)).toEqual(["Chiusura natalizia", "Chiusura estiva", "Chiusura aziendale"]);
  });

  it("propone il patrono solo per le città che conosce, con date vere", () => {
    expect(patronoDi(" Milano (MI)")).toEqual({ giorno: "12-07", nome: "Sant’Ambrogio" });
    for (const c of [null, "", "Carugate", "constructor"]) expect(patronoDi(c)).toBeNull();
    for (const c of ["Reggio  Emilia", "NAPOLI", "Torino"]) expect(() => isoDay(`2027-${patronoDi(c)!.giorno}`)).not.toThrow();
  });
});
