/** Native PostgreSQL, exact captured generator/math, invented actors and rows.
 * Full history fixture separately exercises real RLS/triggers/helpers. No production access. */
import assert from'node:assert/strict';
import{readFileSync}from'node:fs';
import{startQaCluster}from'./test-ciclo-passivo-pg-driver.mjs';
const embedded=process.env.EIC_QA_PGLITE==='1';
const pg=embedded?new(await import('@electric-sql/pglite')).PGlite():null;
const cl=embedded?{connect:()=>pg,stop:()=>{}}:startQaCluster(),a=cl.connect();let passed=0;
const C='c0130000-0000-4000-a000-000000000001',O='c0130000-0000-4000-a000-000000000002',U='c0130000-0000-4000-a000-000000000010',F='c0130000-0000-4000-a000-000000000020';
const id=n=>`c0130000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const meta=JSON.parse(readFileSync('src/test/fixtures/contoGeneraleNative.json','utf8'));
async function identity(){await a.exec('reset role');await a.query("select set_config('qa.uid',$1,false),set_config('qa.company',$2,false)",[U,C]);await a.exec('set role authenticated');}
async function denied(sql,args=[],code='42501'){await assert.rejects(()=>a.query(sql,args),e=>e.code===code);passed++;}
try{
await a.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;grant usage on schema public,auth,private to authenticated,service_role;
create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('qa.uid',true),'')::uuid$$;
create function auth.role()returns text language sql stable as $$select current_setting('role')$$;
create table public.companies(id uuid primary key,contabilita_generale_attiva boolean);
create table public.cost_categories(company_id uuid,name text);
create table public.hr_cedolini(company_id uuid,anno int,stato text);
create table public.contabilita_escluse(company_id uuid,origine text,origine_id uuid);
create table public.qa_actor(blocked boolean default false,readonly boolean default false,cost boolean default true,edit boolean default true,view boolean default true,accountant boolean default false);
insert into public.qa_actor default values;grant select on public.qa_actor to authenticated;
create table public.qa_audit(before_doc jsonb,after_doc jsonb);
create function public.user_can_access_company(c uuid)returns boolean language sql stable as $$select c=nullif(current_setting('qa.company',true),'')::uuid$$;
create function public.utente_bloccato()returns boolean language sql stable as $$select blocked from public.qa_actor$$;
create function public.utente_sola_lettura(c uuid)returns boolean language sql stable as $$select readonly from public.qa_actor$$;
create function public.has_permission_for_company(u uuid,p text,c uuid)returns boolean language sql stable as $$select cost and public.user_can_access_company(c)from public.qa_actor$$;
create function public.get_my_company_id()returns uuid language sql stable as $$select nullif(current_setting('qa.company',true),'')::uuid$$;
create function public.puo_vedere_documenti_fornitore()returns boolean language sql stable as $$select view from public.qa_actor$$;
create function public.user_can_read_accountant_company(c uuid)returns boolean language sql stable as $$select accountant and public.user_can_access_company(c)from public.qa_actor$$;
create function public.aziende_con_permesso(p text)returns uuid[]language sql stable as $$select '{}'::uuid[]$$;
create function public.e_solo_campo()returns boolean language sql stable as $$select false$$;
create function public.contabilita_puo_scrivere(c uuid)returns boolean language sql stable as $$select accountant and not readonly and public.user_can_access_company(c)from public.qa_actor$$;
create function private.commercial_actor_scope_allowed(u uuid,c uuid,p uuid,cal uuid,o uuid,action text)returns boolean language sql stable as $$select case when action='edit'then edit else view end from public.qa_actor$$;
create function private.commercial_uuid(v text)returns uuid language sql immutable as $$select nullif(v,'')::uuid$$;
create function private.commercial_rpc_restricted(c uuid,ids uuid[])returns boolean language sql stable as $$select false$$;
create function private.fattura_collisioni_prepara_contabilita(c uuid,y int,a boolean,b boolean)returns void language plpgsql as $$begin if not public.contabilita_puo_scrivere(c)then raise exception 'accounting denied'using errcode='42501';end if;end$$;
create function public.log_activity(uuid,text,text,uuid,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text)returns uuid language plpgsql as $$begin if $2 is not null and $2 not in('modification','decision','alert','auth_event','integration_event','system_event','chat_message')then raise exception 'native audit category constraint'using errcode='23514';end if;insert into public.qa_audit values($10,$11);return gen_random_uuid();end$$;`);
for(const table of [...new Set(meta.columns.map(c=>c.table))]){const cols=meta.columns.filter(c=>c.table===table).map(c=>`"${c.name}" ${c.type}`).join(',');await a.exec(`create table public.${table}(${cols})`);}
await a.exec('alter table public.contabilita_conti add primary key(id);alter table public.fatture_ricevute add primary key(id);alter table public.contabilita_scritture add primary key(id);alter table public.contabilita_righe add primary key(id);alter table public.contabilita_scritture alter id set default gen_random_uuid();alter table public.contabilita_righe alter id set default gen_random_uuid();');
for(const f of meta.helpers)await a.exec(f.ddl);
await a.query("create function private.commercial_raw_rpc_1159044(p_company uuid,p_anno int,p_solo uuid)returns jsonb language plpgsql security definer set search_path=public set statement_timeout='120s'as $body$"+meta.raw+'$body$');
await a.query("create function private.commercial_rls_rpc_1159044(p_company uuid,p_anno int,p_solo uuid)returns jsonb language plpgsql security invoker set search_path=public set statement_timeout='120s'as $body$"+meta.raw+'$body$');
await a.exec(`revoke all on function private.commercial_raw_rpc_1159044(uuid,int,uuid)from public;revoke all on function private.commercial_rls_rpc_1159044(uuid,int,uuid)from public;grant execute on function private.commercial_rls_rpc_1159044(uuid,int,uuid)to authenticated,service_role;
create function public.commercial_guard_rpc_1159044(uuid,int,uuid)returns jsonb language sql security definer as $$select private.commercial_raw_rpc_1159044($1,$2,$3)$$;
create function public.contabilita_genera_da_documenti(p_company uuid,p_anno int,p_solo uuid default null)returns jsonb language plpgsql security invoker set search_path='' as $public$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_1159044($1,$2,$3); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]||ARRAY[$3]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_1159044($1,$2,$3); ELSE RETURN public.commercial_guard_rpc_1159044($1,$2,$3); END IF;END $public$;
revoke all on function public.contabilita_genera_da_documenti(uuid,int,uuid)from public;grant execute on function public.contabilita_genera_da_documenti(uuid,int,uuid)to authenticated,service_role;`);
await a.exec('alter default privileges in schema public grant execute on functions to anon,authenticated,service_role');
{await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));passed++;
const aclCheck=(await a.query("select has_function_privilege('service_role','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_service,has_function_privilege('service_role','public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)','execute')as save_service,has_function_privilege('service_role','private.fattura_conto_generale_costo_protetto(uuid,uuid,text)','execute')as bool_service,has_function_privilege('authenticated','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_auth")).rows[0];assert.deepEqual(aclCheck,{read_service:false,save_service:false,bool_service:true,read_auth:true});passed++;}

