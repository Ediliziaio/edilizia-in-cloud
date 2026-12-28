// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const FILE = "20300131143200_assistenza_chiusa_torna_allo_stato_di_prima.sql";
const sql = () => {
  for (const cartella of ["migrations-pending", "migrations"]) {
    try { return readFileSync(`supabase/${cartella}/${FILE}`, "utf8"); } catch { /* spostata */ }
  }
  throw new Error(`${FILE} non trovata`);
};
const u = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const AZIENDA = u(9), CLIENTE = u(21), COMMESSA = u(50), FIRMATO = u(1), ASSISTENZA = u(2), ALTRO = u(3);
let db: PGlite;
const stato = async () => (await db.query<{ s: string }>(`select current_status_id s from orders where id='${COMMESSA}'`)).rows[0].s;
const avvisi = async () => Number((await db.query<{ n: string }>("select count(*) n from avvisi")).rows[0].n);
const apri = (id: number) => db.exec(`insert into tickets(id,company_id,order_id) values('${u(id)}','${AZIENDA}','${COMMESSA}')`);
const chiudi = (id: number) => db.exec(`update tickets set status='chiuso' where id='${u(id)}'`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema private; create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $f$ select null::uuid $f$;
    create table companies(id uuid primary key, avvisa_cliente_cambio_fase boolean default true);
    create table order_statuses(id uuid primary key, company_id uuid, is_support_phase boolean default false);
    create table orders(id uuid primary key, company_id uuid, customer_id uuid, current_status_id uuid, updated_at timestamptz);
    create table order_status_history(order_id uuid, status_id uuid, changed_by uuid, changed_at timestamptz);
    create table tickets(id uuid primary key, company_id uuid, order_id uuid, status text default 'aperto', fonte text default 'ufficio',
      assigned_to uuid, created_by uuid, customer_id uuid);
    create table avvisi(ordine uuid);
    create function cliente_notifica_invia(a text, b uuid, c uuid, d text, e jsonb) returns void language sql as $f$ insert into avvisi values (c) $f$;
    create function trg_fn_cliente_stato_commessa() returns trigger language plpgsql as $f$ begin return new; end $f$;
    create trigger trg_cliente_stato_commessa after update of current_status_id on orders for each row execute function trg_fn_cliente_stato_commessa();
    create function auto_move_order_to_assistenza() returns trigger language plpgsql as $f$ begin
      if new.fonte <> 'campo' then update orders set current_status_id='${ASSISTENZA}' where id=new.order_id; end if; return new; end $f$;
    create trigger trg_ticket_move_order_to_assistenza after insert on tickets for each row execute function auto_move_order_to_assistenza();
    insert into companies(id) values ('${AZIENDA}');
    insert into order_statuses values ('${FIRMATO}','${AZIENDA}',false),('${ASSISTENZA}','${AZIENDA}',true),('${ALTRO}','${AZIENDA}',false);
    insert into orders values ('${COMMESSA}','${AZIENDA}','${CLIENTE}','${FIRMATO}',now());`);
  await db.exec(sql());
  await db.exec(sql()); // idempotente
}, 60000);
afterAll(() => db.close());
beforeEach(() => db.exec(`delete from tickets; update orders set current_status_id='${FIRMATO}'; delete from avvisi; delete from private.commessa_stato_prima_assistenza;`));

it("chiusa l'ultima assistenza aperta, la commessa torna allo stato di prima senza avvisare il cliente", async () => {
  await apri(100); await apri(101);
  expect(await stato()).toBe(ASSISTENZA);
  expect(await avvisi()).toBe(1); // lo spostamento all'apertura, annunciato nel modulo
  await chiudi(100);
  expect(await stato()).toBe(ASSISTENZA);
  await chiudi(101);
  expect(await stato()).toBe(FIRMATO);
  expect(await avvisi()).toBe(1);
});

it("se lo stato è stato cambiato a mano, resta quello", async () => {
  await apri(100);
  await db.exec(`update orders set current_status_id='${ALTRO}'`);
  await chiudi(100);
  expect(await stato()).toBe(ALTRO);
});

it("eliminare l'unica assistenza riporta indietro, e la segnalazione dal cantiere non conta", async () => {
  await apri(100);
  await db.exec(`insert into tickets(id,company_id,order_id,fonte) values('${u(102)}','${AZIENDA}','${COMMESSA}','campo')`);
  await db.exec(`delete from tickets where id='${u(100)}'`);
  expect(await stato()).toBe(FIRMATO);
});
