import { expect, it } from "vitest";
import { dateRicorrenti } from "../../../supabase/functions/_shared/ricorrenzeCosti";
import { sintesiRicorrenze, prossimaRata } from "@/lib/costi/ricorrenze";
import {
  buildForecastLedger,
  emptyForecastSources,
} from "@/lib/finance/forecastLedger";
const costo = {
  id: "c",
  name: "Affitto",
  amount: 100,
  vat_rate: 0,
  recurrence: "monthly",
  cost_type: "fixed",
  recurrence_end_date: null as string | null,
  recurrence_auto: false,
  is_paid: true,
  due_date: "2012-01-31",
};
it("allinea le date dopo oltre 24 mesi e include l’ultimo giorno", () => {
  expect([
    ...dateRicorrenti(costo.due_date, "monthly", "2024-01-31", "2024-03-31"),
  ]).toEqual(["2024-01-31", "2024-02-29", "2024-03-31"]);
  expect(
    prossimaRata({ ...costo, recurrence_end_date: "2026-03-31" }, "2026-03-31"),
  ).toBe("2026-03-31");
  expect(
    prossimaRata({ ...costo, recurrence_end_date: "2026-03-31" }, "2026-04-01"),
  ).toBeNull();
  expect(
    prossimaRata({ ...costo, due_date: "9999-12-31" }, "2026-01-01"),
  ).toBeNull();
  expect(
    sintesiRicorrenze(
      [
        costo,
        { ...costo, annullato_il: "2026-01-01" },
        { ...costo, recurrence: "weekly" },
      ],
      "2026-02-01",
    ),
  ).toEqual({ attive: 2, mensile: 533, senzaAuto: 2 });
});
it("non perde i mesi 5 e 6 e non incrocia le commesse con lo stesso nome", () => {
  const s = emptyForecastSources();
  s.costs = [
    { ...costo, order_id: "a" },
    {
      ...costo,
      id: "altro",
      order_id: "b",
      recurrence: "once",
      due_date: "2026-03-31",
      is_paid: false,
    },
  ];
  expect(
    buildForecastLedger(s, "2026-02-01").movements.some(
      (r) => r.date === "2026-07-31",
    ),
  ).toBe(false);
  const righe = buildForecastLedger(s, "2026-02-02").movements.filter(
    (r) => r.estimated,
  );
  expect(righe.map((r) => r.date)).toEqual([
    "2026-02-28",
    "2026-03-31",
    "2026-04-30",
    "2026-05-31",
    "2026-06-30",
    "2026-07-31",
  ]);
  expect(righe[1]).toMatchObject({
    orderId: "a",
    href: "/azienda/costi?tab=spese-fisse&costo=c",
  });
});
it("esclude madre annullata e scadenza associata dalla cassa", () => {
  const s = emptyForecastSources();
  s.costs = [{ ...costo, is_paid: false, annullato_il: "2026-01-02" }];
  s.deadlines = [
    {
      id: "d",
      cost_id: "c",
      amount: 100,
      paid_amount: 0,
      due_date: "2026-02-01",
      description: "QA",
      status: "aperta",
      direction: "uscita",
    },
  ];
  expect(buildForecastLedger(s, "2026-01-01").movements).toEqual([]);
  expect(s.costs).toHaveLength(1);
});

it("non ripropone una rata annullata e mantiene la successiva", () => {
  const s = emptyForecastSources();
  s.costs = [
    costo,
    {
      ...costo,
      id: "figlia",
      is_paid: false,
      recurrence: "once",
      due_date: "2026-02-28",
      annullato_il: "2026-02-05",
    },
  ];
  const date = buildForecastLedger(s, "2026-02-01").movements.map(
    (r) => r.date,
  );
  expect(date).not.toContain("2026-02-28");
  expect(date).toContain("2026-03-31");
});

it("SIM26 da dicembre a gennaio, la previsione non duplica le rate già create", () => {
  const s = emptyForecastSources();
  const base = [1350, 980, 640, 185].map((amount, i) => ({
    ...costo,
    id: "canone" + i,
    name: "SIM26 " + i,
    amount,
    vat_rate: 22,
    due_date: "2026-12-" + ["07", "14", "18", "27"][i],
    is_paid: i < 2,
    recurrence_end_date: "2027-11-30",
  }));
  s.costs = base;
  const mese = (m: string) =>
    buildForecastLedger(s, "2026-12-21").movements.filter(
      (r) => r.date?.startsWith(m) && r.direction === "out",
    );
  const gennaio = () => mese("2027-01");
  expect(gennaio()).toHaveLength(4);
  expect(gennaio().every((r) => r.estimated)).toBe(true);
  expect(gennaio().reduce((s, r) => s + r.cents, 0)).toBe(384910);
  s.costs = [
    { ...base[0], recurrence_auto: true },
    ...base.slice(1),
    {
      ...base[0],
      id: "figlia",
      is_paid: false,
      recurrence: "once",
      due_date: "2027-01-07",
    },
  ];
  expect(gennaio()).toHaveLength(4);
  expect(gennaio().filter((r) => r.estimated)).toHaveLength(3);
  expect(gennaio().reduce((s, r) => s + r.cents, 0)).toBe(384910);
  s.costs = [{ ...base[1], recurrence_end_date: "2027-01-14" }];
  expect(gennaio()).toHaveLength(1);
  expect(mese("2027-02")).toHaveLength(0);
});
