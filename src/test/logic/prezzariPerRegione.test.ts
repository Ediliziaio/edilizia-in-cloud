import { describe, expect, it } from "vitest";
import { prezzariPerRegione } from "@/lib/prezzario/perRegione";
import { REGIONI_ITALIANE, type PrezzarioFonte, type StatoFonte } from "@/lib/prezzario/tipi";

let n = 0;
const f = (regione: string, anno: number, stato: StatoFonte = "pubblicato", nome = `Prezzario ${regione} ${anno}`): PrezzarioFonte => ({
  id: String(++n), regione, anno, nome, stato, versione: null, url_fonte: null, licenza: null, note: null,
  created_by: null, created_at: "", updated_at: "",
});
const di = (fonti: PrezzarioFonte[], regione: string, anno = 2026) => {
  const { regioni, altre } = prezzariPerRegione(fonti, anno);
  return [...regioni, ...altre].find((r) => r.regione === regione)!;
};

describe("prezzari per regione", () => {
  it("elenca tutte le regioni anche senza prezzario, e quelle che mancano stanno in cima", () => {
    const { regioni } = prezzariPerRegione([f("Abruzzo", 2026)], 2026);
    expect(regioni).toHaveLength(REGIONI_ITALIANE.length);
    expect(regioni[0].stato).toBe("manca");
    expect(regioni.at(-1)).toMatchObject({ regione: "Abruzzo", stato: "aggiornata" });
  });

  it("una bozza o un archiviato non coprono la regione", () => {
    expect(di([f("Lazio", 2026, "bozza"), f("Lazio", 2023, "archiviato")], "Lazio")).toMatchObject({ stato: "manca", anno: null });
  });

  it("un'edizione vecchia è da controllare, se non è prorogata per quest'anno", () => {
    expect(di([f("Lazio", 2023)], "Lazio").stato).toBe("da_controllare");
    const sicilia = [f("Sicilia", 2024, "pubblicato", "Prezzario Sicilia 2024 – prorogato al 2026")];
    expect(di(sicilia, "Sicilia").stato).toBe("prorogata");
    expect(di(sicilia, "Sicilia", 2027).stato).toBe("da_controllare");
    expect(di([f("Umbria", 2025, "pubblicato", "Prezzario Umbria 2025 – corretto a settembre 2026")], "Umbria").stato).toBe("da_controllare");
  });

  it("separa le province in uso dalle edizioni precedenti", () => {
    const r = di([f("Toscana", 2026, "pubblicato", "Siena"), f("Toscana", 2026, "pubblicato", "Arezzo"), f("Toscana", 2025)], "Toscana");
    expect(r.inUso.map((x) => x.nome)).toEqual(["Arezzo", "Siena"]);
    expect(r.precedenti).toHaveLength(1);
  });

  it("riconosce i vecchi nomi di Trento e Bolzano e tiene a parte chi non è una regione", () => {
    const fonti = [f("Trento (Prov. Aut.)", 2025, "archiviato"), f("Centro Italia · Cratere sisma 2016", 2026)];
    expect(di(fonti, "Trentino — P.A. Trento").archiviati).toHaveLength(1);
    expect(prezzariPerRegione(fonti, 2026).altre.map((r) => r.regione)).toEqual(["Centro Italia · Cratere sisma 2016"]);
  });

  it("un ente con la sola bozza è una bozza, non una mancanza", () => {
    expect(di([f("ANAS · Strade", 2026, "bozza")], "ANAS · Strade").stato).toBe("bozza");
    expect(di([f("Veneto", 2026, "bozza")], "Veneto").stato).toBe("manca");
  });
});
