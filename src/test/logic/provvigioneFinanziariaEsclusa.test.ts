import { describe, expect, it } from "vitest";
import { calculateDraftAmounts } from "@/components/orders/OrderCommissionsOverview";

type Commessa = Parameters<typeof calculateDraftAmounts>[0]["order"];
const commessa = (extra: Record<string, unknown> = {}) => ({
  id: "o1", total_amount: 10000, vat_rate: 22, payment_type: "financing", financing_cost: 0, financing_cost_mode: null, variazioni: [],
  installments: [
    { type: "deposit", amount: 2440, is_paid: true, position: 0 },
    { type: "financing", amount: 6100, is_paid: true, position: 1 },
    { type: "balance", amount: 3660, is_paid: false, position: 2 },
  ], ...extra,
}) as unknown as Commessa;
const calcola = (order: Commessa, type: "percentage_collected" | "percentage_sold" = "percentage_collected") =>
  calculateDraftAmounts({ order, type, value: 5, bonus: 0, deduction: 0 });

// Il calcolo vero nel database lascia fuori la rata della finanziaria: l'anteprima mostrava 350 € invece di 100.
describe("anteprima della provvigione sull'incassato", () => {
  it("non conta la rata pagata dalla finanziaria", () => {
    const r = calcola(commessa());
    expect(r.collectedAmount).toBeCloseTo(2000, 2);
    expect(r.gross).toBe(100);
  });
  it("il saldo resta il residuo dopo la finanziaria, non assorbe la sua quota", () => {
    const o = commessa(); (o as unknown as { installments: Array<{ is_paid: boolean }> }).installments[2].is_paid = true;
    expect(calcola(o).collectedAmount).toBeCloseTo(5000, 2);
  });
  it("con la sola finanziaria pagata non matura niente", () => {
    const o = commessa(); (o as unknown as { installments: Array<{ is_paid: boolean }> }).installments[0].is_paid = false;
    expect(calcola(o).gross).toBe(0);
  });
  it("la provvigione sul venduto non cambia", () => {
    expect(calcola(commessa(), "percentage_sold").gross).toBe(500);
  });
});
