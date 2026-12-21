import { it, expect } from "vitest";
import {
  coperturaCedolini,
  controlloBozze,
  molConBozze,
  verificaConsuntivo,
} from "@/lib/finance/controlloAnno";
import { calcolaTotaliCE, SCHEMA_CE } from "@/lib/controlloGestione/budgetCE";
import { strutturaStorica } from "@/lib/controlloGestione/strutturaStorica";
import {
  projectForecast,
  type ForecastMovement,
} from "@/lib/finance/forecastLedger";
import { confrontoMargini, ripartoMese } from "@/lib/finance/meseGestionale";

const dati = {
  employee_id: "a",
  mese: 12,
  stato: "bozza",
  lordo: 2700,
  contributi_datore: 756,
};
it("esclude le bozze dal consuntivo e le stima una volta sola", () => {
  const p = controlloBozze([dati, { ...dati, mese: 11 }], 12);
  expect(p).toMatchObject({
    bozze: 1,
    definitivi: 0,
    tfr: 20000,
    stima: 365600,
  });
  expect(molConBozze(100000, 0, p)).toBe(-265600);
  expect(molConBozze(100000, 500, p)).toBeNull();
  for (const stato of ["emesso", "pagato", "bozza"])
    expect(controlloBozze([dati, { ...dati, stato }], 12).stima).toBeNull();
  expect(controlloBozze([{ ...dati, lordo: null }], 12).stima).toBeNull();
});
it("confronta solo gli addetti del mese ed esclude documenti annullati", () => {
  expect(
    coperturaCedolini(
      [
        { employeeId: "a", lordoMensile: 1350 },
        { employeeId: "b", lordoMensile: 0 },
      ],
      [dati, { ...dati, employee_id: "b", stato: "annullato" }],
      12,
    ),
  ).toEqual({ senza: 1, senzaImporto: 1, doppi: 1 });
});
const meta = {
  anno: 2026,
  company_id: "az",
  mese_da: 12,
  mese_a: 12,
  modalita: "consuntivo",
  has_cedolini: false,
  aliquota_imposte_pct: 0,
  generato_il: "",
};
const voci = SCHEMA_CE.map((v) => ({ ...v, valore: 0 }));
it("rifiuta azienda, periodo, voci mancanti o doppie e segnala scarti di un centesimo", () => {
  const leggi = (v = voci, azienda = "az", mese = 12) =>
    verificaConsuntivo({ meta, voci: v }, azienda, 2026, mese);
  expect(() => leggi(voci, "altra")).toThrow();
  expect(() => leggi(voci, "az", 11)).toThrow();
  expect(() => leggi(voci.slice(1))).toThrow();
  expect(() => leggi([...voci, voci[0]])).toThrow();
  expect(
    leggi(voci.map((v) => (v.codice === "E" ? { ...v, valore: 0.01 } : v)))
      .scarti,
  ).toEqual(["E"]);
});
// Oracolo indipendente in centesimi. Vendite e acquisti in migliaia di euro,
// incassi in euro prima dell'IVA simulata. I due ultimi valori sono MOL e saldo attesi.
const piano = [
  [0, 0, 50000, -14365338, 41134662],
  [200, 75, 0, -1865338, 17619324],
  [300, 120, 180000, 3634662, 8413986],
  [250, 115, 300000, -865338, 13018648],
  [180, 85, 0, -4865338, -11716690],
  [0, 0, 0, -14365338, -11082028],
  [450, 175, 250000, 12834662, -22097366],
  [80, 40, 630000, -10665338, 25157296],
  [300, 140, 80000, 1334662, -288042],
  [320, 120, 300000, 5334662, 906620],
  [290, 170, 320000, -2665338, -1798718],
  [160, 90, 290000, -7665338, 1955944],
];
it("12 mesi con incasso anticipato, ritardi, chiusura, inattività, assunzione e prestito", () => {
  const cash: ForecastMovement[] = [];
  const storico = strutturaStorica(
    [
      {
        id: "a",
        work_start_date: "2026-01-01",
        work_end_date: "2026-05-31",
        percentuale_avanzamento: 100,
      },
      {
        id: "b",
        work_start_date: "2026-07-01",
        work_end_date: "2026-12-31",
        percentuale_avanzamento: 100,
      },
    ],
    [{ dal: "2026-01-01", importo: 53653.38 }],
    "2026-12-31",
    new Set(),
  );
  for (const [i, [vendite, acquisti, incasso, mol]] of piano.entries()) {
    const mese = "2026-" + String(i + 1).padStart(2, "0");
    const add = (direction: "in" | "out", cents: number, day: string) => {
      if (!cents) return;
      cash.push({
        id: String(cash.length),
        description: "Simulazione",
        counterparty: "",
        source: "Simulazione",
        category: "altri",
        direction,
        cents,
        date: mese + "-" + day,
        estimated: false,
        href: "",
      });
    };
    const paghe = i < 6 ? 90000 : 93000;
    add("in", incasso * 110, "10");
    add("out", acquisti * 122000, "15");
    add("out", paghe * 100, "20");
    add("out", 5365338, "25");
    if (i === 5) add("in", 15000000, "01");
    if (i > 5) add("out", 2500000, "28");
    const v = calcolaTotaliCE({
      "01": vendite * 100000,
      "03": acquisti * 100000,
      "06": paghe * 100,
      "08": 5365338,
    });
    expect(v.E).toBe(mol);
    const r = ripartoMese(storico, mese)!;
    expect(r.quadra).toBe(true);
    expect(r.azienda).toBe(i === 5 ? 53653.38 : 0);
    expect(r.quote.map((x) => x.id)).toEqual(
      i === 5 ? [] : [i < 5 ? "a" : "b"],
    );
    expect(
      confrontoMargini(
        {
          ricavi: vendite * 1000,
          costi_var: acquisti * 1000 + paghe,
          costi_fissi: 53653.38,
        },
        r.origine,
      ).risultato,
    ).toBe(mol);
  }
  const proiezione = projectForecast(cash, 50000000, "2026-01-01", 365, 0, {
    delayDays: 0,
    includeEstimates: false,
    includeOverdueExpense: false,
    includeOverdueIncome: false,
    includeVatEstimates: false,
  });
  const chiusure = proiezione.days.filter(
    (g, i, arr) => g.date.slice(0, 7) !== arr[i + 1]?.date.slice(0, 7),
  );
  expect(chiusure.map((g) => g.balance)).toEqual(piano.map((r) => r[4]));
});