{await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));passed++;
const aclCheck=(await a.query("select has_function_privilege('service_role','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_service,has_function_privilege('service_role','public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)','execute')as save_service,has_function_privilege('service_role','private.fattura_conto_generale_costo_protetto(uuid,uuid,text)','execute')as bool_service,has_function_privilege('authenticated','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_auth")).rows[0];assert.deepEqual(aclCheck,{read_service:false,save_service:false,bool_service:true,read_auth:true});passed++;}
const cases=[
 `create function public.fattura_conto_generale_salva(uuid)returns jsonb language sql as $$select '{}'::jsonb$$`,
 `alter table public.fatture_ricevute drop constraint fatture_ricevute_conto_generale_id_fkey`,
 `alter table public.fatture_ricevute drop constraint fatture_ricevute_conto_generale_id_fkey;alter table public.fatture_ricevute add foreign key(conto_generale_id)references public.companies(id)`,
 `alter table public.company_costs disable trigger zz_fattura_conto_generale_costo_protetto`,
 `grant execute on function private.fattura_conto_generale_costo_guard()to authenticated`,
 `revoke execute on function private.fattura_conto_generale_costo_protetto(uuid,uuid,text)from service_role`,
 `alter function private.commercial_raw_rpc_1159044(uuid,int,uuid)security invoker`,
 `grant execute on function private.commercial_raw_rpc_1159044(uuid,int,uuid)to authenticated`,
 `revoke execute on function private.commercial_rls_rpc_1159044(uuid,int,uuid)from authenticated`,
 `alter function public.contabilita_genera_da_documenti(uuid,int,uuid)security definer`,
 `alter function public.contabilita_genera_da_documenti(uuid,int,uuid)set search_path=public`,
 `alter function private.fattura_conto_generale_contesto(uuid,uuid,boolean)strict`,
 `grant execute on function private.fattura_conto_generale_genera(uuid,int,uuid)to authenticated`,
 `grant execute on function public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)to anon`,
 `alter table public.fatture_ricevute alter conto_generale_id set not null`,
 `alter table public.fatture_ricevute alter conto_generale_id set default gen_random_uuid()`,
 `alter table public.fatture_ricevute disable trigger fattura_conto_generale_protetto`,
 `create or replace function public.fattura_conto_generale_leggi(p_company uuid,p_fattura uuid)returns jsonb language plpgsql stable security definer set search_path=''as $$begin return '{}'::jsonb;end$$`
];
for(const sql of cases){await a.exec('begin');await a.exec(sql);let caught=false;try{await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));}catch(e){if(!/EIC_COA_CONTRACT/.test(e.message))throw e;caught=true;}await a.exec('rollback');assert.equal(caught,true,sql);passed++;}
{await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));passed++;
const aclCheck=(await a.query("select has_function_privilege('service_role','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_service,has_function_privilege('service_role','public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)','execute')as save_service,has_function_privilege('service_role','private.fattura_conto_generale_costo_protetto(uuid,uuid,text)','execute')as bool_service,has_function_privilege('authenticated','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_auth")).rows[0];assert.deepEqual(aclCheck,{read_service:false,save_service:false,bool_service:true,read_auth:true});passed++;}

