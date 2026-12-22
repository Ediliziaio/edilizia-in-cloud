import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resoAcquisto } from "@/lib/orders/costiFaseDdt";
import { valorizzaRighe, type MovimentoMagazzino } from "@/lib/orders/economiaFasi";

/**
 * Gli stessi movimenti passano dalla regola a schermo e dal blocco SQL della migrazione, preso dal
 * file: se una delle due cambia da sola, qui si vede.
 */
const migrazione = readFileSync("supabase/migrations/20291231150400_ce_resi_prezzo_certo.sql", "utf8");
const blocco = migrazione.split("$resi$")[1];

const X = "00000000-0000-4000-a000-000000000001";
const Y = "00000000-0000-4000-a000-000000000002";
const mov = (p: Partial<MovimentoMagazzino>): MovimentoMagazzino => ({
  order_item_id: null, stock_item_id: X, lot_number: "A", movement_type: "scarico", quantity: 10, unit_cost: 10,
  rientro_commessa: false, costo_provvisorio: false, notes: null, ...p,
});
const y = (quantity: number, p: Partial<MovimentoMagazzino> = {}) => mov({ stock_item_id: Y, lot_number: "B", quantity, unit_cost: 1, ...p });
const reso = (quantity: number, p: Partial<MovimentoMagazzino> = {}) => mov({ movement_type: "carico", rientro_commessa: true, quantity, ...p });
const divisione = "Divisione tra le fasi: quota passata alla nuova riga";

type Caso = [string, MovimentoMagazzino[], number, number, number, boolean];
const casi: Caso[] = [
  ["consumo parziale: 10 X e 90 Y su 200, resi 2 X", [mov({}), y(90), reso(2)], 200, 1, 20, false],
  ["lotti che ricostruiscono l'ordine", [mov({}), y(100), reso(2)], 200, 1, 20, false],
  ["due articoli resi", [mov({}), y(90), reso(2), reso(3, { stock_item_id: Y, lot_number: "B", unit_cost: 1 })], 200, 1, 23, false],
  ["il lotto non reso è provvisorio", [mov({}), y(90, { costo_provvisorio: true }), reso(2)], 200, 1, 20, false],
  // Scelta sullo sconto di testata: ogni pezzo costa quanto è stato pagato, non il listino.
  ["sconto di testata 10%", [mov({}), y(100), reso(2)], 180, 1, 18, false],
  ["sconto di testata, reso completo", [mov({}), y(100), reso(10), reso(100, { stock_item_id: Y, lot_number: "B", unit_cost: 1 })], 180, 1, 180, false],
  // Lo sconto qui non si distingue da materiale non ancora uscito: sotto il valore dell'ordine vale il prezzo del lotto.
  ["sconto coperto da un consumo parziale", [mov({}), y(50), reso(2)], 180, 1, 20, false],
  ["unità diverse: ordine a kg, uscita a sacchi", [mov({ quantity: 4, unit_cost: 25 }), reso(1, { unit_cost: 25 })], 100, 100, 25, false],
  ["stesso articolo, due lotti a prezzo diverso", [mov({}), mov({ lot_number: "C", unit_cost: 5 }), reso(2)], 150, 20, 20, false],
  ["stesso articolo, prezzo incerto", [mov({}), reso(2, { unit_cost: 11 })], 200, 1, 40, false],
  ["stesso articolo, usciti meno degli ordinati", [mov({}), reso(2, { lot_number: null })], 200, 20, 20, false],
  ["articoli diversi, lotto del reso sconosciuto", [mov({}), y(90), reso(2, { lot_number: "Z" })], 200, 1, 4, true],
  ["articoli diversi, prezzo provvisorio", [mov({}), y(90), reso(2, { costo_provvisorio: true })], 200, 1, 4, true],
  ["articoli diversi, prezzo mancante", [mov({}), y(90), reso(2, { unit_cost: null })], 200, 1, 4, true],
  ["articoli diversi, reso oltre l'uscito", [mov({}), y(90), reso(11)], 200, 1, 22, true],
  ["articoli diversi, riga divisa tra le fasi", [mov({}), y(90), reso(2), reso(5, { notes: divisione })], 200, 1, 400 / 95, true],
  ["la sola divisione non è un reso", [mov({}), y(90), reso(5, { notes: divisione })], 200, 1, 0, false],
  ["ordine senza valore", [mov({}), y(90), reso(2)], 0, 1, 0, false],
];

describe("reso su acquisti: stessa regola a schermo e nel database", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create table orders(id int, company_id int); insert into orders values (1,1);
      create table copertura(coperta numeric, valore numeric);
      create function oda_copertura_righe(int) returns table(order_item_id int, order_id int, coperta numeric, valore_oda numeric)
        language sql as 'select 1,1,coperta,valore from public.copertura';
      create table warehouse_movements(order_item_id int default 1, order_id int default 1, company_id int default 1, stock_item_id uuid,
        lot_number text, movement_type text, quantity numeric, unit_cost numeric, rientro_commessa boolean, costo_provvisorio boolean, notes text);`);
  }, 60_000);
  afterAll(() => db.close());

  it.each(casi)("%s", async (nome, movimenti, valore, coperta, atteso, verificare) => {
    const schermo = resoAcquisto(movimenti, valore, coperta);
    expect(schermo.importo).toBeCloseTo(atteso, 6);
    expect(schermo.daVerificare).toBe(verificare);

    await db.exec("truncate warehouse_movements, copertura");
    await db.query("insert into copertura values ($1,$2)", [coperta, valore]);
    for (const m of movimenti) {
      await db.query(`insert into warehouse_movements(stock_item_id,lot_number,movement_type,quantity,unit_cost,rientro_commessa,costo_provvisorio,notes)
        values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [m.stock_item_id, m.lot_number, m.movement_type, m.quantity, m.unit_cost, m.rientro_commessa, m.costo_provvisorio, m.notes]);
    }
    const { rows } = await db.query<{ importo: string | null; n: string }>(`select r[1] importo, r[2] n from (select ${blocco} r from orders o) x`);
    expect(Number(rows[0].importo ?? 0)).toBeCloseTo(schermo.importo, 6);
    expect(Number(rows[0].n) > 0).toBe(verificare);

    // Il percorso vero della schermata: costo della riga, al netto del reso.
    const righe = valorizzaRighe([{ order_item_id: "r", quantity: coperta, line_total: valore }],
      movimenti.map((m) => ({ ...m, order_item_id: "r" })));
    expect(righe.costo.get("r")).toBeCloseTo(valore - Number(rows[0].importo ?? 0), 6);
    expect(righe.resiDaVerificare).toEqual(verificare ? ["r"] : []);
    if (nome.startsWith("consumo parziale")) expect(righe.costo.get("r")).toBe(180);
  });
});

it("i lotti usciti oltre l'ordine non fanno mai togliere più dell'ordine", () => {
  for (const q of [1, 5, 10]) {
    const { importo } = resoAcquisto([mov({}), reso(q)], 60, 1);
    expect(importo).toBeCloseTo(6 * q);
    expect(importo).toBeLessThanOrEqual(60);
  }
});
