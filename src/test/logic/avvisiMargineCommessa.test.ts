import { expect, it } from "vitest";
import { annullateNonRifatte } from "@/lib/orders/impegniAcquisti";
import { pesoNettoOrdini } from "@/lib/orders/verificheMargine";

const ordini = [{ id: "o", subtotal: 1000 }];
const annullato = { id: "k", purchase_order_id: "o", amount: 0, fatture: [{ data: "2026-01-10", imponibile: 400 }] };
const nota = { company_cost_id: "k", imponibile_totale: -400, data_fattura: "2026-02-01" };

it("segnala la fattura annullata e non rifatta", () => {
  expect(annullateNonRifatte(ordini, [annullato], [], [nota])).toEqual([{ id: "o", importo: 400 }]);
});
it("tace se la fattura è stata rifatta, o segnala solo la parte che manca", () => {
  const nuova = (amount: number) => ({ id: "k2", purchase_order_id: "o", amount, fatture: [{ data: "2026-02-03", imponibile: amount }] });
  expect(annullateNonRifatte(ordini, [annullato, nuova(400)], [], [nota])).toEqual([]);
  expect(annullateNonRifatte(ordini, [annullato, nuova(150)], [], [nota])).toEqual([{ id: "o", importo: 250 }]);
});
it("tace su un reso parziale e quando l'ordine è già coperto da altri costi", () => {
  expect(annullateNonRifatte(ordini, [{ ...annullato, amount: 300 }], [], [{ ...nota, imponibile_totale: -100 }])).toEqual([]);
  expect(annullateNonRifatte(ordini, [annullato, { id: "k2", purchase_order_id: "o", amount: 1000, fatture: [{ data: "2026-01-01", imponibile: 1000 }] }], [], [nota])).toEqual([]);
});
it("peso degli ordini: toglie i resi dei loro articoli e non indovina quelli condivisi", () => {
  const righe = [{ order_item_id: "a", purchase_order_id: "1" }, { order_item_id: "b", purchase_order_id: "2" }];
  const resi = new Map([["a", 554.3], ["b", 10]]);
  expect(pesoNettoOrdini(5459.9, new Set(["1"]), righe, resi)).toBe(4905.6);
  expect(pesoNettoOrdini(5459.9, new Set(["1"]), [...righe, { order_item_id: "a", purchase_order_id: "2" }], resi)).toBeNull();
});
