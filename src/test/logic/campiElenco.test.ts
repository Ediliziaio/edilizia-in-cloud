import { describe, expect, it } from "vitest";
import {
  campiDellElenco,
  colonnaDelCampo,
  campoDellaColonna,
  operatoriDelTipo,
  ordinabileCampo,
  regolaCampoCompleta,
  regolaVuota,
  rigaPassaRegole,
  testoCampo,
  totaliCampi,
  valoriDelCampo,
  type RegolaCampo,
} from "@/lib/campo/campiElenco";
import { SCHEMA_COME_OGGI, type CampoModulo, type ModuloSchema, type TipoCampo } from "../../../supabase/functions/_shared/moduliCantiere";

const campo = (p: Partial<CampoModulo> & { chiave: string; tipo: TipoCampo }): CampoModulo => ({
  etichetta: p.chiave, obbligatorio: false, chi: "tutti", ditte: "tutti", quando: "sempre",
  livello: "rapportino", stampa: "interno", ...p,
});
const schema = (campi: CampoModulo[]): ModuloSchema => ({ ...SCHEMA_COME_OGGI, campi });
const valore = (chiave: string, v: unknown, extra: Record<string, unknown> = {}) =>
  ({ chiave, etichetta: chiave, tipo: "text", valore: v, stampa: "interno", ...extra });

describe("campiDellElenco", () => {
  /* L'unione col lotto 4 (08/12/2026): i campi del modulo hanno tre livelli, l'elenco ne offre due.
     Il valore di un campo `riga_materiale` sta in `materiali_usati[].campi`, non in `campi_extra`:
     una sua colonna qui sarebbe vuota su ogni rapportino. */
  it("un campo sulla riga di materiale non si offre all'elenco", () => {
    const campi = campiDellElenco(schema([
      campo({ chiave: "mq", etichetta: "Mq", tipo: "number" }),
      campo({ chiave: "lotto", etichetta: "Lotto", tipo: "text", livello: "riga_materiale" }),
    ]));
    expect(campi.map((c) => c.chiave)).toEqual(["mq"]);
  });

  it("prende i campi del modulo nell'ordine dell'azienda, gli archiviati in coda", () => {
    const campi = campiDellElenco(schema([
      campo({ chiave: "vecchio", tipo: "text", archiviato: true }),
      campo({ chiave: "mq", tipo: "number", unita: "mq", etichetta: "Mq posati" }),
    ]));
    expect(campi.map((c) => c.chiave)).toEqual(["mq", "vecchio"]);
    expect(campi[0]).toMatchObject({ etichetta: "Mq posati", unita: "mq", tipo: "number" });
    expect(campi[1].archiviato).toBe(true);
  });

  it("tiene la colonna di un campo che il modulo non ha più: il valore sta nel documento", () => {
    const campi = campiDellElenco(schema([]), [
      { campi_extra: [valore("sparito", "ok", { etichetta: "Sparito", unita: "pz" })] },
    ]);
    expect(campi).toHaveLength(1);
    expect(campi[0]).toMatchObject({ chiave: "sparito", etichetta: "Sparito", unita: "pz", fuoriModulo: true });
  });

  it("riconosce per fase un campo fuori dal modulo che ha valori con la fase", () => {
    const campi = campiDellElenco(schema([]), [
      { campi_extra: [valore("x", "a"), valore("x", "b", { phase_id: "f1", fase_nome: "Posa" })] },
    ]);
    expect(campi[0].livello).toBe("fase");
  });

  it("senza modulo e senza valori non c'è nessun campo", () => {
    expect(campiDellElenco(undefined)).toEqual([]);
  });

  it("la chiave della colonna si legge in entrambi i versi", () => {
    expect(campoDellaColonna(colonnaDelCampo("mq"))).toBe("mq");
    expect(campoDellaColonna("giorno")).toBeNull();
  });
});

describe("la cella e l'ordinamento", () => {
  const riga = { campi_extra: [
    { ...valore("mq", 12, { tipo: "number", unita: "mq", phase_id: "f1", fase_nome: "Fondazioni" }) },
    { ...valore("mq", 3, { tipo: "number", unita: "mq", phase_id: "f2", fase_nome: "Posa" }) },
  ] };

  it("mette insieme i valori delle fasi, ognuno con la sua fase", () => {
    expect(testoCampo(valoriDelCampo(riga, "mq"))).toBe("12 mq (Fondazioni) · 3 mq (Posa)");
  });

  it("un numero per fase si ordina sulla somma", () => {
    expect(ordinabileCampo(valoriDelCampo(riga, "mq"), "number")).toBe(15);
  });

  it("un sì/no si ordina sul numero dei sì, il testo sul testo, il vuoto è nullo", () => {
    const sino = [valore("s", true, { tipo: "boolean" }), valore("s", false, { tipo: "boolean" })] as never;
    expect(ordinabileCampo(sino, "boolean")).toBe(1);
    expect(ordinabileCampo([valore("t", "Zeta")] as never, "text")).toBe("Zeta");
    expect(ordinabileCampo([], "number")).toBeNull();
  });
});