// Legacy timestamp emitter must run before the new final category revision.
await a.exec(`create function public.qa_legacy_cost_timestamp()returns trigger language plpgsql as $$begin NEW.updated_at:=now();return NEW;end$$;create trigger update_company_costs_updated_at before update on public.company_costs for each row execute function public.qa_legacy_cost_timestamp();`);
// Exercise the classification triggers with an actual linked explicit header.
await a.exec(`create function private.costo_saldo_native_read(r public.company_costs)returns boolean language sql stable as $$select cost and view and public.user_can_access_company((r).company_id)from public.qa_actor$$;`);
await a.query('insert into public.companies values($1,true),($2,true)',[C,O]);
await a.query("insert into public.contabilita_conti(id,company_id,codice,descrizione,natura,attivo,movimentabile)values($1,$2,'SYN-COST','Chosen cost','costo',true,true)",[id(200),C]);
await a.query("insert into public.company_costs(id,company_id,category)values($1,$2,'Chosen cost'),($3,$2,'Legacy cost')",[id(300),C,id(301)]);
await a.query("insert into public.fatture_ricevute(id,company_id,company_cost_id,conto_generale_id,categoria_ai,conto_costo_origine)values($1,$2,$3,$4,'Chosen cost','manuale')",[F,C,id(300),id(200)]);
await a.exec('grant select,update on public.company_costs to authenticated,service_role;grant select,update on public.fatture_ricevute to authenticated;');await identity();
await denied('update public.company_costs set category=$1 where id=$2',['Wrong category',id(300)]);
await denied('update public.fatture_ricevute set categoria_ai=$1 where id=$2',['Wrong category',F]);
await denied('update public.fatture_ricevute set conto_costo_origine=null where id=$1',[F]);
await a.query('update public.company_costs set category=$1 where id=$2',['Chosen cost',id(300)]);passed++;
await a.exec('reset role');await denied('update public.company_costs set category=$1 where id=$2',['Wrong category',id(300)]);
await a.exec("select set_config('qa.uid','',false);set role service_role");
await a.exec('begin');await new Promise(resolve=>setTimeout(resolve,20));const revision=(await a.query('update public.company_costs set category=$1 where id=$2 returning updated_at>now()as fresh',['Legacy update',id(301)])).rows[0];assert.equal(revision.fresh,true);await a.exec('commit');passed++;
await denied('update public.company_costs set category=$1 where id=$2',['Wrong category',id(300)]);
await a.exec("reset role;select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false);set role authenticated");
await denied('select private.fattura_conto_generale_costo_protetto($1,$2,null)',[C,id(300)]);
await a.exec("reset role;select set_config('qa.uid',$$c0130000-0000-4000-a000-000000000010$$,false)");await identity();
await denied('select private.fattura_conto_generale_costo_protetto($1,$2,null)',[O,id(300)]);
await a.exec('reset role');

