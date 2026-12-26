import { describe, expect, it } from "vitest";
import {
  costoConsuntivoRighe,
  costoPrevistoRiga,
  economiaFasi,
  vendutoRiga,
  type AssegnazioneFase,
  type RigaContrattoFase, margineDaMostrare } from "@/lib/orders/economiaFasi";

/**
 * Economia delle lavorazioni (06/10/2026): per ogni fase venduto, costo
 * previsto e costo consuntivo, con le regole del conto economico della
 * commessa (v_ordine_marginalita).
 */

const riga = (extra: Partial<RigaContrattoFase>): RigaContrattoFase => ({
  id: "r", phase_id: "f1", quantity: 1, unit_price: 0, discount_percent: 0, purchase_price: null, standard_cost: null,
  ...extra,
});
const persona = (extra: Partial<AssegnazioneFase>): AssegnazioneFase => ({
  phase_id: "f1", source: "employee", cost_preventivo: 0, cost_consuntivo: 0, ...extra,
});

describe("le righe del contratto", () => {
  it("il venduto è prezzo × quantità meno lo sconto di riga", () => {
    expect(vendutoRiga({ quantity: 10, unit_price: 50, discount_percent: 10 })).toBe(450);
    expect(vendutoRiga({ quantity: 2, unit_price: 100, discount_percent: null })).toBe(200);
  });

  it("il costo previsto è il costo d'acquisto, e se manca quello standard", () => {
    expect(costoPrevistoRiga({ quantity: 3, purchase_price: 20, standard_cost: 25 })).toBe(60);
    expect(costoPrevistoRiga({ quantity: 3, purchase_price: 0, standard_cost: 25 })).toBe(75);
    expect(costoPrevistoRiga({ quantity: 3, purchase_price: null, standard_cost: null })).toBe(0);
  });

  it("il consuntivo: acquisti emessi, e magazzino solo per le righe che un acquisto non copre", () => {
    const costo = costoConsuntivoRighe(
      [{ order_item_id: "a", line_total: 300 }, { order_item_id: "a", line_total: 50 }, { order_item_id: null, line_total: 999 }],
      [
        { order_item_id: "a", movement_type: "scarico", quantity: 5, unit_cost: 10 }, // coperta dall'OdA: non conta
        { order_item_id: "b", movement_type: "scarico", quantity: 4, unit_cost: 12 },
        { order_item_id: "b", movement_type: "carico", quantity: 1, unit_cost: 12 }, // reso
        { order_item_id: "c", movement_type: "carico", quantity: 2, unit_cost: 10 }, // solo resi: mai sotto zero
      ],
    );
    expect(costo.get("a")).toBe(350);
    expect(costo.get("b")).toBe(36);
    expect(costo.get("c")).toBe(0);
  });

  it("riga coperta da un ordine: la merce che rientra in magazzino esce dal costo, in proporzione", () => {
    // ODA da 150 € per 20 sacchi: 20 scaricati, 8 rientrati → resta il costo di 12 (90 €), come la vista
    const costo = costoConsuntivoRighe(
      [{ order_item_id: "a", quantity: 20, line_total: 150 }],
      [
        { order_item_id: "a", movement_type: "scarico", quantity: 20, unit_cost: 7.5 },
        { order_item_id: "a", movement_type: "carico", quantity: 8, unit_cost: 7.5, rientro_commessa: true },
      ],
    );
    expect(costo.get("a")).toBe(90);
  });
});

