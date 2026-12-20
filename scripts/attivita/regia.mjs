// Database effimero. I permessi simulati non sostituiscono i test RLS in staging.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const company = '00000000-0000-0000-0000-000000000001';
await db.exec(`
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as 'select md5(''me'')::uuid';
create function get_effective_company_id() returns uuid language sql as $$select '${company}'::uuid$$;
create function utente_bloccato() returns boolean language sql as 'select false';
create function utente_e_cliente_esterno() returns boolean language sql as 'select false';
create function e_amministratore_di(uuid) returns boolean language sql as 'select true';
create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as 'select false';
create table tasks(id uuid,company_id uuid default get_effective_company_id(), title text,notes text,status text default 'da_fare',priority text,category text,assigned_to uuid,due_date date,completed_at timestamptz,sort_order int,created_at timestamptz,order_id uuid);
create view tasks_personali_e_aree as select * from tasks where assigned_to=auth.uid();
create table profiles(id uuid,company_id uuid,first_name text,last_name text);
create table orders(id uuid,company_id uuid,order_code text,description text,deleted_at timestamptz);
create table company_task_statuses(company_id uuid,value text,stage text,order_index int);
`);
for (const name of readdirSync("supabase/migrations").sort().filter(n => /^(20290824100000|20291224110000)_/.test(n)))
  await db.exec(readFileSync("supabase/migrations/"+name,"utf8"));
async function page(filters,offset=0){
  const res=await db.query("select attivita_elenco_pagina($1,$2,$3,50,true,'2026-12-20') as result",[company, JSON.stringify(filters),offset]);
  return res.rows[0].result;
}
for(const n of [51,125,1001]){
 await db.exec(`truncate tasks;
 insert into tasks(id,sort_order,title,due_date,priority) select md5(i::text)::uuid,i,case when i>50 then 'ritardo' else 'domani' end,date '2026-12-20'+case when i>50 then -1 else 1 end,'alta' from generate_series(1,${n})i;`);
 const base=await page({});
 assert.equal(base.stats.overdue,n-50);
 const overdue=new Set();
 for(let offset=0;offset<n-50;offset+=50){
  for(const id of (await page({status:"overdue"},offset)).ids) overdue.add(id);
 }
 assert.equal(overdue.size,n-50);
 assert.ok(base.ids.every(id=>!overdue.has(id)));
 assert.equal((await page({search:'domani',scopeStats:true})).stats.overdue,0);
 assert.equal((await page({search:'domani'})).stats.overdue,n-50);
 assert.equal((await page({fromDay:'2026-12-21',toDay:'2026-12-21'})).filtered_total,50);
 assert.equal((await page({report:true})).report.total,n);
 console.log('OK',n);
}
await db.exec(`insert into company_task_statuses values(get_effective_company_id(),'finita','done',45);
update tasks set status='finita',created_at='2026-12-18 00:00Z',completed_at='2026-12-19 23:00Z' where sort_order=1;
update tasks set status='in_attesa' where sort_order=51;`);
const report=(await page({report:true,status:'active'})).report;
assert.equal(report.completed,1);
assert.equal(report.total,1001);
assert.equal(report.avgHours,47);
assert.equal(report.days['2026-12-20'],1);
assert.equal(report.statuses.finita,1);
assert.equal((await page({status:'blocked-overdue'})).filtered_total,1);
assert.equal((await page({report:true,search:'assente'})).report.avgHours,null);
await assert.rejects(db.query("select attivita_elenco_pagina(md5('B')::uuid)"));
await db.close();
console.log('OK stati, giorni, statistiche e azienda');
