import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import {
  annulla, AZIENDA, CALDAIA, CAVO, COMMESSA, creaBolla, DEPOSITO, eliminaBolla, esci, esciVecchia, ESTRANEO, giacenza, MALTA, montaMagazzino, prenota, RIGA,
  RIGA_ALTRUI, riga, righe, scostamenti, svuota,
} from "../fixtures/usciteMagazzino";

/** Annullare un'uscita: la merce rientra una volta sola, al costo di quando era uscita, e i conti tornano. */
let db: PGlite;
beforeAll(async () => { db = await montaMagazzino(); }, 60_000);
beforeEach(async () => { await svuota(db); });
afterAll(async () => { await db?.close(); });
const stato = (id: string) => riga(db, "select stato, motivo_annullo m, annullata_da is not null da from public.warehouse_uscite where id=$1", [id]);

for (const ristretto of ["no", "si"]) {
  it(`accesso ristretto «${ristretto}»: merce, matricole e prenotazioni tornano com'erano`, async () => {
    await db.exec(`set test.ristretto='${ristretto}'`);
    await prenota(db, 10);
    await prenota(db, 1, CALDAIA, COMMESSA, RIGA_ALTRUI);
    await db.query("update public.stock_units set status='reserved', reserved_order_id=$1, reserved_order_item_id=$2 where serial_number='SN1'", [COMMESSA, RIGA_ALTRUI]);
    const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 12 }, { stock_item_id: CALDAIA, quantity: 2, serial_numbers: ["SN1", "SN2"] }, { stock_item_id: CAVO, quantity: 1.5 }]);
    expect(await giacenza(db, MALTA)).toEqual({ q: 88, r: 0, c: 5 });
    expect(await scostamenti(db)).toEqual([]);

    expect(await annulla(db, uscita)).toMatchObject({ stato: "annullata", movimenti: 4, matricole: 2, gia_rientrata: 0, prenotazione_non_ripristinata: 0 });
    expect(await giacenza(db, MALTA)).toEqual({ q: 100, r: 10, c: 5 });
    expect(await giacenza(db, CAVO)).toEqual({ q: 50, r: 0, c: 2 });
    expect(await giacenza(db, CALDAIA)).toEqual({ q: 3, r: 1, c: 200 });
    expect(await righe(db, "select serial_number s, status t, reserved_order_item_id r, delivered_at d from public.stock_units order by 1")).toEqual([
      { s: "SN1", t: "reserved", r: RIGA_ALTRUI, d: null }, { s: "SN2", t: "available", r: null, d: null }, { s: "SN3", t: "available", r: null, d: null }]);
    expect(await stato(uscita)).toEqual({ stato: "annullata", m: "Sbagliata", da: true });
    expect(await scostamenti(db)).toEqual([]);
    // Niente si cancella: per ogni scarico c'è il suo carico contrario.
    expect(await righe(db, "select movement_type t, count(*)::int n from public.warehouse_movements where uscita_id=$1 group by 1 order by 1", [uscita])).toEqual([{ t: "carico", n: 4 }, { t: "scarico", n: 4 }]);
  });
}

it("mai due volte: la stessa richiesta ridà lo stesso esito, una nuova viene rifiutata", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 4 }], null);
  const richiesta = crypto.randomUUID();
  const primo = await annulla(db, uscita, "Doppia", richiesta);
  expect(await annulla(db, uscita, "Doppia", richiesta)).toEqual(primo);
  await expect(annulla(db, uscita)).rejects.toThrow("già stata annullata");
  expect((await giacenza(db, MALTA)).q).toBe(100);
  expect(await scostamenti(db)).toEqual([]);
});

it("il costo è quello di quando è uscita, anche se l'articolo nel frattempo è cambiato", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 50 }]);
  await db.exec(`insert into public.warehouse_movements(stock_item_id,movement_type,quantity,company_id,unit_cost) values('${MALTA}','carico',50,'${AZIENDA}',9);
    update public.warehouse_stock set quantity=quantity+50 where id='${MALTA}';`);
  expect((await giacenza(db, MALTA)).c).toBe(7);
  await annulla(db, uscita);
  expect(await riga(db, "select unit_cost::float c, rientro_commessa r from public.warehouse_movements where uscita_id=$1 and movement_type='carico'", [uscita])).toEqual({ c: 5, r: true });
  expect((await giacenza(db, MALTA)).c).toBeCloseTo((100 * 7 + 50 * 5) / 150, 3);
  expect(await scostamenti(db)).toEqual([]);
});

it("con la bolla attiva è vietato, e lo dice; eliminata la bolla si può", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 4 }]);
  const doc = await creaBolla(db, uscita);
  await expect(annulla(db, uscita)).rejects.toThrow(/ha la bolla DDT-.*elimina prima la bolla/);
  await db.query("update public.documenti_fiscali set ddt_fatturato=true where id=$1", [doc]);
  await expect(annulla(db, uscita)).rejects.toThrow("già in fattura");
  expect((await giacenza(db, MALTA)).q).toBe(96);
  await db.query("update public.documenti_fiscali set ddt_fatturato=false where id=$1", [doc]);
  await eliminaBolla(db, doc);
  await annulla(db, uscita);
  expect((await giacenza(db, MALTA)).q).toBe(100);
});