describe("economia di ogni fase", () => {
  const fasi = [{ id: "f1" }, { id: "f2" }];

  it("la consegna extra non aumenta il preventivo e conserva il costo in fase", () => {
    const { perFase } = economiaFasi({
      fasi, assegnazioni: [],
      righe: [
        riga({ id: "iniziale", purchase_price: 29345.89 }),
        riga({ id: "arrivo", purchase_price: 5459.90, ddt_riga_origine_id: "ddt" }),
        riga({ id: "venduto", phase_id: "f2", purchase_price: 50, unit_price: 70, ddt_riga_origine_id: "d2" }),
      ],
      acquisti: [{ order_item_id: "arrivo", line_total: 5459.90 }],
      movimenti: [],
    });
    expect(perFase.get("f1")!.previsto.materiali).toBe(29345.89);
    expect(perFase.get("f1")!.consuntivo.materiali).toBe(5459.90);
    expect(perFase.get("f2")!.previsto.materiali).toBe(50);
  });

  it("venduto, costo previsto e consuntivo, con le voci e i margini", () => {
    const { perFase } = economiaFasi({
      fasi,
      righe: [
        riga({ id: "r1", quantity: 10, unit_price: 100, discount_percent: 0, purchase_price: 40 }), // venduto 1000, previsto 400
        riga({ id: "r2", phase_id: "f2", quantity: 1, unit_price: 500 }),
      ],
      assegnazioni: [
        persona({ cost_preventivo: 200, cost_consuntivo: 260 }),
        persona({ source: "team", cost_preventivo: 150, cost_consuntivo: 100, vat_rate: 0 }),
      ],
      acquisti: [{ order_item_id: "r1", line_total: 420 }],
      movimenti: [],
    });
    const f1 = perFase.get("f1")!;
    expect(f1.venduto).toBe(1000);
    expect(f1.previsto).toEqual({ manodopera: 200, ditte: 150, materiali: 400 });
    expect(f1.consuntivo).toEqual({ manodopera: 260, ditte: 100, materiali: 420, altri: 0 });
    expect(f1.costoPrevisto).toBe(750);
    expect(f1.costoConsuntivo).toBe(780);
    expect(f1.scostamento).toBe(30);
    expect(f1.marginePrevistoPct).toBe(25);
    expect(f1.margineConsuntivoPct).toBe(22);
    expect(f1.righe).toBe(1);
    expect(perFase.get("f2")!.venduto).toBe(500);
  });

  it("senza venduto i margini non si dicono", () => {
    const { perFase } = economiaFasi({ fasi, righe: [], assegnazioni: [persona({ cost_preventivo: 100 })] });
    expect(perFase.get("f1")!.marginePrevistoPct).toBeNull();
    expect(perFase.get("f1")!.margineConsuntivoPct).toBeNull();
    expect(perFase.get("f2")!.costoPrevisto).toBe(0);
  });

  it("righe e persone senza fase, o di una fase che non c'è più, restano della commessa", () => {
    const { senzaFase, totaleFasi } = economiaFasi({
      fasi,
      righe: [riga({ id: "r1", phase_id: null, unit_price: 300 }), riga({ id: "r2", phase_id: "sparita", unit_price: 200 }), riga({ id: "r3", unit_price: 100 })],
      assegnazioni: [persona({ phase_id: null, cost_consuntivo: 80 })],
    });
    expect(senzaFase.venduto).toBe(500);
    expect(senzaFase.costoConsuntivo).toBe(80);
    expect(senzaFase.righe).toBe(2);
    expect(totaleFasi.venduto).toBe(100);
  });

  it("il venduto scritto sulla fase vale più delle righe; quello delle righe resta da confrontare", () => {
    const { perFase } = economiaFasi({
      fasi: [{ id: "f1", importo_venduto: 8000 }, { id: "f2", importo_venduto: null }],
      righe: [riga({ id: "r1", quantity: 2, unit_price: 1500 }), riga({ id: "r2", phase_id: "f2", quantity: 4, unit_price: 250 })],
      assegnazioni: [persona({ cost_preventivo: 6000, cost_consuntivo: 6600 })],
    });
    expect(perFase.get("f1")).toMatchObject({ venduto: 8000, fonteVenduto: "fase", vendutoRighe: 3000, marginePrevistoPct: 25, margineConsuntivoPct: 17.5 });
    expect(perFase.get("f2")).toMatchObject({ venduto: 1000, fonteVenduto: "righe", vendutoRighe: 1000 });
  });

  it("righe collegate senza prezzo di vendita (i materiali) non fanno un venduto di zero: non c'è", () => {
    const { perFase, fasiSenzaVenduto, totaleFasi } = economiaFasi({
      fasi: [{ id: "f1" }, { id: "f2", importo_venduto: 0 }, { id: "f3", importo_venduto: 4500 }],
      righe: [riga({ id: "r1", quantity: 60, unit_price: 0, purchase_price: 8 })],
      assegnazioni: [],
    });
    expect(perFase.get("f1")).toMatchObject({ venduto: 0, fonteVenduto: null, righe: 1, costoPrevisto: 480 });
    // zero scritto apposta è un venduto (lavorazione in omaggio), non un dato che manca
    expect(perFase.get("f2")).toMatchObject({ venduto: 0, fonteVenduto: "fase" });
    expect(fasiSenzaVenduto).toBe(1);
    expect(totaleFasi).toMatchObject({ venduto: 4500, fonteVenduto: "fase" });
  });

  it("il totale delle fasi somma le fasi", () => {
    const { totaleFasi } = economiaFasi({
      fasi,
      righe: [riga({ id: "r1", unit_price: 100, purchase_price: 30 }), riga({ id: "r2", phase_id: "f2", unit_price: 0.1, purchase_price: 0.2 })],
      assegnazioni: [persona({ phase_id: "f2", cost_preventivo: 0.1, cost_consuntivo: 0.2 })],
    });
    expect(totaleFasi.venduto).toBe(100.1);
    expect(totaleFasi.costoPrevisto).toBe(30.3);
    expect(totaleFasi.costoConsuntivo).toBe(0.2);
  });
  it("le ditte con IVA in fattura si confrontano col venduto senza IVA", () => {
    const { perFase } = economiaFasi({ fasi: [{ id: "f1", name: "Posa", importo_venduto: 1000 }], righe: [], assegnazioni: [
      persona({ source: "team", cost_preventivo: 1220, cost_consuntivo: 610, vat_rate: 22 }),
    ] } as never);
    const f = perFase.get("f1")!;
    expect(f.previsto.ditte).toBeCloseTo(1000, 2);
    expect(f.consuntivo.ditte).toBeCloseTo(500, 2);
  });
  it("in reverse charge (IVA 0, o non detta) l'importo della ditta è già il costo", () => {
    const { perFase } = economiaFasi({ fasi: [{ id: "f1", name: "Posa", importo_venduto: 1000 }], righe: [], assegnazioni: [
      persona({ source: "team", cost_preventivo: 7000, cost_consuntivo: 0 }),
      persona({ source: "team", cost_preventivo: 500, cost_consuntivo: 0, vat_rate: 0 }),
    ] } as never);
    expect(perFase.get("f1")!.previsto.ditte).toBe(7500);
  });
});

