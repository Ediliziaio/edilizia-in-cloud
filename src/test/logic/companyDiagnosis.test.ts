import { it, expect, vi } from "vitest";
import {
  sales,
  cash,
  margins,
  jobMargins,
} from "@/lib/admin/diagnosi/indicatori";
import { collect } from "@/lib/admin/diagnosi/fonti";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const today = "2026-12-15";
const due = {
  amount: 100.15,
  paid_amount: 20,
  status: "parziale",
  direction: "entrata",
  tipo: "altro",
  due_date: today,
  is_previsionale: false,
};
it("sposta solo incassi residui, senza modifiche", () => {
  const rows = [
    due,
    { ...due, direction: "uscita", amount: 40 },
    { ...due, due_date: "2026-12-14" },
    { ...due, is_previsionale: true },
    { ...due, due_date: null },
    { ...due, paid_amount: null },
  ];
  expect(cash(rows, today, 30, 30)).toMatchObject({
    net: -2000,
    min: -2000,
    invalid: 1,
    undated: 1,
    lateIn: 8015,
  });
  expect(cash(rows, today, 30, 15)).toMatchObject({ net: 6015, min: -2000 });
  expect(cash(rows, today, 30)).toMatchObject({ net: 6015, min: 0 });
});
it("conversione con data italiana e campioni piccoli", () => {
  const a = {
    status: "won",
    won_at: "2026-12-14T23:05:00Z",
    lost_at: null,
    source: null,
  };
  expect(sales([a], today, 1)).toMatchObject({ rate: 100, delta: null });
  expect(sales([], today, 1).rate).toBeNull();
  expect(
    sales(
      [
        ...Array(20).fill({ ...a, won_at: "2026-12-14" }),
        ...Array(20).fill({ ...a, status: "lost", lost_at: today }),
      ],
      today,
      1,
    ).delta,
  ).toBe(-100);
});
it("pondera le commesse ed esclude dati incompleti", () => {
  const a = {
    preventivo_totale: 100,
    consuntivo: 120,
    margine: -20,
    movimenti_magazzino_senza_costo: 0,
  };
  const rows = [
    a,
    { ...a, preventivo_totale: 300, margine: 180 },
    { ...a, margine: null },
    { ...a, margine: 0 },
    { ...a, movimenti_magazzino_senza_costo: 1 },
    { ...a, consuntivo: 0, margine: 100 },
  ];
  expect(jobMargins(rows, 20)).toMatchObject({
    valid: 2,
    rate: 40,
    loss: 1,
    below: 1,
  });
  expect(jobMargins(rows, 61).below).toBe(2);
});
it("conta solo ultima revisione", () => {
  const a = {
    id: "a",
    created_at: today,
    parent_quote_id: null,
    revision_number: 1,
    status: "accepted",
    totale_costo_interno: 8,
    margine_pct_snapshot: 20,
  };
  expect(
    margins(
      [
        a,
        {
          ...a,
          id: "b",
          parent_quote_id: "a",
          revision_number: 2,
          totale_costo_interno: null,
        },
      ],
      today,
      30,
      20,
    ),
  ).toMatchObject({ valid: 0, total: 1, median: null });
});
it.each(["duplicate", "tenant", "missing"])(
  "blocca pagine %s",
  async (mode) => {
    const a = { company_id: "a", id: "1" };
    await expect(
      collect("a", async () => ({
        data:
          mode === "missing"
            ? []
            : [a, { ...a, company_id: mode === "tenant" ? "b" : "a" }],
        count: 2,
        error: null,
      })),
    ).rejects.toThrow();
  },
);
import { record, trend } from "@/lib/admin/diagnosi/storico";
it("proietta soltanto quando migliora il riferimento", () => {
  expect(trend([1, 2, 3, 4, 5, 6], 1)).toMatchObject({
    estimate: 7,
    error: 0,
    baseline: 1,
    direction: 1,
  });
  expect(trend([0, 5, 0, 5, 0, 5], 1).estimate).toBeNull();
  expect(trend([10, 20, 30, 40, 50, 60], 5, true, true).direction).toBe(-1);
  expect(trend([1, 2, null, 4, 5, 6], 1).estimate).toBeNull();
  expect(trend([1, null], 1).direction).toBeNull();
});
it("aggiorna la giornata una volta, conserva altre aree ed elimina lo storico scaduto", () => {
  expect(
    record({ "2020-01-01": { a: 1 }, [today]: { a: 2, b: 5 } }, today, {
      a: 3,
    }),
  ).toEqual({ [today]: { a: 3, b: 5 } });
});
