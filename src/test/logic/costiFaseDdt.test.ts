import { expect, it } from "vitest";
import { acquistiPerFase, type CostoDdt } from "@/lib/orders/costiFaseDdt";
import { economiaFasi } from "@/lib/orders/economiaFasi";

const ordine = { id: "acquisto", order_item_id: "r", quantity: 20, line_total: 200 };
const definitivo = { acquisto: "acquisto", quantita: 20, importo: 220 };
const calcola = (valori: CostoDdt[]) => economiaFasi({
  fasi: [{ id: "A" }, { id: "B" }], assegnazioni: [], movimenti: [],
  righe: [{ id: "r", phase_id: "A", quantity: 40, unit_price: 0, discount_percent: 0, purchase_price: 10, standard_cost: 0 }],
  acquisti: acquistiPerFase([ordine], valori),
  posaPerFase: new Map([["r", new Map<string | null, number>([["B", 20]])]]),
});

it("sostituisce 200 con 220 solo nella fase dei 20 pezzi usati e conserva il prezzo concordato", () => {
  expect(calcola([]).totaleFasi.consuntivo.materiali).toBe(200);
  const e = calcola([definitivo]);
  expect(e.perFase.get("A")!.consuntivo.materiali).toBe(0);
  expect(e.perFase.get("B")!.consuntivo.materiali).toBe(220);
  expect(e.totaleFasi.consuntivo.materiali).toBe(220);
  expect(ordine.line_total).toBe(200);
});
it("non applica prezzi di un altro acquisto, quantità obsolete o valori ambigui", () => {
  for (const valori of [[{ ...definitivo, acquisto: "altra" }], [{ ...definitivo, quantita: 10 }],
      [definitivo, definitivo], [{ ...definitivo, importo: -1 }]]) {
    expect(calcola(valori).totaleFasi.consuntivo.materiali).toBe(200);
  }
});