/**
 * Materiale usato in cantiere che nessuna riga di contratto prevedeva: l'operaio lo scrive a mano
 * sul rapportino, dice in che fase, e l'ufficio lo scarica dal magazzino. Il costo arrivava alla
 * commessa ma a nessuna lavorazione, e nemmeno a «senza fase» (09/12/2026).
 */
describe("il materiale che nessuna riga prevedeva", () => {
  const fasi = [{ id: "f1" }, { id: "f2" }];
  const base = { fasi, righe: [] as never[], assegnazioni: [] as never[], acquisti: [] as never[] };

  it("va alla fase dichiarata sul rapportino", () => {
    const { perFase, senzaFase } = economiaFasi({
      ...base,
      movimenti: [{ order_item_id: null, phase_id: "f2", movement_type: "scarico", quantity: 10, unit_cost: 7.5 }],
    });
    expect(perFase.get("f2")!.consuntivo.materiali).toBe(75);
    expect(perFase.get("f1")!.consuntivo.materiali).toBe(0);
    expect(senzaFase.consuntivo.materiali).toBe(0);
  });

  it("senza fase non si perde: finisce in «senza fase»", () => {
    const { senzaFase } = economiaFasi({
      ...base,
      movimenti: [{ order_item_id: null, phase_id: null, movement_type: "scarico", quantity: 4, unit_cost: 12 }],
    });
    expect(senzaFase.consuntivo.materiali).toBe(48);
  });

  it("una fase che non c'è più non manda il costo a una fase a caso", () => {
    const { perFase, senzaFase } = economiaFasi({
      ...base,
      movimenti: [{ order_item_id: null, phase_id: "fase-cancellata", movement_type: "scarico", quantity: 2, unit_cost: 50 }],
    });
    expect(senzaFase.consuntivo.materiali).toBe(100);
    expect(perFase.get("f1")!.consuntivo.materiali).toBe(0);
  });

  it("quello che rientra si toglie, ma non diventa un ricavo", () => {
    const { perFase } = economiaFasi({
      ...base,
      movimenti: [
        { order_item_id: null, phase_id: "f1", movement_type: "scarico", quantity: 10, unit_cost: 10 },
        { order_item_id: null, phase_id: "f1", movement_type: "carico", quantity: 3, unit_cost: 10 },
      ],
    });
    expect(perFase.get("f1")!.consuntivo.materiali).toBe(70);
  });

  it("rientra più di quanto è uscito: zero, non un negativo", () => {
    const { perFase } = economiaFasi({
      ...base,
      movimenti: [
        { order_item_id: null, phase_id: "f1", movement_type: "scarico", quantity: 1, unit_cost: 10 },
        { order_item_id: null, phase_id: "f1", movement_type: "carico", quantity: 5, unit_cost: 10 },
      ],
    });
    expect(perFase.get("f1")!.consuntivo.materiali).toBe(0);
  });

  // La riga di contratto resta la chiave anti-duplicazione: con quella, vale la regola di sempre
  // (lo scarico coperto da un ordine d'acquisto non si somma all'ordine).
  it("con la riga di contratto non si conta due volte", () => {
    const { perFase } = economiaFasi({
      fasi,
      righe: [riga({ id: "r1", phase_id: "f1", quantity: 10, unit_price: 100 })],
      assegnazioni: [],
      acquisti: [{ order_item_id: "r1", quantity: 10, line_total: 400 }],
      movimenti: [{ order_item_id: "r1", phase_id: "f1", movement_type: "scarico", quantity: 10, unit_cost: 40 }],
    });
    expect(perFase.get("f1")!.consuntivo.materiali).toBe(400);
  });
});

