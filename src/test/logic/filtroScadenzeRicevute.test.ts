import { describe, expect, it } from "vitest";
import {
  corrispondeScadenze, FILTRO_SCADENZE_VUOTO, filtroScadenzeSpento, mesePiu,
  mesiDelleScadenze, nomeMese, rateScadenza, scadenzeAttive, type FiltroScadenze,
} from "@/lib/fatturazione/filtroScadenzeRicevute";

const OGGI = "2026-12-01";
const filtro = (parti: Partial<FiltroScadenze> = {}): FiltroScadenze => ({ ...FILTRO_SCADENZE_VUOTO, ...parti });

// Una fattura con due rate: bonifico a novembre, RiBa a gennaio.
const MISTA = [
  { scadenza: "2026-11-30", modalita: "MP05", importo: 1000 },
  { scadenza: "2027-01-31", modalita: "MP12", importo: 1000, pagata_il: "2027-01-30" },
];
const RIBA_NOVEMBRE = [{ scadenza: "2026-11-30", modalita: "MP12", importo: 500 }];

describe("rate del piano di pagamento", () => {
  it("legge data, modalità in parole, importo e pagamento", () => {
    expect(rateScadenza(RIBA_NOVEMBRE)).toEqual([
      { scadenza: "2026-11-30", modalita: "RiBa", importo: 500, pagataIl: null },
    ]);
  });
  it("un piano assente o rovinato non rompe niente", () => {
    expect(rateScadenza(null)).toEqual([]);
    expect(rateScadenza("{rotto")).toEqual([]);
    expect(rateScadenza([null, 3])).toEqual([]);
  });
  it("una data senza senso vale come rata senza scadenza", () => {
    expect(rateScadenza([{ scadenza: "30/11/2026" }])[0].scadenza).toBeNull();
  });
});

describe("modalità e periodo sulla stessa rata", () => {
  it("«RiBa a novembre» non prende la fattura col bonifico a novembre e la RiBa a gennaio", () => {
    expect(corrispondeScadenze(MISTA, filtro({ modo: "mesi", mesi: ["2026-11"], metodo: "RiBa" }), OGGI)).toBe(false);
  });
  it("la prende se la RiBa è davvero quella di novembre", () => {
    expect(corrispondeScadenze(RIBA_NOVEMBRE, filtro({ modo: "mesi", mesi: ["2026-11"], metodo: "RiBa" }), OGGI)).toBe(true);
  });
  it("senza modalità basta la scadenza nel periodo", () => {
    expect(corrispondeScadenze(MISTA, filtro({ modo: "mesi", mesi: ["2026-11"] }), OGGI)).toBe(true);
  });
  it("senza periodo basta la modalità, come prima", () => {
    expect(corrispondeScadenze(MISTA, filtro({ metodo: "RiBa" }), OGGI)).toBe(true);
    expect(corrispondeScadenze(MISTA, filtro({ metodo: "MAV" }), OGGI)).toBe(false);
  });
});

describe("più periodi insieme", () => {
  it("due mesi scelti prendono le fatture di entrambi", () => {
    const f = filtro({ modo: "mesi", mesi: ["2026-11", "2027-01"] });
    expect(corrispondeScadenze(RIBA_NOVEMBRE, f, OGGI)).toBe(true);
    expect(corrispondeScadenze([{ scadenza: "2027-01-10" }], f, OGGI)).toBe(true);
    expect(corrispondeScadenze([{ scadenza: "2026-12-10" }], f, OGGI)).toBe(false);
  });
  it("l'intervallo tiene dentro gli estremi", () => {
    const f = filtro({ modo: "intervallo", da: "2026-11-30", a: "2026-11-30" });
    expect(corrispondeScadenze(RIBA_NOVEMBRE, f, OGGI)).toBe(true);
    expect(corrispondeScadenze([{ scadenza: "2026-12-01" }], f, OGGI)).toBe(false);
  });
  it("un intervallo aperto da un lato vale comunque", () => {
    expect(corrispondeScadenze([{ scadenza: "2028-05-01" }], filtro({ modo: "intervallo", da: "2027-01-01" }), OGGI)).toBe(true);
    expect(corrispondeScadenze([{ scadenza: "2028-05-01" }], filtro({ modo: "intervallo", a: "2027-01-01" }), OGGI)).toBe(false);
  });
});

describe("senza scadenza e scadute", () => {
  it("«senza scadenza» prende i piani vuoti e le rate senza data", () => {
    expect(corrispondeScadenze(null, filtro({ modo: "senza" }), OGGI)).toBe(true);
    expect(corrispondeScadenze([{ importo: 100 }], filtro({ modo: "senza" }), OGGI)).toBe(true);
    expect(corrispondeScadenze(RIBA_NOVEMBRE, filtro({ modo: "senza" }), OGGI)).toBe(false);
  });
  it("«senza scadenza» con la modalità chiede che quella modalità ci sia", () => {
    expect(corrispondeScadenze([{ modalita: "MP12" }], filtro({ modo: "senza", metodo: "RiBa" }), OGGI)).toBe(true);
    expect(corrispondeScadenze([{ modalita: "MP05" }], filtro({ modo: "senza", metodo: "RiBa" }), OGGI)).toBe(false);
  });
  it("«scadute» guarda il giorno di oggi, che non è scaduto", () => {
    expect(corrispondeScadenze([{ scadenza: "2026-11-30" }], filtro({ modo: "scadute" }), OGGI)).toBe(true);
    expect(corrispondeScadenze([{ scadenza: OGGI }], filtro({ modo: "scadute" }), OGGI)).toBe(false);
  });
});

describe("solo rate non pagate", () => {
  it("la rata già pagata non fa passare la fattura", () => {
    const f = filtro({ modo: "mesi", mesi: ["2027-01"], soloNonPagate: true });
    expect(corrispondeScadenze(MISTA, f, OGGI)).toBe(false);
    expect(corrispondeScadenze(MISTA, { ...f, soloNonPagate: false }, OGGI)).toBe(true);
  });
});

describe("il filtro spento non taglia niente", () => {
  it("vuoto, mesi senza spunte o intervallo senza estremi passano tutto", () => {
    for (const f of [filtro(), filtro({ modo: "mesi" }), filtro({ modo: "intervallo" })]) {
      expect(filtroScadenzeSpento(f)).toBe(true);
      expect(corrispondeScadenze(RIBA_NOVEMBRE, f, OGGI)).toBe(true);
      expect(scadenzeAttive(f)).toBe(0);
    }
  });
  it("conta una condizione per periodo, modalità e rate non pagate", () => {
    expect(scadenzeAttive(filtro({ modo: "scadute" }))).toBe(1);
    expect(scadenzeAttive(filtro({ modo: "scadute", metodo: "RiBa", soloNonPagate: true }))).toBe(3);
  });
});

describe("mesi da mostrare nella scelta", () => {
  it("solo quelli con scadenze, una volta sola, dal più recente", () => {
    expect(mesiDelleScadenze([RIBA_NOVEMBRE, MISTA, null, [{ importo: 5 }]]))
      .toEqual(["2027-01", "2026-11"]);
  });
});

describe("etichette dei mesi", () => {
  it("scrive il mese in italiano", () => expect(nomeMese("2026-11")).toBe("novembre 2026"));
  it("un valore inatteso torna com'è", () => expect(nomeMese("quando?")).toBe("quando?"));
  it("il mese prossimo passa l'anno", () => {
    expect(mesePiu("2026-12-01", 1)).toBe("2027-01");
    expect(mesePiu("2026-11-30", 1)).toBe("2026-12");
  });
});
