import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
const db = new PGlite();
const azienda = "45000000-0000-4000-8000-000000000001";
const altra = "45000000-0000-4000-8000-000000000002";
const impianto = "45000000-0000-4000-8000-000000000003";
const migrazione = () => readFile("supabase/migrations/20290810110500_ticket_manutenzione_azienda.sql", "utf8");
beforeAll(async () => {
  await db.exec(`create table impianti_cliente(id uuid primary key, company_id uuid not null);
    create table tickets(id uuid primary key, company_id uuid not null, impianto_id uuid references impianti_cliente(id) on delete set null);
    insert into impianti_cliente values ('${impianto}', '${azienda}');`);
  await db.exec(await migrazione());
}, 20_000);
afterAll(() => db.close());
it("rifiuta sul server l'intervento collegato alla manutenzione di un'altra azienda", async () => {
  await expect(db.query("insert into tickets values (gen_random_uuid(), $1, $2)", [altra, impianto])).rejects.toThrow(/tickets_impianto_id_fkey/);
});
it("accetta la manutenzione dell'azienda ma non permette di spostare il ticket su un'altra", async () => {
  const { rows } = await db.query<{ id: string }>("insert into tickets values (gen_random_uuid(), $1, $2) returning id", [azienda, impianto]);
  await expect(db.query("update tickets set company_id=$1 where id=$2", [altra, rows[0].id])).rejects.toThrow(/tickets_impianto_id_fkey/);
});
it("resta possibile un intervento senza manutenzione e la migrazione è ripetibile", async () => {
  await db.query("insert into tickets values (gen_random_uuid(), $1, null)", [altra]);
  await db.exec(await migrazione());
  const { rows } = await db.query("select convalidated from pg_constraint where conname='tickets_impianto_id_fkey'");
  expect(rows).toEqual([{ convalidated: true }]);
  expect((await db.query("select conname from pg_constraint where conrelid='tickets'::regclass and confrelid='impianti_cliente'::regclass")).rows).toHaveLength(1);
});
it("eliminare la manutenzione conserva il ticket e la sua azienda", async () => {
  const { rows } = await db.query<{ id: string }>("insert into tickets values (gen_random_uuid(), $1, $2) returning id", [azienda, impianto]);
  await db.query("delete from impianti_cliente where id=$1", [impianto]);
  expect((await db.query("select company_id,impianto_id from tickets where id=$1", [rows[0].id])).rows).toEqual([{ company_id: azienda, impianto_id: null }]);
});
