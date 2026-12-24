import { describe, expect, it } from "vitest";
import { economiaFasi, valorizzaRighe, type MovimentoMagazzino } from "@/lib/orders/economiaFasi";
import { costiVociCollegati } from "@/lib/marginalita/costiVociCollegati";

/**
 * L'ordine di una commessa è un suo costo per intero. Se la merce entra in magazzino e poi va in
 * cantiere, il prelievo è la stessa merce: non si paga due volte. Gli stessi numeri provati sul
 * database con 20300125090000 (30 mq a 20 €, prelievi di 10 e di 25).
 */
const ordine = [{ order_item_id: "gres", quantity: 30, line_total: 600 }];
const arrivo: MovimentoMagazzino = { order_item_id: null, stock_item_id: "s1", movement_type: "carico", quantity: 30, unit_cost: 20, rientro_commessa: false };
const prelievo = (quantity: number, phase_id: string | null = null, altro: Partial<MovimentoMagazzino> = {}): MovimentoMagazzino =>
  ({ order_item_id: null, stock_item_id: "s1", phase_id, movement_type: "scarico", quantity, unit_cost: 20, rientro_commessa: false, ...altro });
const materiali = (movimenti: MovimentoMagazzino[], fase: string | null = null) => {
  const e = economiaFasi({
    fasi: [{ id: "posa", importo_venduto: 1000 }, { id: "bagno", importo_venduto: 1000 }],
    righe: [{ id: "gres", phase_id: "posa", quantity: 30, unit_price: null, discount_percent: null, purchase_price: 20, standard_cost: null }],
    assegnazioni: [], acquisti: ordine, movimenti,
  });
  return fase ? e.perFase.get(fase)!.consuntivo.materiali : e.totaleFasi.consuntivo.materiali + e.senzaFase.consuntivo.materiali;
};

describe("merce ordinata per la commessa e passata dal magazzino", () => {
  it("il prelievo non si somma all'ordine", () => {
    expect(materiali([])).toBe(600);
    expect(materiali([arrivo])).toBe(600);
    expect(materiali([arrivo, prelievo(10)])).toBe(600);
    expect(materiali([arrivo, prelievo(30)])).toBe(600);
  });

  it("chi preleva più dell'ordine paga solo l'eccedenza", () => {
    expect(materiali([arrivo, prelievo(10), prelievo(25)])).toBeCloseTo(700, 2);
  });

  it("l'eccedenza resta sulla lavorazione dichiarata", () => {
    // 35 mq prelevati, 30 dell'ordine: ne restano 5 da pagare, in proporzione tra le due lavorazioni.
    const movimenti = [arrivo, prelievo(28, "posa"), prelievo(7, "bagno")];
    expect(materiali(movimenti)).toBeCloseTo(700, 2);
    expect(materiali(movimenti, "bagno")).toBeCloseTo(20, 2);
    expect(materiali(movimenti, "posa")).toBeCloseTo(680, 2);
  });

  it("il rientro dal cantiere non diventa un ricavo", () => {
    const rientro = prelievo(4, null, { movement_type: "carico", rientro_commessa: true });
    expect(materiali([arrivo, prelievo(10), rientro])).toBe(600);
    expect(materiali([arrivo, prelievo(40), rientro])).toBeCloseTo(600 + 6 * 20, 2);
  });

  it("la merce presa dalla scorta si paga come prima", () => {
    expect(materiali([prelievo(10)])).toBe(800);
    // Un altro articolo di magazzino: l'arrivo del gres non lo copre.
    expect(materiali([arrivo, prelievo(10, null, { stock_item_id: "s2" })])).toBe(800);
  });

  it("un arrivo non è un costo negativo, nemmeno sulle righe senza ordine", () => {
    const riga = { order_item_id: "colla", stock_item_id: "s3" };
    const movimenti = [prelievo(4, null, riga), prelievo(20, null, { ...riga, movement_type: "carico", rientro_commessa: false })];
    expect(valorizzaRighe([], movimenti).costo.get("colla")).toBe(80);
    expect(costiVociCollegati([], movimenti).get("colla")).toMatchObject({ importo: 80 });
  });

  it("l'ordine con la riga scritta a mano copre anche il prelievo agganciato all'articolo", () => {
    const suArticolo = prelievo(10, null, { order_item_id: "colla" });
    expect(valorizzaRighe([], [suArticolo]).costo.get("colla")).toBe(200);
    expect(valorizzaRighe([], [arrivo, suArticolo]).costo.get("colla")).toBe(0);
  });
});
