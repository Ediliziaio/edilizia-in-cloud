import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const read = name => readFileSync(new URL("../supabase/migrations/" + name, import.meta.url), "utf8");
const original = read("20290506131000_outreach_liste_operabili.sql");
const enqueue = original.match(/create or replace function public\.outreach_accoda_iscrizioni\([\s\S]*?\$\$;/i)?.[0];
const guard = read("20290704500000_guardia_anche_le_funzioni_chiamate.sql")
  .match(/create or replace function private\.riferimenti_rotti\(\)[\s\S]*?\$\$;/i)?.[0];
const repair = read("20290704800000_ripristina_outreach_marca_in_sequenza.sql");
assert.ok(enqueue && guard, "Definizioni native presenti");
const COMPANY = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-000000000002";
const SEQUENCE = "10000000-0000-4000-8000-000000000001";
const BRAND = "20000000-0000-4000-8000-000000000001";
const ids = [1, 2, 3, 4, 5].map(n => "30000000-0000-4000-8000-" + String(n).padStart(12, "0"));
const db = new PGlite();
let checks = 0;
try {
  await db.exec([
    "create role anon;create role authenticated;create role service_role bypassrls;create schema private;",
    "create table public.outreach_sequences(id uuid primary key,company_id uuid,brand_id uuid,status text);",
    "create table public.outreach_sequence_steps(sequence_id uuid,channel text,step_order integer,subject text,body text);",
    "create table public.marketing_contacts(id uuid primary key,company_id uuid,deleted_at timestamptz,email text,optout_email boolean,unsubscribed boolean,opt_out boolean,ricontatta_dopo timestamptz);",
    "create table public.outreach_enrollments(id uuid primary key default gen_random_uuid(),company_id uuid,sequence_id uuid,contact_id uuid,status text,stop_reason text,current_step integer,next_action_at timestamptz,unique(sequence_id,contact_id));",
    "create table public.outreach_send_queue(company_id uuid,enrollment_id uuid references public.outreach_enrollments(id),contact_id uuid,brand_id uuid,channel text,to_email text,subject text,body text,status text,scheduled_for timestamptz,primo_contatto boolean);",
    "create table public.email_suppressions(company_id uuid,email_normalized text);",
    "create table public.outreach_prospect_contacts(contact_id uuid primary key,company_id uuid,stato text,brand_corrente uuid,updated_at timestamptz);",
    "alter table public.outreach_prospect_contacts enable row level security;",
    "create policy tenant on public.outreach_prospect_contacts to authenticated using(company_id=nullif(current_setting('test.company_id',true),'')::uuid) with check(company_id=nullif(current_setting('test.company_id',true),'')::uuid);",
    "grant usage on schema public to authenticated,service_role;",
    "grant all on all tables in schema public to service_role;",
    "grant select,update on public.outreach_prospect_contacts to authenticated;",
  ].join("\n"));
  await db.exec(enqueue);
  await db.exec("revoke all on function public.outreach_accoda_iscrizioni(uuid,uuid,integer,text,jsonb) from public,anon,authenticated;grant execute on function public.outreach_accoda_iscrizioni(uuid,uuid,integer,text,jsonb) to service_role;");
  await db.exec(guard);
  await db.query("insert into public.outreach_sequences values($1,$2,$3,'active')", [SEQUENCE, COMPANY, BRAND]);
  await db.query("insert into public.outreach_sequence_steps values($1,'email',1,'Oggetto sintetico','Corpo sintetico')", [SEQUENCE]);
  for (let i = 0; i < ids.length; i++) {
    await db.query("insert into public.marketing_contacts values($1,$2,null,$3,$4,false,false,null)", [
      ids[i], i === 4 ? OTHER : COMPANY, "contatto" + i + "@fixture.invalid", i === 2,
    ]);
    await db.query("insert into public.outreach_prospect_contacts values($1,$2,$3,null,null)", [
      ids[i], i === 4 ? OTHER : COMPANY, i === 1 ? "locked" : "new",
    ]);
  }
  await db.query("insert into public.email_suppressions values($1,$2)", [COMPANY, "contatto3@fixture.invalid"]);
  const candidates = ids.map((id, i) => ({ id, email: "contatto" + i + "@fixture.invalid", quando: "2099-01-01T12:00:00Z" }));
  const call = () => db.query("select public.outreach_accoda_iscrizioni($1,$2,1,'active',$3::jsonb) ids", [SEQUENCE, BRAND, JSON.stringify(candidates)]);
  await db.exec("set role service_role;");
  await assert.rejects(call(), error => error.code === "42883" && error.message.includes("outreach_marca_in_sequenza"));
  await db.exec("reset role;");
  assert.equal((await db.query("select count(*)::integer n from public.outreach_enrollments")).rows[0].n, 0);
  assert.equal((await db.query("select count(*)::integer n from public.outreach_send_queue")).rows[0].n, 0);
  checks++;
  assert.deepEqual((await db.query("select funzione,riferimento from private.riferimenti_rotti()")).rows, [
    { funzione: "outreach_accoda_iscrizioni", riferimento: "public.outreach_marca_in_sequenza" },
  ]);
  checks++;

  await db.exec("begin;" + repair + ";commit;");
  const attributes = async () => (await db.query(
    "select p.oid::text oid,pg_get_userbyid(p.proowner) owner,p.prosecdef,p.proconfig,p.proacl::text acl,pg_get_functiondef(p.oid) definition,"
    + "has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated,"
    + "has_function_privilege('service_role',p.oid,'EXECUTE') service_role from pg_proc p where p.oid='public.outreach_marca_in_sequenza(uuid[],uuid)'::regprocedure"
  )).rows[0];
  const first = await attributes();
  const canonical = repair.match(/execute \$definizione\$\n([\s\S]*?)\$definizione\$;/)?.[1];
  assert.equal(first.definition, canonical);
  assert.equal(first.owner, "postgres");
  assert.equal(first.prosecdef, false);
  assert.deepEqual(first.proconfig, ["search_path=public"]);
  assert.equal(first.anon, false);
  assert.equal(first.authenticated, true);
  assert.equal(first.service_role, true);
  checks++;
  await db.exec("begin;" + repair + ";commit;");
  assert.deepEqual(await attributes(), first);
  assert.equal((await db.query("select count(*)::integer n from private.riferimenti_rotti()")).rows[0].n, 0);
  checks++;

  await db.exec("set role service_role;");
  assert.deepEqual((await call()).rows[0].ids.sort(), ids.slice(0, 2));
  assert.deepEqual((await call()).rows[0].ids, []);
  assert.equal((await db.query("select public.outreach_marca_in_sequenza($1::uuid[],$2::uuid) n",
    [ids.slice(0, 2), OTHER])).rows[0].n, 0);
  await db.exec("reset role;");
  assert.equal((await db.query("select count(*)::integer n from public.outreach_enrollments")).rows[0].n, 2);
  assert.equal((await db.query("select count(*)::integer n from public.outreach_send_queue")).rows[0].n, 2);
  const states = (await db.query("select contact_id,stato,brand_corrente,updated_at is not null aggiornato from public.outreach_prospect_contacts order by contact_id")).rows;
  assert.ok(states.slice(0, 2).every(row => row.stato === "in_sequence" && row.brand_corrente === BRAND && row.aggiornato));
  assert.ok(states.slice(2).every(row => row.stato === "new" && row.brand_corrente === null && !row.aggiornato));
  checks++;

  await db.exec("set role anon;");
  await assert.rejects(db.query("select public.outreach_marca_in_sequenza($1::uuid[],$2::uuid)", [ids, BRAND]), error => error.code === "42501");
  await db.exec("reset role;");
  checks++;
  await db.query("update public.outreach_prospect_contacts set stato='new',brand_corrente=null where contact_id=any($1::uuid[])", [[ids[0], ids[4]]]);
  await db.exec("set test.company_id='" + COMPANY + "';set role authenticated;");
  assert.equal((await db.query("select public.outreach_marca_in_sequenza($1::uuid[],$2::uuid) n", [[ids[0], ids[4]], BRAND])).rows[0].n, 1);
  await db.exec("reset role;");
  assert.deepEqual((await db.query("select stato,brand_corrente from public.outreach_prospect_contacts where contact_id=$1", [ids[4]])).rows[0], { stato: "new", brand_corrente: null });
  checks++;
  console.log(JSON.stringify({ ok: true, checks, native_enqueue: "atomic", failed_missing_helper: "rolled_back",
    reapply: "unchanged", security_invoker: true, anon: "denied", tenant_rls: "respected",
    duplicates_optouts_suppressions_other_company: "excluded", production: false }));
} catch (error) {
  console.error(JSON.stringify({ ok: false, checks,
    sqlstate: typeof error?.code === "string" && /^[A-Z0-9]{5}$/.test(error.code) ? error.code : null }));
  process.exitCode = 1;
} finally {
  await db.close();
}
