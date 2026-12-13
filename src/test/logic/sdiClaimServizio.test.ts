import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const migration=readFileSync('supabase/migrations/20290808210000_sdi_claim_servizio.sql','utf8');
const a='10000000-0000-4000-8000-000000000001',b='20000000-0000-4000-8000-000000000001',id='10000000-0000-4000-8000-000000000002';
async function setup(){
 const db=new PGlite();await db.exec(`
 create schema private;create schema auth;create role authenticated;create role service_role bypassrls;create role anon;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
 create function user_can_access_company(uuid)returns boolean language sql stable as $$select current_setting('role',true)='service_role' or $1='${a}'::uuid$$;
 create function puo_gestire_documento_fiscale(uuid,text)returns boolean language sql stable as $$select coalesce(current_setting('test.edit',true),'yes')='yes'$$;
 create function private.commercial_rpc_restricted(uuid,uuid[])returns boolean language sql stable as $$select true$$;
 create function private.commercial_rpc_assert_legacy(uuid,uuid[])returns void language plpgsql as $$begin raise exception 'This privileged operation requires a resource-aware adapter'using errcode='42501';end$$;
 create table documenti_fiscali(id uuid primary key,company_id uuid,tipo text default 'fattura',stato text default 'emessa',sdi_id_trasmissione text,sdi_stato text,deleted_at timestamptz,updated_at timestamptz);
 alter table documenti_fiscali enable row level security;
 create policy tenant on documenti_fiscali to authenticated using(company_id='${a}')with check(company_id='${a}');
 grant usage on schema public,private,auth to authenticated,service_role,anon;
 grant select,update on documenti_fiscali to authenticated,service_role;
 insert into documenti_fiscali(id,company_id)values('${id}','${a}');
 `);
 const snapshot=readFileSync('src/test/fixtures/sdi-claim-service-dispatch.sql','utf8');await db.exec(snapshot);
 const raw=(await db.query<{d:string}>("select pg_get_functiondef('private.commercial_raw_rpc_526770(uuid)'::regprocedure)d")).rows[0].d;
 await db.exec(raw.replaceAll('private.commercial_raw_rpc_526770','private.commercial_rls_rpc_526770').replace('SECURITY DEFINER','SECURITY INVOKER'));
 await db.exec(`revoke all on function private.commercial_raw_rpc_526770(uuid)from public,authenticated,service_role,anon;
 revoke all on function public.claim_documento_per_invio(uuid),public.commercial_guard_rpc_526770(uuid)from public,anon;
 grant execute on function public.claim_documento_per_invio(uuid),public.commercial_guard_rpc_526770(uuid)to authenticated,service_role;`);
 return db;
}
const claim=(db:PGlite,doc=id)=>db.query<{claimed:boolean;previous_stato:string;current_stato:string}>('select * from public.claim_documento_per_invio($1)',[doc]);
it('riproduce il 42501 del servizio e ripristina il claim atomico senza ampliare gli ACL',async()=>{
 const db=await setup();try{
  await db.exec('set role service_role');await expect(claim(db)).rejects.toThrow('Authenticated resource-aware reader required');await db.exec('reset role');
  const meta=()=>db.query("select proname,proacl,proowner,prosecdef,proconfig from pg_proc where proname in('claim_documento_per_invio','commercial_guard_rpc_526770','commercial_raw_rpc_526770') order by proname");
  const prima=await meta();await db.exec(migration);await db.exec(migration);expect((await meta()).rows).toEqual(prima.rows);
  await db.exec('set role service_role');expect((await claim(db)).rows).toEqual([{claimed:true,previous_stato:'emessa',current_stato:'in_invio'}]);
  expect((await claim(db)).rows[0].claimed).toBe(false);
 }finally{await db.close();}
},30000);
it('non accetta JWT contraffatti, azienda estranea, anonimi o utenti senza Fatturazione',async()=>{
 const db=await setup();try{
  await db.exec(migration);
  await db.exec(`insert into documenti_fiscali(id,company_id)values('20000000-0000-4000-8000-000000000002','${b}');set role authenticated;select set_config('test.user','${id}',false);set request.jwt.claims='{"role":"service_role"}';`);
  expect((await claim(db,'20000000-0000-4000-8000-000000000002')).rows[0].claimed).toBe(false);
  await expect(db.query('select * from public.commercial_guard_rpc_526770($1)',[id])).rejects.toThrow('resource-aware adapter');
  await db.exec("set test.edit='no'");await expect(claim(db)).rejects.toThrow('Fatturazione');
  await db.exec('reset role;set role anon');await expect(claim(db)).rejects.toThrow('permission denied');
 }finally{await db.close();}
},30000);
it('continua a rifiutare i documenti trasmessi e gestisce quelli inesistenti senza scritture',async()=>{
 const db=await setup();try{
  await db.exec(migration);await db.exec("update documenti_fiscali set sdi_stato='RC';set role service_role");
  expect((await claim(db)).rows[0].claimed).toBe(false);
  expect((await claim(db,'00000000-0000-0000-0000-000000000000')).rows[0].claimed).toBe(false);
 }finally{await db.close();}
},30000);
