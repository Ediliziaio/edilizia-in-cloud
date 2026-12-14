// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, expect, it } from "vitest";

const db = new PGlite();
const sql = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const id = (n: number) => "10000000-0000-4000-8000-" + String(n).padStart(12, "0");
const company = id(1), ordine = id(2), rapporto = id(3), stock = id(4), deposito = id(5), movimento = id(6);
const materiali = (q: number, extra = {}) => JSON.stringify([{ nome: "Malta", quantita: q, unita: "pz", ...extra }]);
const scarico = `
  update warehouse_stock set quantity=quantity-20;
  insert into warehouse_movements(id,stock_item_id,movement_type,quantity,unit_cost,company_id,order_id,warehouse_id)
    values ('${movimento}','${stock}','scarico',20,10,'${company}','${ordine}','${deposito}');
  insert into rapportino_materiali_regolarizzati(rapportino_id,chiave,movimento_id)
    values ('${rapporto}','malta|pz','${movimento}');`;
const saldo = async () => (await db.query("select quantity::int q,(select count(*)::int from warehouse_movements) n from warehouse_stock")).rows[0];
beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema private;
    create function auth.uid() returns uuid language sql as $$select '${id(11)}'::uuid$$;
    create table campo_rapportini(id uuid primary key,company_id uuid,order_id uuid,stato text,annullato_at timestamptz,materiali_usati jsonb);
    create table warehouse_stock(id uuid primary key,company_id uuid,warehouse_id uuid,quantity numeric,quantity_reserved numeric,unita_misura text,updated_at timestamptz);
    create table warehouse_movements(id uuid primary key default gen_random_uuid(),stock_item_id uuid,movement_type text,quantity numeric,unit_cost numeric,
      company_id uuid,order_id uuid,warehouse_id uuid,phase_id uuid,order_item_id uuid,notes text,performed_by uuid,rientro_commessa boolean);
    create table rapportino_materiali_regolarizzati(rapportino_id uuid,chiave text,movimento_id uuid,ignorato boolean default false,primary key(rapportino_id,chiave));
    insert into campo_rapportini values ('${rapporto}','${company}','${ordine}','approvato',null,'${materiali(20)}');
    insert into warehouse_stock values ('${stock}','${company}','${deposito}',100,0,'pz');
  `);
}, 30000);
afterAll(async () => { await db.close(); });

it("riproduce il rientro indebito precedente con la chiave nome e unità", async () => {
  const precedente = sql("20290116220000_rapportino_scarico_magazzino");
  await db.exec("begin;" + precedente.slice(precedente.indexOf("create or replace function public.rapportino_scarichi_ripristina")));
  await db.exec(scarico);
  await db.query("update campo_rapportini set materiali_usati=$1", [materiali(20, { note: "test" })]);
  expect(await saldo()).toEqual({ q: 100, n: 2 });
  await db.exec("rollback");
});

it("mantiene lo scarico dopo una nota e restituisce solo il delta 20 → 15 → 12 e poi 12 all'annullamento", async () => {
  await db.exec("begin;" + sql("20291213145100_rapportino_rientri_quantita") + "commit;");
  await db.exec(scarico);
  for (const [q, n] of [[20,1],[15,2],[15,2],[12,3]]) {
    await db.query("update campo_rapportini set materiali_usati=$1", [materiali(q, { note: "test" })]);
    expect(await saldo()).toEqual({ q: 100 - q, n });
  }
  await db.exec("update campo_rapportini set annullato_at=now(); update campo_rapportini set annullato_at=now()");
  expect(await saldo()).toEqual({ q: 100, n: 4 });
  expect((await db.query("select quantity::int q,unit_cost::int costo from warehouse_movements where movement_type='carico' order by quantity")).rows)
    .toEqual([{ q: 3, costo: 10 }, { q: 5, costo: 10 }, { q: 12, costo: 10 }]);
});

it("annulla l'intera transazione se il prelievo intacca le riserve o il materiale è del cliente", async () => {
  await db.exec("truncate warehouse_movements;update campo_rapportini set annullato_at=null;update warehouse_stock set quantity_reserved=90");
  await expect(db.exec(scarico)).rejects.toThrow(/riservate/);
  expect(await saldo()).toEqual({ q: 100, n: 0 });
  await db.exec("update warehouse_stock set quantity_reserved=0");
  await db.query("update campo_rapportini set materiali_usati=$1", [materiali(20, { provenienza: "cliente" })]);
  await expect(db.exec(scarico)).rejects.toThrow(/cliente/);
  expect(await saldo()).toEqual({ q: 100, n: 0 });
});
