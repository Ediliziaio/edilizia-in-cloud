/** Le risposte in parole di «Calcoli impianti» leggono i risultati per nome: se il motore li rinomina, qui si vede. */
import { describe, expect, it } from "vitest";
import { AIUTI_CALCOLI, campoFacoltativo, DOMANDE_CALCOLI, rispostaInParole } from "@/lib/planimetrie/calcoliInParole";
import { calcolaDimensionamentoCasa, type DatiDimensionamentoCasa } from "../../../shared/planimetrie/dimensionamentoCasa";
import { CAMPI_DIMENSIONAMENTO, CAMPI_INVOLUCRO_DIMENSIONAMENTO } from "../../../shared/planimetrie/dimensionamentoCasaCampi";

const base = { schema: 1 as const, fonte: "Prova", aggiornatoIl: "2026-12-22" };
const frase = (id: string, dati: Partial<DatiDimensionamentoCasa>) => {
  const s = calcolaDimensionamentoCasa({ ...base, ...dati }).find((x) => x.id === id)!;
  return { risposta: rispostaInParole(s), stato: s.stato, problemi: s.problemi, mancanti: s.mancanti };
};
const acqua = { persone: 4, litriPersonaGiorno: 50, temperaturaFreddaC: 10, temperaturaUsoC: 40, temperaturaAccumuloC: 60, ripristinoOre: 4 };
const cavo = { fasi: 1 as const, tensioneV: 230, potenzaAssorbitaKw: 3, contemporaneitaPercento: 100, cosPhi: 1, lunghezzaM: 20, sezioneMm2: 4,
  resistivitaOperativaOhmMm2M: 0.0225, reattanzaOhmKm: 0, portataAmmissibileA: 28, interruttoreA: 16, cadutaMassimaPercento: 4 };
const pannelli = { moduliSerie: 10, stringheParallelo: 1, moduliDisponibili: 12, vocV: 40, vmpV: 33, iscA: 11, impA: 10, potenzaModuloW: 400,
  coeffVocPercentoC: -0.3, coeffVmpPercentoC: -0.35, temperaturaMinC: -10, temperaturaMaxC: 70, tensioneMaxInverterV: 600, mpptMinV: 150,
  mpptMaxV: 500, correnteMaxMpptA: 13, cortoMaxMpptA: 16, potenzaMaxDcKw: 6 };

describe("la risposta in una frase", () => {
  it("riscaldamento, con e senza il generatore scelto", () => {
    const casa = { metodo: "specifico" as const, superficieMq: 100, caricoSpecificoWmq: 60 };
    expect(frase("termico", { termico: casa }).risposta).toBe("Per scaldarla servono circa 6 kW.");
    expect(frase("termico", { termico: { ...casa, potenzaGeneratoreKw: 8 } }).risposta)
      .toBe("Per scaldarla servono circa 6 kW. Il generatore scelto basta: avanzano 2 kW.");
    expect(frase("termico", { termico: { ...casa, potenzaGeneratoreKw: 5 } }).risposta)
      .toBe("Per scaldarla servono circa 6 kW. Il generatore scelto non basta: mancano 1 kW.");
  });
  it("raffrescamento", () => {
    expect(frase("raffrescamento", { raffrescamento: { superficieMq: 100, caricoSensibileWmq: 50, caricoLatenteWmq: 10, potenzaFrigoriferaKw: 7 } }).risposta)
      .toBe("Per raffrescarla servono circa 6 kW. La macchina scelta basta: avanzano 1 kW.");
  });
  it("acqua del circuito", () => {
    expect(frase("idronico", { idronico: { potenzaKw: 6, deltaTK: 5, velocitaMS: 0.5 } }).risposta)
      .toMatch(/^Devono girare 10\d\d litri all’ora: il tubo vuole circa 2\d mm di diametro interno\.$/);
  });
  it("acqua calda", () => {
    expect(frase("acs", { acs: acqua }).risposta).toMatch(/^Serve un serbatoio di almeno 120 litri; per scaldarlo nel tempo scelto ci vogliono 1,7 kW\.$/);
  });
  it("aria", () => {
    expect(frase("aria", { aria: { volumeM3: 270, ricambiOra: 0.5, velocitaMS: 3 } }).risposta)
      .toMatch(/^Vanno mossi 135 metri cubi d’aria all’ora: il canale vuole circa 1\d\d mm di diametro\.$/);
  });
  it("cavo e interruttore: dice se vanno bene e se no lo dice", () => {
    const bene = frase("elettrico", { elettrico: cavo }), male = frase("elettrico", { elettrico: { ...cavo, interruttoreA: 10 } });
    expect(bene).toMatchObject({ stato: "calcolato", mancanti: [] });
    expect(bene.risposta).toMatch(/^Nel cavo passano 13 A e si perde il 1,3% della tensione: con questi dati cavo e interruttore vanno bene\.$/);
    expect(male.stato).toBe("da_rivedere");
    expect(male.risposta).toMatch(/così non va\.$/);
  });
  it("pannelli e inverter: dice se vanno bene e se no lo dice", () => {
    const bene = frase("fotovoltaico", { fotovoltaico: pannelli }), male = frase("fotovoltaico", { fotovoltaico: { ...pannelli, potenzaMaxDcKw: 3 } });
    expect(bene).toMatchObject({ stato: "calcolato", mancanti: [] });
    expect(bene.risposta).toBe("10 pannelli, 4 kWp: con questi dati stanno nei limiti dell’inverter.");
    expect(male.risposta).toBe("10 pannelli, 4 kWp: così non vanno bene per questo inverter.");
  });
  it("finché mancano dati non risponde niente, in nessuna sezione", () => {
    for (const s of calcolaDimensionamentoCasa(base)) expect(rispostaInParole(s), s.nome).toBeNull();
  });
});

describe("le spiegazioni dei campi", () => {
  const campi = [...Object.entries(CAMPI_DIMENSIONAMENTO).flatMap(([s, c]) => c.map((x) => s + "/" + x.campo)),
    ...CAMPI_INVOLUCRO_DIMENSIONAMENTO.map((x) => "termico/" + x.campo)];
  it("parlano solo di campi che esistono", () => {
    expect(Object.keys(AIUTI_CALCOLI).filter((k) => !campi.includes(k))).toEqual([]);
    expect(Object.keys(DOMANDE_CALCOLI).sort()).toEqual(Object.keys(CAMPI_DIMENSIONAMENTO).sort());
  });
  it("facoltativo vuol dire che senza quel dato il calcolo si chiude lo stesso", () => {
    const facoltativi = Object.entries(CAMPI_DIMENSIONAMENTO).flatMap(([s, c]) => c.filter(campoFacoltativo).map((x) => s + "/" + x.campo));
    expect(facoltativi.sort()).toEqual(["acs/volumeSceltoLitri", "aria/portataSceltaM3h", "elettrico/disponibilitaKw", "elettrico/potenzaWallboxKw",
      "raffrescamento/potenzaFrigoriferaKw", "termico/potenzaGeneratoreKw"]);
    expect(frase("elettrico", { elettrico: cavo }).mancanti).toEqual([]);
    expect(frase("acs", { acs: acqua }).mancanti).toEqual([]);
  });
});
