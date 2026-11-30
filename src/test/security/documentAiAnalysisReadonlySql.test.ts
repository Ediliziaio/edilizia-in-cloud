import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
const company = "d2000000-0000-4000-a000-000000000002", other = "d2000000-0000-4000-a000-000000000003";
const user = "a2000000-0000-4000-a000-000000000001", rowId = "a2000000-0000-4000-a000-000000000002";
let db: PGlite, beforeFixWrites = 0;
const sql = () => readFileSync("supabase/migrations/20290724101000_document_analysis_sola_lettura.sql", "utf8");
const insert = (companyId = company) => db.query(`insert into document_analysis_results(company_id,storage_bucket,storage_path,doc_type,parser_used,status)
  values($1,'documenti-smart','test.pdf','ddt','test','pending') returning id`, [companyId]);
beforeAll(async () => {
  db = new PGlite(); await db.waitReady;
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select '${user}'::uuid$$;
    create table companies(id uuid primary key); create table ai_brain_documents(id uuid primary key);
    create table profiles(id uuid primary key,company_id uuid);
    create table multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz);
    create table staff_permissions(user_id uuid,company_id uuid,sola_lettura boolean);
    create function aziende_con_permesso(text) returns uuid[] language sql stable as $$select '{}'::uuid[]$$;
    create function utente_bloccato() returns boolean language sql stable as $$select coalesce(current_setting('test.blocked',true),'false')='true'$$;
    create function e_solo_campo() returns boolean language sql stable as $$select coalesce(current_setting('test.field_only',true),'false')='true'$$;
    insert into companies values('${company}'),('${other}'); insert into auth.users values('${user}');
    insert into profiles values('${user}','${company}'); insert into staff_permissions values('${user}','${company}',true);
    grant usage on schema public,auth to authenticated,service_role;
    grant select on profiles,multi_company_access to authenticated;`);
  const helper = readFileSync("supabase/migrations/20280918130000_modifica_segue_visibilita_e_sola_lettura.sql", "utf8");
  await db.exec(helper.slice(helper.indexOf("create or replace function public.utente_sola_lettura"), helper.indexOf("-- Le tabelle senza una colonna")));
  const foundation = readFileSync("supabase/migrations/20270201000600_mp07_document_analyzer_audit.sql", "utf8");
  await db.exec(foundation.slice(foundation.indexOf("CREATE TABLE IF NOT EXISTS"), foundation.indexOf("-- View KPI")));
  await db.exec(`grant delete on document_analysis_results to authenticated;
    grant select,insert,update,delete on document_analysis_results to service_role;
    create policy blocco_utente_bloccato on document_analysis_results as restrictive for all to authenticated
      using (not utente_bloccato()) with check (not utente_bloccato());
    create policy permessi_solo_ufficio on document_analysis_results as restrictive for all to authenticated
      using (not e_solo_campo()) with check (not e_solo_campo());
    insert into document_analysis_results(id,company_id,storage_bucket,storage_path,doc_type,parser_used,status)
      values('${rowId}','${company}','documenti-smart','original.pdf','ddt','test','pending');
    set role authenticated;`);
  beforeFixWrites = (await db.query("update document_analysis_results set status='processing' where id=$1 returning id", [rowId])).rows.length;
  await db.exec("reset role"); await db.exec(sql()); await db.exec(sql()); // Idempotenza reale della migrazione.
});
afterAll(async () => { await db.close(); });
beforeEach(async () => {
  await db.exec(`reset role; select set_config('test.blocked','false',false),set_config('test.field_only','false',false);
    update staff_permissions set sola_lettura=true;
    delete from document_analysis_results where id <> '${rowId}';
    insert into document_analysis_results(id,company_id,storage_bucket,storage_path,doc_type,parser_used,status)
      values('${rowId}','${company}','documenti-smart','original.pdf','ddt','test','pending')
      on conflict(id) do update set status='pending',company_id='${company}',structured_fields=null;
    set role authenticated;`);
});
it("riproduce il gap precedente: readonly poteva aggiornare audit, ora legge ma non aggiorna", async () => {
  expect(beforeFixWrites).toBe(1);
  expect((await db.query("select id from document_analysis_results where id=$1", [rowId])).rows).toHaveLength(1);
  expect((await db.query("update document_analysis_results set status='success' where id=$1 returning id", [rowId])).rows).toHaveLength(0);
});
it("readonly non inserisce e non cancella le analisi", async () => {
  await expect(insert()).rejects.toMatchObject({ code: "42501" });
  expect((await db.query("delete from document_analysis_results where id=$1 returning id", [rowId])).rows).toHaveLength(0);
  expect((await db.query("select id from document_analysis_results where id=$1", [rowId])).rows).toHaveLength(1);
});
it("editor conserva insert/update/delete e non acquisisce accesso ad altre aziende", async () => {
  await db.exec("reset role; update staff_permissions set sola_lettura=false; set role authenticated");
  const created = await insert(); expect(created.rows).toHaveLength(1);
  expect((await db.query("update document_analysis_results set status='review_required' where id=$1 returning id", [rowId])).rows).toHaveLength(1);
  expect((await db.query("delete from document_analysis_results where id=$1 returning id", [rowId])).rows).toHaveLength(1);
  await expect(insert(other)).rejects.toMatchObject({ code: "42501" });
});
it.each(["test.blocked", "test.field_only"])("restrizione preesistente %s resta attiva anche per editor", async flag => {
  await db.exec("reset role; update staff_permissions set sola_lettura=false; set role authenticated");
  await db.query("select set_config($1,'true',false)", [flag]);
  expect((await db.query("select id from document_analysis_results")).rows).toHaveLength(0);
  expect((await db.query("update document_analysis_results set status='success' returning id")).rows).toHaveLength(0);
  await expect(insert()).rejects.toMatchObject({ code: "42501" });
});
it("service_role mantiene acquisizione, checkpoint e completamento del worker anche con readonly utente", async () => {
  await db.exec("reset role; set role service_role");
  const created = await insert(); expect(created.rows).toHaveLength(1);
  const token = "b2000000-0000-4000-a000-000000000001";
  const claim = await db.query<{ version: string }>(`update document_analysis_results set status='processing',structured_fields=jsonb_build_object('_analysis_claim',$2::text)
    where id=$1 and company_id=$3 and status='pending' returning updated_at::text as version`, [rowId, token, company]);
  expect(claim.rows).toHaveLength(1);
  const completed = await db.query(`update document_analysis_results set status='success'
    where id=$1 and company_id=$2 and status='processing' and updated_at=$3::timestamptz
    and structured_fields->>'_analysis_claim'=$4 returning id`, [rowId, company, claim.rows[0].version, token]);
  expect(completed.rows).toHaveLength(1);
});
it("migrazione aggiunge soltanto tre policy restrictive, non altera SELECT o grant", async () => {
  const policies = await db.query<{ cmd: string; permissive: string }>("select cmd,permissive from pg_policies where tablename='document_analysis_results' and policyname like 'document_analysis_readonly_%' order by cmd");
  expect(policies.rows).toEqual([{ cmd: "DELETE", permissive: "RESTRICTIVE" }, { cmd: "INSERT", permissive: "RESTRICTIVE" }, { cmd: "UPDATE", permissive: "RESTRICTIVE" }]);
});