describe("gli operatori dipendono dal tipo", () => {
  it("intervallo per numeri e date, uguale per scelte e sì/no, contiene per il testo", () => {
    expect(operatoriDelTipo("number")[0]).toBe("tra");
    expect(operatoriDelTipo("date")[0]).toBe("tra");
    expect(operatoriDelTipo("select")).toEqual(["uguale", "diverso", "vuoto", "non_vuoto"]);
    expect(operatoriDelTipo("boolean")).toEqual(["uguale", "diverso"]);
    expect(operatoriDelTipo("textarea")[0]).toBe("contiene");
  });

  it("una regola senza valore non è completa, un operatore senza valore sì", () => {
    expect(regolaCampoCompleta(regolaVuota("t", "text"), "text")).toBe(false);
    expect(regolaCampoCompleta({ chiave: "t", operatore: "contiene", valore: "  " }, "text")).toBe(false);
    expect(regolaCampoCompleta({ chiave: "t", operatore: "vuoto", valore: "" }, "text")).toBe(true);
  });

  it("l'intervallo si accontenta di un estremo, ma vuole un numero o una data vera", () => {
    expect(regolaCampoCompleta({ chiave: "n", operatore: "tra", valore: "10", valore2: "" }, "number")).toBe(true);
    expect(regolaCampoCompleta({ chiave: "n", operatore: "tra", valore: "", valore2: "venti" }, "number")).toBe(false);
    expect(regolaCampoCompleta({ chiave: "d", operatore: "tra", valore: "2026-12-01", valore2: "" }, "date")).toBe(true);
    expect(regolaCampoCompleta({ chiave: "d", operatore: "tra", valore: "01/12/2026", valore2: "" }, "date")).toBe(false);
  });

  it("un operatore che non appartiene al tipo non si applica", () => {
    expect(regolaCampoCompleta({ chiave: "n", operatore: "contiene", valore: "1" }, "number")).toBe(false);
  });
});

