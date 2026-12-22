import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const db = new PGlite();
const sql = readFileSync("supabase/migrations/20291213200000_attivita_pianificazione.sql","utf8");
const fixture = readFileSync("scripts/attivita/collaborazione.mjs","utf8").split("await db.exec(`")[1].split("`);")[0];
const value = async query => (await db.query(query)).rows[0].v;
try {
  await db.exec(fixture);
  await db.exec(`
    alter table tasks alter column id set default gen_random_uuid(),
      add column planned_start date, add column updated_at timestamptz default now(),
      add column completed_at timestamptz, add column source_kind text, add column source_id uuid;
    create table quotes(id uuid primary key, company_id uuid, status text);
    create table user_roles(user_id uuid, role text);
    insert into user_roles select id,'company_staff' from profiles;
    grant insert,update,select on quotes to authenticated;
  `);
  await db.exec(sql.slice(sql.indexOf("create function public.attivita_piano("),sql.indexOf("-- Risposte e menzioni")));
  await db.exec(sql.slice(sql.indexOf("create table public.task_quote_rules("),sql.indexOf("revoke all on function public.task_close_clock()")));
  await db.exec("set role authenticated");
  const rules = "select attivita_regole(get_effective_company_id(),'save',jsonb_build_array(jsonb_build_object('owner',md5('staff')::uuid,'title','Misure','days',0),jsonb_build_object('owner',md5('staff')::uuid,'title','Posa','days',4)))";
  await db.exec("set app.who='staff'");
  await assert.rejects(db.exec(rules),{code:"42501"});
  await db.exec("set app.who='admin'");
  await db.exec(rules);
  await db.exec("insert into quotes values(md5('q')::uuid,get_effective_company_id(),'accepted');update quotes set status='firmata'");
  const rows = (await db.query("select id,updated_at::text as version,due_date::text as end from tasks where source_kind='quotes' order by id")).rows;
  assert.equal(rows.length,2);
  assert.equal(await value("select max(due_date)-min(due_date) v from tasks where source_kind='quotes'"),4);
  const move = items => db.query("select attivita_piano(get_effective_company_id(),'move',$1::jsonb) v",[JSON.stringify(items)]);
  const changes = rows.map(r=>({...r,start:null,end:"2030-01-02"}));
  await assert.rejects(move([changes[0],{...changes[1],version:"2000-01-01"}]));
  assert.equal(await value("select count(*)::int v from tasks where due_date='2030-01-02'"),0);
  await db.exec("set app.who='staff'");
  await assert.rejects(move(changes),{code:"42501"});
  await db.exec("set app.who='admin'");
  await move(changes);
  assert.equal(await value("select count(*)::int v from tasks where due_date='2030-01-02'"),2);
  await assert.rejects(move(changes));
  console.log("OK regole, accettazione, duplicati, scadenze relative, ruoli, conflitto e rollback atomico");
} finally { await db.close(); }
