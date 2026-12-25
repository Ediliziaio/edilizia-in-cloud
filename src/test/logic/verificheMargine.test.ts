import { describe, expect, it } from "vitest";
import { verificaRipartoFasi, verificheMargine } from "@/lib/orders/verificheMargine";
import { costoConsuntivoRighe, type MovimentoMagazzino } from "@/lib/orders/economiaFasi";

describe("Reso su una riga di acquisto a corpo", () => {
  const x = { order_item_id: "r", stock_item_id: "x", movement_type: "scarico", lot_number: "A", quantity: 10, unit_cost: 10 };
  const y = { ...x, stock_item_id: "y", lot_number: "B", quantity: 100, unit_cost: 1 };
  const reso = { ...x, movement_type: "carico", quantity: 2, rientro_commessa: true };
  const calcola = (movimenti: MovimentoMagazzino[], valore = 200) =>
    costoConsuntivoRighe([{ order_item_id: "r", quantity: 1, line_total: valore }], movimenti).get("r");
  it("valorizza il prodotto restituito senza sommare unità diverse", () => {
    expect(calcola([x, y, reso])).toBe(180);
    expect(calcola([x, y, reso, { ...y, movement_type: "carico", quantity: 2, rientro_commessa: true }])).toBe(178);
    expect(calcola([x, y, { ...reso, rientro_commessa: false }])).toBe(200);
    expect(calcola([x, y, reso, { ...reso, rientro_commessa: false }])).toBe(180);
  });
  it.each([{ lot_number: "Z" }, { lot_number: null }, { costo_provvisorio: true }, { unit_cost: null },
    { unit_cost: 11 }, { stock_item_id: null }])("mantiene la ripartizione storica se manca riscontro %o", patch => {
    expect(calcola([x, y, { ...reso, ...patch }])).toBeCloseTo(196.36);
  });
  it("non valorizza più di quanto uscito per lotto né il valore dell'acquisto", () => {
    expect(calcola([x, y, { ...reso, quantity: 11 }])).toBeCloseTo(180);
    // Consumo parziale: il prezzo del lotto è certo anche se gli usciti non ricostruiscono l'ordine.
    expect(calcola([x, y, reso], 220)).toBe(200);
    expect(calcola([x, { ...y, quantity: 90 }, reso])).toBe(180);
    // Lotti usciti per 200 su un ordine da 100: il reso si riduce con l'ordine e non lo supera mai.
    expect(calcola([x, y, reso], 100)).toBe(90);
    expect(calcola([x, y, { ...reso, quantity: 10 }, { ...y, movement_type: "carico", rientro_commessa: true }], 100)).toBe(0);
    expect(calcola([x, y, { ...reso, quantity: 200 }])).toBe(0);
    expect(calcola([x, y, { ...reso, notes: "Divisione tra le fasi: 1" }])).toBe(200);
  });
});

describe("Segnali del conto economico", () => {
  const input: Parameters<typeof verificheMargine>[0] = {
    contratto: 15800, costi: 16379.33, impegno: 11748, fasi: [], fine: null, dateOrdini: [],
  };
  it("distingue l'esposizione per impegni dalla perdita già sostenuta", () => {
    expect(verificheMargine(input).rischioDaImpegni).toBe(11748);
    expect(verificheMargine({ ...input, impegno: 579.33 }).rischioDaImpegni).toBe(579.33);
    for (const impegno of [579.32, 0, null]) expect(verificheMargine({ ...input, impegno }).rischioDaImpegni).toBe(0);
    expect(verificheMargine({ ...input, contratto: 0 }).rischioDaImpegni).toBe(0);
    expect(verificheMargine({ ...input, costi: 15800 }).rischioDaImpegni).toBe(0);
  });
  it("non somma la ripartizione al contratto e distingue il giorno di fine dai successivi", () => {
    expect(verificheMargine({ ...input, contratto: 58264.08, costi: 59843.84, impegno: 0,
      fasi: [{ importo_venduto: 68246.26 }], fine: "2025-12-03",
      dateOrdini: ["2025-12-03", ...Array(5).fill("2026-11-19")] }))
      .toEqual({ eccessoFasi: 9982.18, dopoFine: 5, rischioDaImpegni: 0 });
    expect(verificheMargine({ ...input, fasi: [{ importo_venduto: 15800 }, {}] }).eccessoFasi).toBe(0);
    // A contratto zero (o negativo) ogni venduto è oltre: prima taceva (A11).
    expect(verificheMargine({ ...input, contratto: 0, fasi: [{ importo_venduto: 100 }] }).eccessoFasi).toBe(100);
    expect(verificheMargine({ ...input, contratto: 0, fasi: [{}] }).eccessoFasi).toBe(0);
  });
});

it("isola un riparto eccedente senza attribuire ricavi arbitrari alle fasi", () => {
  expect(verificaRipartoFasi(20396, [161563.93])).toEqual({
    dichiarato: 161563.93, eccesso: 141167.93, daRipartire: 20396,
  });
  expect(verificaRipartoFasi(20396, [10000, 10396]).daRipartire).toBe(0);
  expect(verificaRipartoFasi(20396, [10000, 10395.99]).daRipartire).toBe(0.01);
});
