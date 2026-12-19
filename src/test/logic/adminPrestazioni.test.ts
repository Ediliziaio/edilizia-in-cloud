// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("limita il monitoraggio al super admin e restituisce solo aggregati autorizzati", async () => {
  const db = new PGlite();
  const sql = readFileSync("supabase/migrations/20291215230201_admin_prestazioni.sql", "utf8");
  try {
    await db.exec(`
      create role authenticated;
      create role anon;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$select md5('demo')::uuid$$;
      create type public.app_role as enum ('super_admin');
      create function public.has_role(uuid,app_role) returns boolean language sql as $$select false$$;
      create function public.utente_bloccato() returns boolean language sql as $$select false$$;
      create table public.web_vitals_events(path text,value float,name text,created_at timestamptz default now());
      insert into web_vitals_events(path,value,name) values
        ('/azienda/attivita/demo',200,'LCP'),('/azienda/attivita',400,'LCP'),('/azienda/privata',700,'LCP');
    ` + sql);
    const read = () => db.query<{ dati: unknown }>("select admin_prestazioni() as dati").then(r => r.rows[0].dati);
    await expect(read()).rejects.toThrow(/riservato/);
    await db.exec("create or replace function public.has_role(uuid,app_role) returns boolean language sql as $$select true$$");
    const pagine = [{ sezione:"attivita",campioni:2,mediana:300,p95:390 }];
    expect(await read()).toEqual({ dal:null, letture:null, pagine });
    // PGlite non include pg_stat_statements. Simuliamo solo il catalogo dell'estensione.
    await db.exec(`
      create schema extensions;
      create view extensions.pg_stat_statements_info as select now() stats_reset;
      create view extensions.pg_stat_statements as
        select (select oid from pg_roles where rolname='authenticated') userid,(select oid from pg_database where datname=current_database()) dbid,
          true toplevel, 'WITH pgrst_source AS (SELECT "public"."' || nome || '"())' query, 2 calls, 3000 total_exec_time, 2000 max_exec_time
          from (values ('bank_movimenti_elenco'),('cg_get_ce_safe'),('privata')) v(nome);
    ` + sql.replace(/select n.nspname into ns from pg_extension[^;]+;/,"ns:='extensions';"));
    expect(await read()).toEqual({ dal:expect.any(String),pagine,
      letture:[{operazione:"bank_movimenti_elenco",chiamate:2,media:1500,picco:2000,secondi:3},
        {operazione:"cg_get_ce_safe",chiamate:2,media:1500,picco:2000,secondi:3}] });
    await db.exec("create or replace function public.utente_bloccato() returns boolean language sql as $$select true$$");
    await expect(read()).rejects.toThrow(/riservato/);
  } finally { await db.close(); }
}, 30000);