it("non certifica un budget misto con un materiale di consumo senza costo", () => {
  const { perFase } = economiaFasi({
    fasi: [{ id: "f1", importo_venduto: 500 }],
    righe: [riga({ id: "a", quantity: 2, unit_price: 0, purchase_price: 10 }),
      riga({ id: "b", quantity: 1, unit_price: 0, purchase_price: null, standard_cost: null })],
    assegnazioni: [],
  });
  expect(perFase.get("f1")).toMatchObject({ costoIncompleto: true, marginePrevistoPct: null });
});

describe("margine da mostrare per una fase", () => {
  const fase = { costoPrevisto: 1000, costoConsuntivo: 600, marginePrevistoPct: 50, margineConsuntivoPct: 70 };
  it("entro il previsto resta quello del preventivo; oltre, vale quello di oggi col previsto accanto", () => {
    expect(margineDaMostrare(fase)).toEqual({ oggi: false, pct: 50, previsto: null });
    expect(margineDaMostrare({ ...fase, costoConsuntivo: 2200, margineConsuntivoPct: -10 })).toEqual({ oggi: true, pct: -10, previsto: 50 });
  });
  it("senza un costo previsto o senza venduto non inventa un margine di oggi", () => {
    expect(margineDaMostrare({ ...fase, costoPrevisto: 0, marginePrevistoPct: null })).toEqual({ oggi: false, pct: null, previsto: null });
    expect(margineDaMostrare({ ...fase, costoConsuntivo: 2200, marginePrevistoPct: null, margineConsuntivoPct: null }).pct).toBeNull();
    expect(margineDaMostrare(undefined).pct).toBeNull();
  });
});
