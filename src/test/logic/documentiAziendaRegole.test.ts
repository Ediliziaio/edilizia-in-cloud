import { describe, expect, it } from "vitest";
import { daCompletare, dataFinita, esitoRinnovo, fileDiSistema, mancaScadenza, motivoRifiuto, scadenzaDaRinnovo, sembraUnRinnovo } from "@/lib/documentiAzienda/regole";

describe("scadenza calcolata dal rinnovo", () => {
  it("il DURC vale 120 giorni, non quattro mesi", () => {
    expect(scadenzaDaRinnovo("2026-09-10", 4)).toBe("2027-01-08");
    expect(scadenzaDaRinnovo("2027-01-31", 4)).toBe("2027-05-31");
  });
  it("gli altri rinnovi vanno a mesi e si fermano a fine mese", () => {
    expect(scadenzaDaRinnovo("2026-11-02", 12)).toBe("2027-11-02");
    expect(scadenzaDaRinnovo("2026-08-31", 6)).toBe("2027-02-28");
  });
  it("senza rinnovo, o mentre si sta ancora scrivendo l’anno, non inventa niente", () => {
    expect(scadenzaDaRinnovo("2026-11-02", null)).toBe("");
    expect(scadenzaDaRinnovo("0202-11-02", 12)).toBe("");
    expect(scadenzaDaRinnovo("", 12)).toBe("");
  });
});

it("manca la scadenza solo a una carta che si rinnova", () => {
  expect(mancaScadenza({ data_scadenza: null, rinnovo_mesi: 36 })).toBe(true);
  expect(mancaScadenza({ data_scadenza: null, rinnovo_mesi: null })).toBe(false);
  expect(mancaScadenza({ data_scadenza: "2027-01-01", rinnovo_mesi: 36 })).toBe(false);
});

it("i file trascinati passano lo stesso esame di quelli scelti", () => {
  expect(motivoRifiuto({ name: "DURC.PDF", size: 10 })).toBeNull();
  expect(motivoRifiuto({ name: "archivio.zip", size: 10 })).toBe("tipo");
  expect(motivoRifiuto({ name: "scansione.pdf", size: 41 * 1024 * 1024 })).toBe("peso");
  expect([".DS_Store", "Thumbs.db", "durc.pdf"].map(fileDiSistema)).toEqual([true, true, false]);
});

describe("un file caricato come rinnovo", () => {
  const base = { scadenzaAttuale: "2026-12-12", fileAttuale: "az/a.pdf", vistaIl: "t1", numeroAttuale: null as string | null, serveScadenza: true };
  it("si propone solo per le carte scadute o in scadenza", () => {
    expect((["scaduto", "in_scadenza", "valido", "senza_scadenza"] as const).map((stato) => sembraUnRinnovo({ stato })))
      .toEqual([true, true, false, false]);
  });
  it("si registra quando la data va oltre quella di adesso", () => {
    expect(esitoRinnovo(base, "2027-04-10")).toBe("rinnova");
  });
  it("senza data aspetta, tranne per una carta che non scade mai", () => {
    expect(esitoRinnovo(base, "")).toBe("manca_data");
    expect(esitoRinnovo({ ...base, scadenzaAttuale: null, serveScadenza: false }, "")).toBe("rinnova");
  });
  it("con la stessa data è la carta di adesso: si allega se manca il file, se no non si tocca", () => {
    expect(esitoRinnovo(base, "2026-12-12")).toBe("stessa_data");
    expect(esitoRinnovo({ ...base, fileAttuale: null }, "2026-12-12")).toBe("allega");
  });
});

it("da completare: manca la data di una carta che si rinnova, o manca il file", () => {
  expect(daCompletare({ data_scadenza: null, rinnovo_mesi: 12, file_path: "a" })).toBe(true);
  expect(daCompletare({ data_scadenza: "2027-01-01", rinnovo_mesi: 12, file_path: null })).toBe(true);
  expect(daCompletare({ data_scadenza: null, rinnovo_mesi: null, file_path: "a" })).toBe(false);
  expect(["2027-05-01", "0202-05-01", ""].map(dataFinita)).toEqual([true, false, false]);
});