// Canonical Supabase owner/default-ACL variant. No business rows are changed.
await a.exec(`DO $$begin if not exists(select 1 from pg_roles where rolname='postgres')then create role postgres superuser bypassrls;end if;end$$;create role supabase_admin superuser bypassrls;
DO $$declare f record;begin for f in select p.oid::regprocedure::text as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in('public','private')and(p.proname like 'fattura_conto_generale_%'or p.proname in('contabilita_genera_da_documenti','commercial_raw_rpc_1159044','commercial_rls_rpc_1159044'))loop execute 'alter function '||f.sig||' owner to supabase_admin';end loop;end$$;
set role supabase_admin;
alter default privileges for role supabase_admin in schema public grant execute on functions to postgres,anon,authenticated,service_role;
grant execute on function public.contabilita_genera_da_documenti(uuid,int,uuid)to postgres;drop function public.fattura_conto_generale_leggi(uuid,uuid);drop function public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text);`);
{await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));passed++;
const aclCheck=(await a.query("select has_function_privilege('service_role','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_service,has_function_privilege('service_role','public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)','execute')as save_service,has_function_privilege('service_role','private.fattura_conto_generale_costo_protetto(uuid,uuid,text)','execute')as bool_service,has_function_privilege('authenticated','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_auth")).rows[0];assert.deepEqual(aclCheck,{read_service:false,save_service:false,bool_service:true,read_auth:true});passed++;}
const platformTamper=[
 `grant execute on function public.contabilita_genera_da_documenti(uuid,int,uuid)to anon`,
 `grant execute on function public.contabilita_genera_da_documenti(uuid,int,uuid)to postgres with grant option`,
 `grant postgres to authenticated`,
 `alter default privileges for role supabase_admin in schema public revoke execute on functions from postgres`,
 `update pg_proc set proacl=ARRAY['supabase_admin=X/supabase_admin','postgres=X/postgres','authenticated=X/supabase_admin','service_role=X/supabase_admin']::aclitem[]where oid='public.contabilita_genera_da_documenti(uuid,int,uuid)'::regprocedure`
];
if(!embedded)platformTamper.push('alter role postgres nosuperuser nobypassrls');
for(const sql of platformTamper){await a.exec('begin');await a.exec(sql);let caught=false;try{await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));}catch(e){if(!/EIC_COA_CONTRACT/.test(e.message))throw e;caught=true;}await a.exec('rollback');assert.equal(caught,true,sql);passed++;}
{await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));passed++;
const aclCheck=(await a.query("select has_function_privilege('service_role','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_service,has_function_privilege('service_role','public.fattura_conto_generale_salva(uuid,uuid,uuid,uuid,text)','execute')as save_service,has_function_privilege('service_role','private.fattura_conto_generale_costo_protetto(uuid,uuid,text)','execute')as bool_service,has_function_privilege('authenticated','public.fattura_conto_generale_leggi(uuid,uuid)','execute')as read_auth")).rows[0];assert.deepEqual(aclCheck,{read_service:false,save_service:false,bool_service:true,read_auth:true});passed++;}
console.log(JSON.stringify({passed,engine:embedded?'PGlite':'native PostgreSQL17',scope:'repeat apply and strict contract tampering',skipped:embedded?['Bootstrap postgres cannot be demoted in PGlite; native CI covers technical-role privilege tamper']:[],productionAccess:false}));
}finally{await a.close();cl.stop();}
