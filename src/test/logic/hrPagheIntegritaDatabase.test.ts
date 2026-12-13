// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";

const migration = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const base = migration("20281021200000_buste_paga_avvisi_e_intestatario");
const sql = migration("20291213100000_hr_paghe_integrita");
const id = (n: number) => "'10000000-0000-4000-8000-" + String(n).padStart(12, "0") + "'";
const publish = (ids: number[], month = "4") =>
  `select hr_pubblica_selezione_paghe(${id(1)},2026,${month},array[${ids.map(id)}]::uuid[]) as n`;

it("limita la RPC originale, annulla anche gli avvisi se un destinatario cambia e protegge le bozze", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role authenticated; create role anon; create schema auth;
      create type app_role as enum ('super_admin');
      create function auth.uid() returns uuid language sql as $$select null::uuid$$;
      create function has_role(uuid,app_role) returns boolean language sql as $$select false$$;
      create function e_amministratore_di(uuid) returns boolean language sql as $$select $1=${id(1)}$$;
      create table hr_profili(id uuid,company_id uuid,employee_id uuid,user_id uuid,codice_fiscale text);
      create table employees(id uuid,company_id uuid,user_id uuid);
      create table hr_paghe_caricamenti(id uuid,company_id uuid);
      create table hr_paghe_documenti(id uuid primary key,company_id uuid,caricamento_id uuid,hr_profilo_id uuid,
        employee_id uuid, file_path text, tipo text default 'cedolino', anno int default 2026, mese int default 4,
        per_dipendente boolean default true, pubblicato_at timestamptz, sostituito_da uuid,codice_fiscale_letto text);
      create table hr_cedolini(id uuid default gen_random_uuid(), company_id uuid,employee_id uuid,
        anno int,mese int,lordo numeric,contributi_dipendente numeric,contributi_datore numeric,
        ritenute_irpef numeric,netto numeric,stato text,generation_method text,note text,unique(employee_id,anno,mese));
      create table avvisi(batch uuid);
      create function paghe_avvisa_dipendenti(uuid,timestamptz) returns void language sql as $$insert into avvisi values($1)$$;
      create function paghe_scrivi_cedolino(uuid,boolean) returns void language sql as $$select null::void$$;
      ${base.slice(base.indexOf("create or replace function public.paghe_pubblica("))}
      insert into hr_profili values(${id(3)},${id(1)},${id(4)},null,'ABC'),(${id(5)},${id(1)},null,${id(6)},null);
      insert into employees values(${id(4)},${id(1)},null);
      insert into hr_paghe_caricamenti values(${id(7)},${id(1)}),(${id(8)},${id(1)});
      insert into hr_paghe_documenti(id,company_id,caricamento_id,hr_profilo_id,employee_id,file_path,mese)
      values ${[11,12,13,14,15,16].map(n => `(${id(n)},${id(1)},${id(n===15?8:7)},${id(n===14?5:3)},${n===14?"null":id(4)},${id(1)}||'/x.pdf',${n===12?5:4})`).join(",")};
      update hr_paghe_documenti set sostituito_da=${id(11)} where id=${id(13)};
      update hr_paghe_documenti set codice_fiscale_letto='XYZ', tipo='presenze' where id=${id(15)};
      update hr_paghe_documenti set company_id=${id(2)} where id=${id(16)};
      grant select,update,insert on all tables in schema public to authenticated;
      alter table hr_paghe_documenti enable row level security;
      create policy impresa on hr_paghe_documenti to authenticated using(company_id=${id(1)});
      ${sql}
      ${sql}
      set role anon;
    `);
    await expect(db.query(publish([11]))).rejects.toThrow(/permission denied/);
    await db.exec("set role authenticated");
    const insert = (cf:string, publication:string) =>
      `insert into hr_paghe_documenti(id,company_id,caricamento_id,hr_profilo_id,employee_id,file_path,codice_fiscale_letto,pubblicato_at)
       values(${id(19)},${id(1)},${id(7)},${id(3)},${id(4)},${id(1)}||'/test.pdf','${cf}',${publication})`;
    await expect(db.query(insert("ALTRO","null"))).rejects.toThrow(/destinatario/);
    await expect(db.query(insert("ALTRO","now()"))).rejects.toThrow(/destinatario/);
    for (const ids of [[11,11],[12],[13],[16],[11,15]]) {
      await expect(db.query(publish(ids))).rejects.toThrow(/Selezione|destinatario/);
    }
    expect((await db.query("select * from avvisi")).rows).toHaveLength(0);
    expect((await db.query("select id from hr_paghe_documenti where pubblicato_at is not null")).rows).toHaveLength(0);
    expect((await db.query(publish([11,14]))).rows).toEqual([{n:2}]);
    await expect(db.query(publish([11]))).rejects.toThrow(/Selezione/);
    expect((await db.query("select id from hr_paghe_documenti where pubblicato_at is null")).rows).toHaveLength(3);
    await db.exec(`reset role; update hr_paghe_documenti set per_dipendente=false where id=${id(16)}; set role authenticated`);
    expect((await db.query(`select paghe_pubblica(${id(7)}) as n`)).rows).toEqual([{n:1}]);
    await db.query(insert("abc","now()"));
    const draft = (employee: number, amount: string) =>
      `select hr_bozza_paghe(${id(1)},${id(3)},${id(employee)},2026,4,100,${amount},0,null,'')`;
    await expect(db.query(draft(5,"20"))).rejects.toThrow(/Collegamento/);
    await expect(db.query(draft(4,"100.001"))).rejects.toThrow(/importi/);
    await db.query(draft(4,"20"));
    await expect(db.query(draft(4,"10"))).rejects.toThrow(/unique/);
    expect((await db.query("select netto, stato from hr_cedolini")).rows).toEqual([{netto:null,stato:"bozza"}]);
  } finally { await db.close(); }
}, 30000);
