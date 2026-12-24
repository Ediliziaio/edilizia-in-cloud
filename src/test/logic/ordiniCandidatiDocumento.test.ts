/**
 * Quanto un ordine d'acquisto somiglia a un documento di trasporto. È la formula della funzione SQL che la calcolava
 * prima del 24/12/2026: i punteggi, e quindi il collegamento automatico, non devono cambiare.
 */
import { describe, expect, it } from "vitest";
import { ordiniPiuSimili, type OrdineAperto } from "../../../supabase/functions/document-ai-linker/ordiniCandidati";

const ordine = (altro: Partial<OrdineAperto> = {}): OrdineAperto => ({ id: "ordine", oda_number: "PO-1", status: "inviato", total: 1000,
  issue_date: "2026-11-01", expected_delivery_date: "2026-12-01", order_id: null, orders: null, ...altro });
const uno = (altro: Partial<OrdineAperto>, totale: unknown = null, data: unknown = null) => ordiniPiuSimili([ordine(altro)], totale, data)[0];

describe("Il punteggio di un ordine", () => {
  it.each([
    [1000, 1], [1050, 1], [950, 1], [1050.01, 0.5], [949.99, 0.5], [1150, 0.5], [850, 0.5], [1150.01, 0], [849.99, 0], [0, 0],
  ])("con un totale di 1000 un documento da %s vale %s sull'importo", (documento, atteso) => {
    expect(uno({}, documento).amount_match_score).toBe(atteso);
  });

  it("i confini sono esatti anche dove i numeri con la virgola non lo sono", () => {
    // 1,15 − 1 in virgola mobile fa 0,14999…; 0,29 · 100 fa 28,999…: in centesimi no.
    expect(uno({ total: 0.29 }, 0.44).amount_match_score).toBe(0.5); expect(uno({ total: 0.29 }, 0.45).amount_match_score).toBe(0);
    expect(uno({ total: 100 }, 115).amount_match_score).toBe(0.5); expect(uno({ total: 100 }, 115.01).amount_match_score).toBe(0);
  });

  it.each([
    ["2026-12-01", 1], ["2026-12-16", 1], ["2026-11-16", 1], ["2026-12-17", 0.5], ["2027-01-30", 0.5], ["2026-10-02", 0.5], ["2027-01-31", 0], ["2026-10-01", 0],
  ])("con la consegna attesa al 1° dicembre una bolla del %s vale %s sulla data", (data, atteso) => {
    expect(uno({}, null, data).date_match_score).toBe(atteso);
  });

  it("senza consegna attesa conta la data dell'ordine", () => {
    expect(uno({ expected_delivery_date: null }, null, "2026-11-10").date_match_score).toBe(1);
  });

  it("un dato che manca vale la metà: non aiuta e non penalizza", () => {
    expect(uno({})).toMatchObject({ amount_match_score: null, date_match_score: null, combined_score: 0.8 });
    for (const total of [null, 0]) expect(uno({ total }, 1000)).toMatchObject({ amount_match_score: null, combined_score: 0.8 });
    expect(uno({ issue_date: null, expected_delivery_date: null }, null, "2026-12-01").date_match_score).toBeNull();
  });

  it.each([
    [1000, "2026-12-01", 1], [1000, null, 0.925], [null, "2026-12-01", 0.875], [1100, "2027-01-15", 0.8], [5000, "2026-12-01", 0.75], [1000, "2020-01-01", 0.85], [5000, "2020-01-01", 0.6],
  ])("documento da %s del %s: punteggio %s", (totale, data, atteso) => {
    expect(uno({}, totale, data).combined_score).toBe(atteso);
  });

  it.each([["1.000,00", "01/12/2026"], ["€ 1000", "1 dicembre 2026"]])("legge il totale «%s» e la data «%s» come sono scritti in Italia", (totale, data) => {
    expect(uno({}, totale, data).combined_score).toBe(1);
  });

  it.each([["mille", "ieri"], [{}, []], [NaN, 20261201], [undefined, undefined]])("un totale %j o una data %j che non si leggono sono come se mancassero", (totale, data) => {
    expect(uno({}, totale, data).combined_score).toBe(0.8);
  });
});

describe("Quali si propongono", () => {
  it("i cinque più simili, dal primo; a pari punteggio il più recente", () => {
    const ordini = [
      ordine({ id: "f", total: 9000 }), ordine({ id: "b", issue_date: "2026-10-01" }), ordine({ id: "a", issue_date: "2026-10-01" }),
      ordine({ id: "c", issue_date: "2026-11-20" }), ordine({ id: "d", total: 1100 }), ordine({ id: "e", total: 1100, issue_date: "2026-11-02" }),
    ];
    const attesi = ["c", "a", "b", "e", "d"];
    expect(ordiniPiuSimili(ordini, 1000, null).map(o => o.purchase_order_id)).toEqual(attesi);
    expect(ordiniPiuSimili([...ordini].reverse(), 1000, null).map(o => o.purchase_order_id)).toEqual(attesi);
  });

  it("con l'ordine arrivano la commessa e il suo cliente; senza commessa restano vuoti", () => {
    expect(uno({ order_id: "commessa", orders: { description: "Rifacimento tetto", customer_id: "cliente" } }))
      .toMatchObject({ order_id: "commessa", order_description: "Rifacimento tetto", customer_id: "cliente" });
    expect(uno({})).toMatchObject({ order_id: null, order_description: null, customer_id: null });
  });
});
