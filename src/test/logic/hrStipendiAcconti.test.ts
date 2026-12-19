// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name:string) => readFileSync("supabase/migrations/"+name+".sql","utf8");
const original = migration("20290901150000_stipendi_scadenza_per_cedolino");
const fix = migration("20291213101000_hr_stipendi_acconti");
it("riproduce lo storno del saldo e verifica acconto, saldo, storno e nuovo saldo sullo stesso debito", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema private; create role authenticated; create role anon;
      create table employees(id uuid,first_name text,last_name text);
      create table hr_cedolini(id uuid primary key default gen_random_uuid(),company_id uuid,employee_id uuid,
        stato text,netto numeric,data_pagamento date,anno int,mese int);
      create table scadenze(id uuid primary key default gen_random_uuid(),company_id uuid,tipo text,description text,
        amount numeric,due_date date,status text,is_auto_generated boolean,auto_source text,notes text,paid_amount numeric,paid_date date);
      create function giorno_lavorativo_successivo(date) returns date language sql as $$select $1$$;
      ${original}
      insert into hr_cedolini(company_id,employee_id,stato,netto,anno,mese)
        values(gen_random_uuid(),gen_random_uuid(),'emesso',1800,2026,3);
    `);
    const state = async () => (await db.query(`select c.stato,s.status,(s.amount-s.paid_amount)::int residuo,
      c.data_pagamento is not null saldato from hr_cedolini c join scadenze s on s.id=c.scadenza_id`)).rows;
    const advance = "update scadenze set paid_amount=500,status='parziale',paid_date=null";
    const full = "update scadenze set paid_amount=paid_amount+1300,status='pagata',paid_date='2026-04-15'";
    await db.exec(`begin; ${advance}; ${full}; ${advance};`);
    expect(await state()).toEqual([{stato:"pagato",status:"parziale",residuo:1300,saldato:true}]);
    await db.exec(`rollback; ${fix} ${fix} ${advance}`);
    const partial = [{stato:"emesso",status:"parziale",residuo:1300,saldato:false}];
    const paid = [{stato:"pagato",status:"pagata",residuo:0,saldato:true}];
    expect(await state()).toEqual(partial);
    for (const change of ["stato='bozza'","stato='pagato'","netto=900"]) {
      await expect(db.exec("update hr_cedolini set "+change)).rejects.toThrow(/Acconto/);
    }
    await db.exec(full);
    expect(await state()).toEqual(paid);
    await expect(db.exec("update hr_cedolini set stato='emesso'")).rejects.toThrow(/Storna/);
    await db.exec(advance);
    expect(await state()).toEqual(partial);
    await db.exec(full);
    expect(await state()).toEqual(paid);
    await db.exec("update scadenze set status='da_pagare',paid_amount=0,paid_date=null");
    expect(await state()).toEqual([{stato:"emesso",status:"da_pagare",residuo:1800,saldato:false}]);
    expect((await db.query("select id from scadenze")).rows).toHaveLength(1);
    expect((await db.query("select id from hr_cedolini")).rows).toHaveLength(1);
  } finally {await db.close();}
},30000);
