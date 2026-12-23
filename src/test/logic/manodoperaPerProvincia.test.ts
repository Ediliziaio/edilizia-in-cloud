import { describe, expect, it } from "vitest";
import { adegua, conId, costoUfficialeDi, leggiCsv, manodoperaPerProvincia, mediaCosto, qualificaDalNome, scriviCsv } from "@/lib/prezzario/manodoperaPerProvincia";
import type { ManodoperaTariffa, QualificaManodopera } from "@/lib/prezzario/tipi";

const t = (id: string, provincia: string | null, qualifica: QualificaManodopera, costo: number, anno = 2026, regione = "Lombardia") =>
  ({ id, regione, provincia, anno, qualifica, costo_orario: costo, fonte: "Ministero", created_at: "" }) as ManodoperaTariffa;

describe("manodopera per provincia", () => {
  it("raccoglie le qualifiche in una riga e mostra anche le province senza costi", () => {
    const righe = manodoperaPerProvincia([t("1", "MI", "comune", 28), t("2", "MI", "specializzato", 35), t("3", "MI", "comune", 20, 2025)], 2026);
    expect(righe).toHaveLength(107);
    expect(righe.find((r) => r.sigla === "MI")).toMatchObject({ nome: "Milano", costi: { comune: 28, specializzato: 35 } });
    expect(righe.find((r) => r.sigla === "SU")?.tariffe).toEqual([]);
    expect(mediaCosto(righe, "comune")).toBe(28);
    expect(mediaCosto(righe, "qualificato")).toBeNull();
  });

  it("tiene a parte una tariffa valida per tutta la regione", () => {
    const righe = manodoperaPerProvincia([t("1", null, "comune", 28)], 2026);
    expect(righe).toHaveLength(108);
    expect(righe.find((r) => r.sigla === null)).toMatchObject({ regione: "Lombardia", nome: "Tutta la regione" });
  });

  it("reimportare lo stesso file aggiorna, anche se la regione è scritta in un altro modo", () => {
    const esistenti = [t("vecchia", "TN", "comune", 28, 2026, "Trentino-Alto Adige")];
    const { righe, errori } = leggiCsv("regione;provincia;anno;qualifica;costo\nTrentino — P.A. Trento;tn;2026;comune;29,10\nLombardia;MI;2026;capo;30\nLombardia;MI;2026;manovale;30,5");
    expect(errori).toEqual(["Riga 3: qualifica non riconosciuta («capo»)."]);
    const pronte = conId(righe, esistenti);
    expect(pronte[0]).toMatchObject({ id: "vecchia", regione: "Trentino-Alto Adige", costo_orario: 29.1 });
    expect(pronte[1].id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("quello che esporta si rilegge uguale", () => {
    const { righe, errori } = leggiCsv(scriviCsv([t("1", "MI", "comune", 28.45)]));
    expect(errori).toEqual([]);
    expect(righe).toEqual([{ regione: "Lombardia", provincia: "MI", anno: 2026, qualifica: "comune", costo_orario: 28.45, fonte: "Ministero" }]);
  });

  it("un costo adeguato non si spaccia più per ufficiale", () => {
    expect(adegua([t("1", "MI", "comune", 27.53)], 3.2)[0]).toMatchObject({ id: "1", costo_orario: 28.41, fonte: "Ministero · adeguata +3,2%" });
  });

  it("all'azienda dà i costi più recenti della provincia, mai quelli futuri", () => {
    const tariffe = [t("1", "MI", "comune", 27, 2025), t("2", "MI", "comune", 28, 2026), t("3", "MI", "comune", 99, 2027), t("4", null, "comune", 25, 2026)];
    expect(costoUfficialeDi(tariffe, "MI", 2026)).toEqual({ provincia: "Milano", anno: 2026, costi: { comune: 28 } });
    expect(costoUfficialeDi(tariffe, "BG", 2026)).toMatchObject({ provincia: "Bergamo", costi: { comune: 25 } });
    expect(costoUfficialeDi(tariffe, "SU", 2026)).toBeNull();
  });

  it("capisce la qualifica da come è scritto l'operatore", () => {
    expect(["Operaio specializzato", "Muratore qualificato", "Caposquadra", "Mario Rossi"].map(qualificaDalNome))
      .toEqual(["specializzato", "qualificato", "quarto_livello", "comune"]);
  });
});
