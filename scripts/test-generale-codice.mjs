import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const a = "00000000-0000-0000-0000-000000000001";
const b = "00000000-0000-0000-0000-000000000002";
const sql = name => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const original = sql("20281030270000_commesse_generali");
const start = original.indexOf("create or replace function public.commessa_generale_crea(");
const end = original.indexOf("to authenticated;", original.indexOf("grant execute on function public.commessa_generale_aggiorna(", start));
assert.ok(start >= 0 && end > start);
await db.exec(`
create role authenticated; create role anon;
create schema auth;
grant usage on schema auth to authenticated;
create function auth.uid() returns uuid language sql as $$select current_setting('qa.actor')::uuid$$;
create table orders(id uuid primary key, company_id uuid, created_by uuid, description text, workflow_kind text,
 total_amount numeric, order_code text, customer_id uuid, client_name text, updated_at timestamptz, deleted_at timestamptz);
create unique index orders_company_order_code_uniq on orders(company_id,lower(order_code));
create table commesse_generali(order_id uuid, company_id uuid, modello text, valore_riferimento numeric, created_by uuid, updated_at timestamptz);
create table company_commesse_generali_settings(company_id uuid, modelli_attivi text[]);
insert into company_commesse_generali_settings values ('${a}',array['sviluppo']), ('${b}',array['sviluppo']);
create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1 = $3$$;
create function public.get_order_company_id(uuid) returns uuid language sql as $$select company_id from orders where id=$1$$;
create function public.prossimo_numero_commessa(uuid) returns text language sql as $$select 'AUTO'::text$$;
grant select,update(order_code) on orders to authenticated;
alter table orders enable row level security;
create policy propria on orders to authenticated using (company_id=auth.uid());
${original.slice(start,end+"to authenticated;".length)}
${sql("20291214040000_generale_aggiorna_codice")}
set role authenticated;
set qa.actor = '${a}';
`);
const row = async (q, args=[]) => (await db.query(q,args)).rows[0];
const create = async code => (await row("select commessa_generale_crea($1,'sviluppo','Prima',null,100,$2) as id",[a,code])).id;
const first = await create(null);
const id = await create("  INT-1 ");
const read = id => row("select order_code,description,customer_id from orders where id=$1",[id]);
assert.equal((await read(first)).order_code,"AUTO");
assert.equal((await read(id)).order_code,"INT-1");
const rename = (code,old="INT-1",name="Tentativo") => row("select commessa_generale_aggiorna_con_codice($1,$2,200,'sviluppo',$3,$4)",[id,name,code,old]);
await assert.rejects(rename("auto"), {code:"23505"});
await assert.rejects(rename("  "), {code:"22023"});
await assert.rejects(rename("INT-2","vecchio"), {code:"P0002"});
assert.deepEqual(await read(id), {order_code:"INT-1",description:"Prima",customer_id:null});
await db.exec("reset role");
assert.equal((await row("select valore_riferimento from commesse_generali where order_id=$1",[id])).valore_riferimento,"100");
await db.exec("set role authenticated");
await rename(" INT-2 ","INT-1","Dopo");
assert.deepEqual(await read(id), {order_code:"INT-2",description:"Dopo",customer_id:null});
await db.exec("set qa.actor = '"+b+"'");
await assert.rejects(rename("INT-3","INT-2"),{code:"42501"});
await db.exec("set role anon");
await assert.rejects(rename("INT-4","INT-2"),{code:"42501"});
await db.close();
console.log("OK · creazione senza cliente, codici automatici e manuali, modifica, conflitti, rollback e accessi");
