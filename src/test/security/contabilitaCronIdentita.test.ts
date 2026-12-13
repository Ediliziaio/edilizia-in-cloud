import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
it('riproduce il diniego cron e ammette solo identità database attendibili o utenti autorizzati',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create role authenticated;create role service_role;create schema auth;create schema private;
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('qa.uid',true),'')::uuid$$;
   create function auth.role() returns text language sql stable as $$select current_setting('qa.claim',true)$$;
   create function public.contabilita_puo_scrivere(uuid) returns boolean language sql stable as $$select current_setting('qa.allowed',true)='true'$$;
   create function public.contabilita_puo_leggere(uuid) returns boolean language sql stable as $$select current_setting('qa.allowed',true)='true'$$;
   create function private.fattura_collisioni_verifica_periodo(uuid,date,date) returns void language sql as $$select$$;
   create function private.fattura_collisioni_verifica_finanza(uuid) returns void language sql as $$select$$;
   create table private.fattura_collisioni_segnalazioni(company_id uuid,archivio_a text,archivio_b text,id_a uuid,id_b uuid);
   create table public.invoices(company_id uuid,id uuid,issue_date date);create table public.documenti_fiscali(company_id uuid,id uuid,data_emissione date);
   grant usage on schema private,auth to authenticated,service_role;
   select set_config('qa.claim','service_role',false),set_config('qa.uid','',false),set_config('qa.allowed','false',false);`);
  const migration=readFileSync('supabase/migrations/20290809001000_contabilita_cron_identita_database.sql','utf8');
  const extra=" or (session_user='postgres' and coalesce(current_setting('role',true),'')='none' and auth.uid() is null)";
  const originale=migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION')).replaceAll(extra,'').replaceAll("and (coalesce(current_setting('role',true),'')='service_role')", "and coalesce(current_setting('role',true),'')='service_role'");
  await db.exec(originale);
  await db.exec("revoke all on function private.fattura_collisioni_prepara_contabilita(uuid,integer,boolean,boolean) from public;grant execute on function private.fattura_collisioni_prepara_contabilita(uuid,integer,boolean,boolean) to authenticated,service_role");
  const acl=(await db.query("select proacl::text acl from pg_proc where oid='private.fattura_collisioni_prepara_contabilita(uuid,integer,boolean,boolean)'::regprocedure")).rows;
  const call="select private.fattura_collisioni_prepara_contabilita('00000000-0000-0000-0000-000000000001',2026,false,true)";
  await expect(db.exec(call)).rejects.toThrow(/Accesso negato/);
  await db.exec(migration);await db.exec(migration);await db.exec(call);
  expect((await db.query("select proacl::text acl from pg_proc where oid='private.fattura_collisioni_prepara_contabilita(uuid,integer,boolean,boolean)'::regprocedure")).rows).toEqual(acl);
  await db.exec('set role authenticated');
  await expect(db.exec(call)).rejects.toThrow(/Accesso negato/);
  await db.exec("select set_config('qa.uid','00000000-0000-0000-0000-000000000002',false),set_config('qa.allowed','true',false),set_config('qa.claim','authenticated',false)");
  await db.exec(call);
  await db.exec("select set_config('qa.allowed','false',false)");await expect(db.exec(call)).rejects.toThrow(/Accesso negato/);
  await db.exec("reset role;set role service_role;select set_config('qa.claim','service_role',false),set_config('qa.uid','',false)");await db.exec(call);
  await db.exec("reset role;select set_config('qa.claim','authenticated',false)");await expect(db.exec(call)).rejects.toThrow(/Accesso negato/);
  await db.exec("create or replace function private.fattura_collisioni_prepara_contabilita(p_company uuid,p_anno integer,p_anteprima boolean,p_generazione boolean) returns void language sql as $$select$$");
  await expect(db.exec(migration)).rejects.toThrow(/diversa dalla versione verificata/);
 } finally {await db.close();}
},60000);
