import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it } from "vitest";

/** 20300117090100: il prezzo salvato da «Modifica commessa» toglie il segno «prezzo da definire». */
const MIGRAZIONE = readFileSync("supabase/migrations/20300117090100_prezzo_scritto_non_da_definire.sql", "utf8");
let db: PGlite;

const riga = async (id: number) =>
  (await db.query<{ purchase_price: string; prezzo_da_definire: boolean }>(
    "select purchase_price, prezzo_da_definire from public.order_items where id = $1", [id])).rows[0];

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create table public.order_items (
      id int primary key, purchase_price numeric default 0, prezzo_fonte text,
      prezzo_da_definire boolean not null default false, vede_costi boolean not null default true
    );
    -- come in produzione: chi non vede i costi non li cambia
    create function public.order_items_costi_protetti() returns trigger language plpgsql as $p$
    begin if not new.vede_costi then new.purchase_price := old.purchase_price; end if; return new; end $p$;
    create trigger a_oi_costi_protetti before update on public.order_items
      for each row execute function public.order_items_costi_protetti();
    insert into public.order_items (id, purchase_price, prezzo_da_definire, vede_costi) values
      (1, 0, true, true), (2, 0, true, false), (3, 4, false, true), (4, 7, true, true);
  `);
  await db.exec(MIGRAZIONE);
  await db.exec(MIGRAZIONE); // si può rilanciare
}, 60_000);
afterEach(() => db.close());

it("scrivere il prezzo lo rende deciso, come fa commessa_salva che del segno non sa niente", async () => {
  await db.exec("update public.order_items set purchase_price = 23.5, prezzo_fonte = 'manuale' where id = 1");
  expect(await riga(1)).toMatchObject({ prezzo_da_definire: false });
  expect(Number((await riga(1)).purchase_price)).toBe(23.5);
});

it("senza un prezzo nuovo il segno resta: salvare lo zero o un'altra colonna non decide niente", async () => {
  await db.exec("update public.order_items set purchase_price = 0 where id = 1");
  expect((await riga(1)).prezzo_da_definire).toBe(true);
  await db.exec("update public.order_items set prezzo_fonte = null where id = 1");
  expect((await riga(1)).prezzo_da_definire).toBe(true);
});

it("una riga rimasta col prezzo e il segno insieme si sistema al primo salvataggio, anche allo stesso prezzo", async () => {
  await db.exec("update public.order_items set purchase_price = 7 where id = 4");
  expect(await riga(4)).toMatchObject({ prezzo_da_definire: false });
  expect(Number((await riga(4)).purchase_price)).toBe(7);
});

it("chi lo dichiara nella stessa scrittura decide lui, e chi non vede i costi non cambia niente", async () => {
  await db.exec("update public.order_items set purchase_price = 9, prezzo_da_definire = true where id = 3");
  expect((await riga(3)).prezzo_da_definire).toBe(true);
  await db.exec("update public.order_items set purchase_price = 12 where id = 2");
  expect(await riga(2)).toMatchObject({ prezzo_da_definire: true });
  expect(Number((await riga(2)).purchase_price)).toBe(0);
});
