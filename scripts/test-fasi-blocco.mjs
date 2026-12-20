import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create table order_work_phases(id uuid primary key,company_id uuid, order_id uuid,name text, status text default 'da_iniziare', percentuale numeric, iniziata_il date, completata_il date);
    create table company_costs(order_work_phase_id uuid);
    create table order_phase_assignments(phase_id uuid,cost_consuntivo numeric,hours numeric,is_paid boolean);
    create table order_employees(phase_id uuid,total_cost numeric,hours_worked numeric,is_paid boolean);
    create table order_external_teams(phase_id uuid,total_cost numeric,is_paid boolean);
    create table order_items(phase_id uuid,is_paid boolean, deposit_paid boolean,balance_paid boolean,quantity_received numeric);
    create table warehouse_movements(phase_id uuid);
    create table avanzamento_movimenti(fase_id uuid,sottofase_id uuid);
    create table avanzamento_dal_rapportino(phase_id uuid);
    create table sal_voci(fase_id uuid);
    create table appalto_rendiconto_righe(fase_id uuid,voce_computo_id uuid);
    create table order_work_phase_voci(id uuid,phase_id uuid);
    create table subappalto_affidamenti(voce_id uuid);
    create table order_work_subphases(id uuid,phase_id uuid references order_work_phases on delete cascade,fatta boolean,iniziata_il date,percentuale numeric,quantita_fatta numeric);
    create table sal_voci_sottofasi(sottofase_id uuid);
    create table sottofasi_dal_rapportino(subphase_id uuid);
    create table campo_rapportini(order_id uuid,fasi_lavorate jsonb,materiali_usati jsonb);
  `);
  await db.exec(readFileSync("supabase/migrations/20291215140000_elimina_fasi_selezionate.sql","utf8"));
  const [a,o,x,y] = Array.from({length:4},()=>crypto.randomUUID());
  await db.exec(`insert into order_work_phases(id,company_id,order_id,name) values ('${x}','${a}','${o}','A'),('${y}','${a}','${o}','B');
    insert into order_work_subphases(id,phase_id) values(gen_random_uuid(),'${y}');`);
  const remove = (company=a) => db.query("select elimina_fasi_selezionate($1,$2,$3) as n",[company,o,[x,y]]);
  await assert.rejects(remove(crypto.randomUUID()),/Nessuna fase/);
  await db.exec(`grant select, delete on order_work_phases to authenticated;
    alter table order_work_phases enable row level security;
    create policy visibili on order_work_phases for select using (true);
    create policy modificabili on order_work_phases for delete using (name='A');
    set role anon;`);
  await assert.rejects(remove(),/permission denied/);
  await db.exec("reset role; set role authenticated;");
  await assert.rejects(remove(),/Nessuna fase/);
  await db.exec("reset role; alter policy modificabili on order_work_phases using (true);");
  assert.equal((await db.query("select * from order_work_phases")).rows.length,2);
  for (const [table,values] of [
    ["company_costs",`'${y}'`],["sal_voci",`'${y}'`],["campo_rapportini",`'${o}','[{"id":"${y}"}]',null`]
  ]) {
    await db.exec(`insert into ${table} values (${values})`);
    await db.exec("set role authenticated");
    await assert.rejects(remove(),/Nessuna fase/);
    await db.exec("reset role");
    assert.equal((await db.query("select * from order_work_phases")).rows.length,2);
    await db.exec(`delete from ${table}`);
  }
  await db.exec("set role authenticated");
  await db.exec("begin; select set_config('eic.fasi_in_blocco','off',true);");
  assert.equal((await remove()).rows[0].n,2);
  assert.equal((await db.query("select current_setting('eic.fasi_in_blocco') as flag")).rows[0].flag,"off");
  await db.exec("commit");
  await db.exec("reset role");
  assert.equal((await db.query("select * from order_work_subphases")).rows.length,0);
  console.log("OK");
} finally { await db.close(); }
