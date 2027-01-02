import { describe, expect, it } from "vitest";

import { condizioniCosto, validateCostFormData } from "@/hooks/useCompanyCostsMutations";
import { aliquotaCosto, generaCsvCosti, buildEmployeeCosts, buildOrderItemCosts, buildMonthlyDistribution } from "@/lib/costsUtils";
import { addMonths, format, startOfMonth } from "date-fns";

describe("company costs derived from order items", () => {
  it("usa le date attese degli acconti e dei saldi come scadenze", () => {
    const [deposit, balance] = buildOrderItemCosts([
      {
        id: "item-1",
        name: "Infissi PVC",
        quantity: 1,
        purchase_price: 1000,
        payment_method: "50_50",
        supplier_id: "supplier-1",
        deposit_amount: 500,
        deposit_expected_date: "2026-05-10",
        deposit_paid: false,
        deposit_paid_date: null,
        balance_amount: 500,
        balance_expected_date: "2026-06-10",
        balance_paid: false,
        balance_paid_date: null,
        supplier: { name: "Fornitore A", vat_rate: 22 },
        order: { id: "order-1", order_code: "ORD-001" },
      },
    ]);

    expect(deposit.due_date).toBe("2026-05-10");
    expect(balance.due_date).toBe("2026-06-10");
  });

  it("usa la scadenza saldo anche per i pagamenti singoli non pagati", () => {
    const [singlePayment] = buildOrderItemCosts([
      {
        id: "item-2",
        name: "Porta blindata",
        quantity: 2,
        purchase_price: 750,
        payment_method: "bonifico",
        supplier_id: "supplier-2",
        balance_expected_date: "2026-07-15",
        is_paid: false,
        paid_date: null,
        supplier: { name: "Fornitore B", vat_rate: 10 },
        order: { id: "order-2", order_code: "ORD-002" },
      },
    ]);

    expect(singlePayment.amount).toBe(1500);
    expect(singlePayment.due_date).toBe("2026-07-15");
  });
});

describe("company cost form validation", () => {
  it("non blocca un costo ricorrente senza data fine", () => {
    expect(() =>
      validateCostFormData({
        name: "Affitto ufficio",
        cost_type: "fixed",
        amount: "1200",
        category: "Affitto",
        recurrence: "monthly",
        due_date: "2026-05-31",
        notes: "",
        order_id: "",
        supplier_id: "",
        vat_rate: "22",
        is_gross: false,
        end_date: "",
        recurrence_auto: true,
      }),
    ).not.toThrow();
  });

  it("blocca una data fine ricorrenza precedente alla scadenza", () => {
    expect(() =>
      validateCostFormData({
        name: "Canone software",
        cost_type: "fixed",
        amount: "99",
        category: "Software",
        recurrence: "monthly",
        due_date: "2026-05-31",
        notes: "",
        order_id: "",
        supplier_id: "",
        vat_rate: "22",
        is_gross: false,
        end_date: "2026-04-30",
        recurrence_auto: false,
      }),
    ).toThrow("La data fine contratto non può precedere la prima scadenza.");
  });
});

describe("stipendi sintetici dai dipendenti attivi", () => {
  const emp = {
    id: "emp-1",
    first_name: "Mario",
    last_name: "Rossi",
    gross_salary: 2000,
    inps_rate: 28,
    // due mesi fa: lo storico parte da qui
    created_at: format(addMonths(new Date(), -2), "yyyy-MM-dd"),
  };

  it("senza orizzonte si ferma al mese corrente (viste operative)", () => {
    const rows = buildEmployeeCosts([emp]);
    const meseCorrente = format(startOfMonth(new Date()), "yyyy-MM");
    const mesi = new Set(rows.map((r) => r.due_date.slice(0, 7)));
    expect(mesi.has(meseCorrente)).toBe(true);
    const prossimo = format(addMonths(startOfMonth(new Date()), 1), "yyyy-MM");
    expect(mesi.has(prossimo)).toBe(false);
  });

  it("con orizzonte proietta i mesi FUTURI, non pagati (viste di pianificazione)", () => {
    const rows = buildEmployeeCosts([emp], 3);
    const prossimo = format(addMonths(startOfMonth(new Date()), 1), "yyyy-MM");
    const futuri = rows.filter((r) => r.due_date.slice(0, 7) === prossimo);
    // stipendio + oneri per il mese prossimo
    expect(futuri).toHaveLength(2);
    expect(futuri.every((r) => r.is_paid === false)).toBe(true);
    // 2000 lordo + 1308,20 oneri (operaio edile: INPS 28 della persona, INAIL 8, Cassa Edile 22, TFR 7,41)
    expect(futuri.reduce((s, r) => s + r.amount, 0)).toBe(3308.2);
  });

  it("i mesi chiusi restano presunti pagati, il corrente no", () => {
    const rows = buildEmployeeCosts([emp], 0);
    const meseCorrente = format(startOfMonth(new Date()), "yyyy-MM");
    for (const r of rows) {
      const chiuso = r.due_date.slice(0, 7) < meseCorrente;
      expect(r.is_paid).toBe(chiuso);
    }
  });
});

it("il grafico tiene la stima di contratto nel totale senza creare un pagamento", () => {
  const data = format(new Date(), "yyyy-MM-dd");
  const costo = {id:"c",amount:100,due_date:data,paid_date:data,is_paid:true,cost_type:"fixed"};
  const mesi = buildMonthlyDistribution([costo,
    {...costo,id:"employee-salary-1",amount:2000},
    {...costo,id:"annullato",annullato_il:data},
  ], []);
  expect(mesi.find(m=>m.isCurrent)).toMatchObject({Fissi:2100, PagatoEffettivo:100, Sostenuto:100});
});

it("riapre la spesa conservando dilazione, preavviso zero e quote senza trascinarle sulla successiva", () => {
  const prima = {trigger_evento:"fattura",giorni_dilazione:30,giorni_preavviso:0,allocations:[{order_id:"a",pct:60},{order_id:"b",pct:40}]};
  expect(condizioniCosto(prima)).toEqual(prima);
  expect(condizioniCosto({...prima,allocations:JSON.stringify(prima.allocations)})).toEqual(prima);
  expect(condizioniCosto({})).toEqual({trigger_evento:"data_fissa",giorni_dilazione:0,giorni_preavviso:7,allocations:[]});
  expect(()=>condizioniCosto({allocations:"{"})).toThrow();
});

it("mantiene lo zero IVA esplicito anche con un fornitore al 22%", () => {
  const supplier = { vat_rate: 22 };
  expect(aliquotaCosto({ vat_rate: 0, supplier })).toBe(0);
  expect(aliquotaCosto({ vat_rate: null, supplier })).toBe(22);
});

it("esporta scadenze per giorno, distinguendo annullati e spese senza data", () => {
  const costo = { name: "Spesa", amount: 100, recurrence: "once", due_date: "2027-01-02" };
  const csv = generaCsvCosti([costo, { ...costo, due_date: "2027-01-01" },
    { ...costo, due_date: "9999-12-31" }, { ...costo, annullato_il: "2027-01-01" },
    { ...costo, is_paid: true }], new Date(2027, 0, 2, 18));
  expect(csv).not.toContain("9999");
  expect(csv.split("\n").slice(1).map(r => r.split(";")[9].replaceAll('"', "")))
    .toEqual(["Da pagare", "Scaduto", "Da pianificare", "Annullato", "Pagato"]);
});
