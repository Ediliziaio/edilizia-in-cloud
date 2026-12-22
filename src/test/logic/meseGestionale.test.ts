import { it, expect } from "vitest";
import {
  verificaOre,
  simulaSquadre,
  analizzaCostiVisibili,
  riepilogoMese,
  confrontoMargini,
  confrontoCassa,
  proveCantiere,
  ripartoMese,
} from "@/lib/finance/meseGestionale";
import { movimentiUnici } from "@/lib/costiBankMatch";
import { strutturaStorica } from "@/lib/controlloGestione/strutturaStorica";
import type { CostoVerifica } from "@/lib/finance/verificaCosti";
it("sottrae una sola volta la struttura", () => {
  const ce = { ricavi: 46385.4, costi_var: 5500, costi_fissi: 11942 };
  expect(confrontoMargini(ce, 53653.38)).toMatchObject({
    margine: 4088540,
    risultato: -1276798,
    senzaVendite: -5915338,
    senzaAttivita: -5365338,
  });
  expect(confrontoMargini(ce, 0).copertura).toBeNull();
});
it("non trasforma dati assenti in zero", () => {
  expect(() => riepilogoMese([{ importo_imponibile: null }], [])).toThrow();
  expect(() =>
    riepilogoMese([], [{ importo: null, tipo: "F", source_table: null }]),
  ).toThrow();
});
it("conserva rettifiche e sospesi separati", () => {
  expect(
    riepilogoMese(
      [{ importo_imponibile: 100 }, { importo_imponibile: -20 }],
      [{ importo: 12.34, tipo: null, source_table: "bank_transactions" }],
    ),
  ).toMatchObject({
    ricavi: 80,
    numero: 1,
    sospesi: 1234,
    banca: 1234,
    costi_var: 0,
  });
});
it("esclude annullati e altri mesi", () => {
  const c = {
    id: "a",
    name: "Noleggio",
    category: "Noleggi",
    amount: 1000,
    vat_rate: 22,
    cost_type: "variable",
    is_paid: false,
    order_id: "a",
    due_date: "2026-04-20",
  } as CostoVerifica;
  expect(
    analizzaCostiVisibili(
      6000,
      [
        c,
        { ...c, id: "b", annullato_il: "2026-04-02" },
        { ...c, id: "c", due_date: "2026-03-20" },
      ],
      "2026-04",
    ),
  ).toMatchObject({ costi_var: 1000, numero: 1, sospesi: 100000 });
});
it("riparte centesimi e chiusura senza retrodatare la fattura", () => {
  expect(proveCantiere("2026-12", 53653.38, 980.01)).toEqual({
    senza: 5365338,
    quota: 1730754,
    tardiva: 98001,
    parte: 58801,
    resto: 39200,
  });
});
it("quadra anche quando il mese è ancora aperto", () => {
  const s = strutturaStorica(
    [
      {
        id: "c",
        work_start_date: "2026-04-01",
        work_end_date: "2026-04-10",
        percentuale_avanzamento: 100,
      },
    ],
    [{ dal: "2026-04-01", importo: 100.01 }],
    "2026-04-20",
    new Set(),
  );
  expect(ripartoMese(s, "2026-04")).toMatchObject({
    quadra: true,
    origine: 66.67,
    quote: [{ id: "c", quota: 3334 }],
  });
  expect(ripartoMese(s, "2027-01")).toBeNull();
});
it("non inventa incassi in assenza di movimenti", () => {
  expect(confrontoCassa([], 12345, "2026-04-01").map((x) => x.minimum)).toEqual(
    [12345, 12345],
  );
});
it("conta una sola volta lo stesso ID ma conserva bonifici distinti di pari importo", () => {
  const a = { id: "a", amount: -100 };
  expect(movimentiUnici([a, a, { ...a, id: "b" }])).toHaveLength(2);
});

it("distingue ore non assegnate, personale senza ore e lavoro su due cantieri", () => {
  const addetto: Parameters<typeof verificaOre>[0][number] = {
    lordoMensile: 0,
    costoOrario: 20,
    employeeId: "a",
    rapportini: [],
  };
  const ore = (orderId: string | null, ore_lavorate: number) => ({
    orderId,
    ore_lavorate,
    ore_straordinario: 0,
  });
  expect(
    verificaOre(
      [
        addetto,
        {
          ...addetto,
          employeeId: "b",
          costoOrario: 0,
          rapportini: [ore(null, 4), ore("x", 0)],
        },
        {
          ...addetto,
          employeeId: "c",
          lordoMensile: 1000,
          rapportini: [ore("x", 5), ore("y", 3), ore(null, 1)],
        },
      ],
      { a: "ufficio", b: "operativo", c: "operativo" },
    ),
  ).toMatchObject({
    oreAssegnate: 8,
    oreNonAssegnate: 5,
    senzaOre: 1,
    senzaCommessa: 2,
    ufficioSenzaCommessa: 1,
    operativiSenzaCommessa: 1,
    piuCommesse: 1,
    senzaLordoConTariffa: 1,
    senzaBase: 1,
  });
});
it("simula solo ore residue di operativi senza commessa e separa le approvazioni", () => {
  const ore = (orderId: string | null, stato = "inviato") => ({
    orderId,
    stato,
    ore_lavorate: 8,
    ore_straordinario: 0,
  });
  const addetti = ["a", "b", "c", "d", "e", "f"].map((employeeId) => ({
    employeeId,
    costoOrario: employeeId === "f" ? 0 : 20,
    lordoMensile: 2000,
    oreContrattuali: 20,
    rapportini:
      employeeId === "a"
        ? [ore(null)]
        : employeeId === "c"
          ? [ore("x"), ore("x", "approvato")]
          : [],
  }));
  const ruoli = {
    a: "operativo",
    b: "operativo",
    c: "operativo",
    d: "ufficio",
    f: "operativo",
  } as const;
  expect(verificaOre(addetti, ruoli)).toMatchObject({
    oreApprovate: 8,
    oreInAttesa: 8,
  });
  expect(simulaSquadre(addetti, ruoli, ["x", "y"], 2, 2)).toMatchObject({
    persone: 2,
    ore: 28,
    cent: 56000,
    esclusi: 1,
    righe: [{ ore: 12 }, { ore: 16 }],
  });
  expect(simulaSquadre(addetti, ruoli, [], 2, 2).cent).toBe(0);
});
