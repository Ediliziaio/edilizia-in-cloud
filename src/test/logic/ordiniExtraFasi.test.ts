import { expect, it } from "vitest";
import { acquistiPerFase, ordiniSenzaArticoli, registrazioniPerFase } from "@/lib/orders/costiFaseDdt";
import { economiaFasi } from "@/lib/orders/economiaFasi";

const riga = (id: string, articolo: string | null = null) => ({
  id: "r" + id,
  purchase_order_id: id,
  order_item_id: articolo,
  line_total: 100,
  quantity: 1,
});
const spesa = (id: string, ordine: string, amount: number, fase: string | null = "m") => ({
  id,
  purchase_order_id: ordine,
  order_work_phase_id: fase,
  amount,
});

it("048 attribuisce i cinque acquisti extra al registrato e sottrae i resi una sola volta", () => {
  const articolo = { ...riga("iniziale", "a"), line_total: 29345.89 };
  const ids = ordiniSenzaArticoli([articolo, ...["56", "57", "58", "59", "60"].map((id) => riga(id))]);
  const registrazioniOda = registrazioniPerFase(ids, [
    spesa("0", "iniziale", 29345.89),
    spesa("1", "56", 3183),
    spesa("2", "57", 714),
    spesa("3", "58", 731.5),
    spesa("4", "59", 693.4),
    spesa("5", "60", 48),
    spesa("6", "60", 90),
    spesa("6", "60", 90),
  ]);
  expect(registrazioniOda).toHaveLength(6);
  const scarico = {
    order_item_id: "a",
    movement_type: "scarico",
    quantity: 20,
    unit_cost: 55.43,
    stock_item_id: "a",
    lot_number: "A",
  };
  const conto = economiaFasi({
    fasi: [{ id: "m" }, { id: "g" }],
    righe: [
      {
        id: "a",
        phase_id: "m",
        quantity: 1,
        unit_price: 58264.08,
        discount_percent: 0,
        purchase_price: 29345.89,
        standard_cost: null,
      },
    ],
    acquisti: acquistiPerFase([articolo], []),
    registrazioniOda,
    movimenti: [
      scarico,
      { ...scarico, stock_item_id: "b", lot_number: "B", quantity: 1, unit_cost: 28237.29 },
      { ...scarico, movement_type: "carico", quantity: 10, rientro_commessa: true },
    ],
    assegnazioni: [{ phase_id: "g", source: "team", cost_consuntivo: 23886.19, cost_preventivo: 23886.19 }],
    costiDiretti: [{ phase_id: "g", voce: "altri", importo: 1706.16 }],
  });
  expect(conto.perFase.get("m")?.consuntivo.materiali).toBe(34251.49);
  expect(conto.perFase.get("g")?.costoConsuntivo).toBe(25592.35);
  expect(conto.senzaFase.costoConsuntivo).toBe(0);
  expect(conto.totaleFasi.costoConsuntivo).toBe(59843.84);
  expect(conto.totaleFasi.costoPrevisto).toBe(53232.08);
});

it("esclude gli ordini misti e non trasforma gli impegni o le righe prodotto in costi registrati", () => {
  const ids = ordiniSenzaArticoli([riga("misto"), riga("misto", "art"), riga("aperto"), riga("a"), riga("a")]);
  expect(
    registrazioniPerFase(ids, [spesa("1", "misto", 120), spesa("2", "a", 48), spesa("3", "altro", 100)]),
  ).toEqual([{ phase_id: "m", importo: 48 }]);
});

it("rispetta le fasi dei singoli costi e lascia le destinazioni ignote senza fase", () => {
  const registrazioniOda = registrazioniPerFase(new Set(["a"]), [
    spesa("1", "a", 10),
    spesa("2", "a", 20, "g"),
    spesa("3", "a", 30, null),
    spesa("4", "a", 40, "altra"),
  ]);
  const conto = economiaFasi({ fasi: [{ id: "m" }, { id: "g" }], righe: [], assegnazioni: [], registrazioniOda });
  expect(conto.perFase.get("m")?.costoConsuntivo).toBe(10);
  expect(conto.perFase.get("g")?.costoConsuntivo).toBe(20);
  expect(conto.senzaFase.costoConsuntivo).toBe(70);
});