it("rientra solo quello che non è già tornato, coi resi nuovi e con quelli vecchi senza legame", async () => {
  const prima = await esci(db, [{ stock_item_id: MALTA, quantity: 10 }]);
  const seconda = await esci(db, [{ stock_item_id: MALTA, quantity: 10 }]);
  await db.exec(`insert into public.warehouse_movements(stock_item_id,movement_type,quantity,company_id,warehouse_id,order_id,unit_cost,rientro_commessa) values('${MALTA}','carico',12,'${AZIENDA}','${DEPOSITO}','${COMMESSA}',5,true);
    with s as (select id from public.warehouse_movements where uscita_id='${seconda}'), r as (
      insert into public.warehouse_movements(stock_item_id,movement_type,quantity,company_id,warehouse_id,order_id,unit_cost,rientro_commessa) values('${MALTA}','carico',3,'${AZIENDA}','${DEPOSITO}','${COMMESSA}',5,true) returning id)
    insert into public.warehouse_return_allocations(outbound_movement_id,return_movement_id,quantity) select s.id,r.id,3 from s,r;
    update public.warehouse_stock set quantity=quantity+15 where id='${MALTA}';`);
  // 12 vecchi: dieci sulla prima uscita, due sulla seconda, che ne aveva già resi tre.
  expect(await annulla(db, seconda)).toMatchObject({ gia_rientrata: 5, movimenti: 1 });
  expect(await annulla(db, prima)).toMatchObject({ gia_rientrata: 10, movimenti: 0 });
  expect((await giacenza(db, MALTA)).q).toBe(100);
  expect(await scostamenti(db)).toEqual([]);
});

it("annulla anche le uscite della prima versione, matricole comprese", async () => {
  const uscita = await esciVecchia(db, [{ stock_item_id: CALDAIA, quantity: 2, serial_numbers: ["SN1", "SN3"] }, { stock_item_id: MALTA, quantity: 5 }]);
  expect(await scostamenti(db)).toEqual([]);
  expect(await annulla(db, uscita)).toMatchObject({ matricole: 2 });
  expect(await scostamenti(db)).toEqual([]);
  expect((await giacenza(db, CALDAIA)).q).toBe(3);
});

it("se una matricola è finita altrove si ferma senza muovere niente", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 1 }, { stock_item_id: CALDAIA, quantity: 1, serial_numbers: ["SN1"] }]);
  await db.exec("update public.stock_units set status='defective' where serial_number='SN1'");
  await expect(annulla(db, uscita)).rejects.toThrow("Le matricole di Caldaia");
  expect((await giacenza(db, MALTA)).q).toBe(99);
  expect(await stato(uscita)).toMatchObject({ stato: "registrata" });
});

it("la prenotazione che non si può riformare viene dichiarata", async () => {
  await prenota(db, 10);
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 10 }]);
  await db.query("update public.order_items set quantity=4 where id=$1", [RIGA]);
  expect(await annulla(db, uscita)).toMatchObject({ prenotazione_non_ripristinata: 6 });
  expect(await giacenza(db, MALTA)).toEqual({ q: 100, r: 4, c: 5 });
  expect(await scostamenti(db)).toEqual([]);
});

it("se la quota era divisa tra le fasi, nessuna riga resta in negativo", async () => {
  await prenota(db, 10);
  await prenota(db, 0, MALTA, COMMESSA, RIGA_ALTRUI, 4);
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 10, order_item_id: RIGA }]);
  await db.exec(`insert into public.warehouse_movements(stock_item_id,order_item_id,movement_type,quantity,notes,order_id,company_id,warehouse_id,unit_cost) values
    ('${MALTA}','${RIGA}','carico',4,'Divisione tra le fasi: quota passata alla nuova riga','${COMMESSA}','${AZIENDA}','${DEPOSITO}',5),
    ('${MALTA}','${RIGA_ALTRUI}','scarico',4,'Divisione tra le fasi: quota presa dalla riga originale','${COMMESSA}','${AZIENDA}','${DEPOSITO}',5);`);
  await annulla(db, uscita);
  expect(await righe(db, `select order_item_id r, sum(case movement_type when 'scarico' then quantity else -quantity end)::float q from public.warehouse_movements where order_id='${COMMESSA}' group by 1 having sum(case movement_type when 'scarico' then quantity else -quantity end)<>0`)).toEqual([]);
  expect(await giacenza(db, MALTA)).toEqual({ q: 100, r: 10, c: 5 });
  expect(await scostamenti(db)).toEqual([]);
});

it("chiede il motivo, il permesso e l'azienda giusta", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 1 }]);
  await expect(annulla(db, uscita, "  ")).rejects.toThrow("Scrivi il motivo");
  await db.exec("set test.negati='can_edit_warehouse'");
  await expect(annulla(db, uscita)).rejects.toThrow("non autorizzata");
  await db.exec(`set test.negati=''; set test.commesse_nascoste='${COMMESSA}'`);
  await expect(annulla(db, uscita)).rejects.toThrow("Commessa non accessibile");
  await db.exec(`set test.commesse_nascoste=''; set test.uid='${ESTRANEO}'`);
  await expect(annulla(db, uscita)).rejects.toThrow("non autorizzata");
  expect((await giacenza(db, MALTA)).q).toBe(99);
  expect(await riga(db, "select has_function_privilege('anon','public.warehouse_uscita_annulla(uuid,text,uuid)','execute') a, has_function_privilege('authenticated','public.warehouse_uscita_annulla(uuid,text,uuid)','execute') b")).toEqual({ a: false, b: true });
});