describe("rigaPassaRegole", () => {
  const tipi: Record<string, TipoCampo> = {
    nota: "text", scelta: "select", tante: "multiselect", si: "boolean", mq: "number", quando: "date",
  };
  const tipoDi = (k: string) => tipi[k];
  const passa = (campiExtra: unknown[], regole: RegolaCampo[]) => rigaPassaRegole({ campi_extra: campiExtra }, regole, tipoDi);

  it("contiene cerca tutte le parole, senza badare a maiuscole", () => {
    const riga = [valore("nota", "Muro Da Rifare")];
    expect(passa(riga, [{ chiave: "nota", operatore: "contiene", valore: "muro rifare" }])).toBe(true);
    expect(passa(riga, [{ chiave: "nota", operatore: "contiene", valore: "muro nuovo" }])).toBe(false);
    expect(passa(riga, [{ chiave: "nota", operatore: "non_contiene", valore: "muro" }])).toBe(false);
  });

  it("uguale e diverso sulle scelte; «diverso» prende anche chi non l'ha compilato", () => {
    const riga = [valore("scelta", "Rosso", { tipo: "select" })];
    expect(passa(riga, [{ chiave: "scelta", operatore: "uguale", valore: "rosso" }])).toBe(true);
    expect(passa(riga, [{ chiave: "scelta", operatore: "diverso", valore: "Rosso" }])).toBe(false);
    expect(passa([], [{ chiave: "scelta", operatore: "diverso", valore: "Rosso" }])).toBe(true);
    expect(passa([], [{ chiave: "scelta", operatore: "uguale", valore: "Rosso" }])).toBe(false);
  });

  it("una scelta multipla è uguale se contiene quella voce", () => {
    const riga = [valore("tante", ["A", "B"], { tipo: "multiselect" })];
    expect(passa(riga, [{ chiave: "tante", operatore: "uguale", valore: "b" }])).toBe(true);
    expect(passa(riga, [{ chiave: "tante", operatore: "uguale", valore: "C" }])).toBe(false);
    expect(passa(riga, [{ chiave: "tante", operatore: "contiene", valore: "A" }])).toBe(true);
  });

  it("il sì/no si filtra con sì e no", () => {
    expect(passa([valore("si", true, { tipo: "boolean" })], [{ chiave: "si", operatore: "uguale", valore: "si" }])).toBe(true);
    expect(passa([valore("si", false, { tipo: "boolean" })], [{ chiave: "si", operatore: "uguale", valore: "si" }])).toBe(false);
    expect(passa([valore("si", false, { tipo: "boolean" })], [{ chiave: "si", operatore: "uguale", valore: "no" }])).toBe(true);
  });

  it("l'intervallo sui numeri accetta la virgola e un estremo solo", () => {
    const riga = [valore("mq", 12.5, { tipo: "number" })];
    expect(passa(riga, [{ chiave: "mq", operatore: "tra", valore: "10", valore2: "20" }])).toBe(true);
    expect(passa(riga, [{ chiave: "mq", operatore: "tra", valore: "12,6", valore2: "" }])).toBe(false);
    expect(passa(riga, [{ chiave: "mq", operatore: "tra", valore: "", valore2: "12,5" }])).toBe(true);
  });

  it("un campo per fase passa se passa almeno una fase", () => {
    const riga = [
      valore("mq", 40, { tipo: "number", phase_id: "f1" }),
      valore("mq", 12, { tipo: "number", phase_id: "f2" }),
    ];
    expect(passa(riga, [{ chiave: "mq", operatore: "tra", valore: "10", valore2: "20" }])).toBe(true);
  });

  it("l'intervallo sulle date confronta i giorni", () => {
    const riga = [valore("quando", "2026-12-05", { tipo: "date" })];
    expect(passa(riga, [{ chiave: "quando", operatore: "tra", valore: "2026-12-01", valore2: "2026-12-31" }])).toBe(true);
    expect(passa(riga, [{ chiave: "quando", operatore: "tra", valore: "2026-12-06", valore2: "" }])).toBe(false);
  });

  it("vuoto e compilato", () => {
    expect(passa([], [{ chiave: "nota", operatore: "vuoto", valore: "" }])).toBe(true);
    expect(passa([valore("nota", "x")], [{ chiave: "nota", operatore: "vuoto", valore: "" }])).toBe(false);
    expect(passa([valore("nota", "x")], [{ chiave: "nota", operatore: "non_vuoto", valore: "" }])).toBe(true);
  });

  it("più regole valgono tutte insieme; una regola su un campo che non si conosce non filtra", () => {
    const riga = [valore("nota", "muro"), valore("mq", 5, { tipo: "number" })];
    expect(passa(riga, [
      { chiave: "nota", operatore: "contiene", valore: "muro" },
      { chiave: "mq", operatore: "tra", valore: "10", valore2: "" },
    ])).toBe(false);
    expect(passa(riga, [{ chiave: "ignoto", operatore: "contiene", valore: "x" }])).toBe(true);
  });
});

describe("totaliCampi", () => {
  const campi = campiDellElenco(schema([
    campo({ chiave: "mq", tipo: "number", unita: "mq", etichetta: "Mq" }),
    campo({ chiave: "ok", tipo: "boolean", etichetta: "Sicurezza" }),
    campo({ chiave: "nota", tipo: "text" }),
  ]));
  const riga = (stato: string, extra: unknown[], annullato?: string) =>
    ({ stato, campi_extra: extra, ...(annullato ? { annullato_at: annullato } : {}) });

  it("somma i numeri di tutte le fasi e conta i sì, dicendo su quanti documenti", () => {
    const totali = totaliCampi([
      riga("approvato", [valore("mq", 10, { tipo: "number" }), valore("ok", true, { tipo: "boolean" })]),
      riga("inviato", [
        valore("mq", 2, { tipo: "number", phase_id: "f1" }),
        valore("mq", 3, { tipo: "number", phase_id: "f2" }),
        valore("ok", false, { tipo: "boolean" }),
      ]),
    ], campi);
    expect(totali).toEqual([
      { chiave: "mq", etichetta: "Mq", tipo: "number", unita: "mq", documenti: 2, totale: 15 },
      { chiave: "ok", etichetta: "Sicurezza", tipo: "boolean", documenti: 2, totale: 1 },
    ]);
  });

  it("le bozze, i rifiutati e gli annullati non contano, e i campi non sommabili non compaiono", () => {
    expect(totaliCampi([
      riga("bozza", [valore("mq", 100, { tipo: "number" })]),
      riga("rifiutato", [valore("mq", 100, { tipo: "number" })]),
      riga("approvato", [valore("mq", 100, { tipo: "number" })], "2026-12-01"),
      riga("approvato", [valore("nota", "lungo")]),
    ], campi)).toEqual([]);
  });

  it("senza campi sommabili non c'è niente da mostrare", () => {
    expect(totaliCampi([riga("approvato", [valore("nota", "x")])], campiDellElenco(schema([campo({ chiave: "nota", tipo: "text" })])))).toEqual([]);
  });
});
