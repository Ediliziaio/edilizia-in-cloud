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
create table public.qa_actor(blocked boolean default false,readonly boolean default false,cost boolean default true,edit boolean default true,view boolean default true,accountant boolean default false,account_read boolean default false);
insert into public.qa_actor default values;grant select on public.qa_actor to authenticated;
create table public.qa_audit(category text check(category is null or category in('modification','decision','alert','auth_event','integration_event','system_event','chat_message')),before_doc jsonb,after_doc jsonb);
create function public.user_can_access_company(c uuid)returns boolean language sql stable as $$select c=nullif(current_setting('qa.company',true),'')::uuid$$;
create function public.utente_bloccato()returns boolean language sql stable as $$select blocked from public.qa_actor$$;
create function public.utente_sola_lettura(c uuid)returns boolean language sql stable as $$select readonly from public.qa_actor$$;
create function public.has_permission_for_company(u uuid,p text,c uuid)returns boolean language sql stable as $$select cost and public.user_can_access_company(c)from public.qa_actor$$;
create function public.get_my_company_id()returns uuid language sql stable as $$select nullif(current_setting('qa.company',true),'')::uuid$$;
create function public.puo_vedere_documenti_fornitore()returns boolean language sql stable as $$select view from public.qa_actor$$;
create function public.user_can_read_accountant_company(c uuid)returns boolean language sql stable as $$select (accountant or account_read)and c='c0130000-0000-4000-a000-000000000001'::uuid from public.qa_actor$$;
create function public.aziende_con_permesso(p text)returns uuid[]language sql stable as $$select '{}'::uuid[]$$;
create function public.e_solo_campo()returns boolean language sql stable as $$select false$$;
create function public.contabilita_puo_scrivere(c uuid)returns boolean language sql stable as $$select accountant and not readonly and public.user_can_access_company(c)from public.qa_actor$$;
create function private.commercial_member(u uuid,c uuid)returns boolean language sql stable as $$select public.user_can_access_company(c)$$;
create function private.commercial_actor_scope_allowed(u uuid,c uuid,p uuid,cal uuid,o uuid,action text)returns boolean language sql stable as $$select private.commercial_member(u,c)and case when action='edit'then edit else view end from public.qa_actor$$;
create function private.commercial_uuid(v text)returns uuid language sql immutable as $$select nullif(v,'')::uuid$$;
create function private.commercial_rpc_restricted(c uuid,ids uuid[])returns boolean language sql stable as $$select false$$;
create function private.fattura_collisioni_prepara_contabilita(c uuid,y int,a boolean,b boolean)returns void language plpgsql as $$begin if not public.contabilita_puo_scrivere(c)then raise exception 'accounting denied'using errcode='42501';end if;end$$;
create function public.log_activity(uuid,text,text,uuid,text,text,text,text,jsonb,jsonb,jsonb,text,jsonb,text,text)returns uuid language plpgsql as $$begin insert into public.qa_audit(category,before_doc,after_doc)values($2,$10,$11);return gen_random_uuid();end$$;`);
for(const table of [...new Set(meta.columns.map(c=>c.table))]){const cols=meta.columns.filter(c=>c.table===table).map(c=>`"${c.name}" ${c.type}`).join(',');await a.exec(`create table public.${table}(${cols})`);}
await a.exec('alter table public.contabilita_conti add primary key(id);alter table public.fatture_ricevute add primary key(id);alter table public.contabilita_scritture add primary key(id);alter table public.contabilita_righe add primary key(id);alter table public.contabilita_scritture alter id set default gen_random_uuid();alter table public.contabilita_righe alter id set default gen_random_uuid();');
{const source=readFileSync('supabase/migrations/20290811190000_ricevute_lettori_finanziari_finiti.sql','utf8'),start=source.indexOf('create or replace function private.ricevuta_saldo_native_read(');assert.ok(start>=0);await a.exec(source.slice(start,source.indexOf('$body$;',start)+7));await a.exec('revoke all on function private.ricevuta_saldo_native_read(public.fatture_ricevute)from public,anon,authenticated,service_role');}
await a.exec(`create function private.costo_saldo_native_read(r public.company_costs)returns boolean language sql stable as $$select cost and view and public.user_can_access_company((r).company_id)from public.qa_actor$$;`);
await denied("select public.log_activity($1,'finance','synthetic',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)",[C],'23514');
for(const f of meta.helpers)await a.exec(f.ddl);
await a.query("create function private.commercial_raw_rpc_1159044(p_company uuid,p_anno int,p_solo uuid)returns jsonb language plpgsql security definer set search_path=public set statement_timeout='120s'as $body$"+meta.raw+'$body$');
await a.query("create function private.commercial_rls_rpc_1159044(p_company uuid,p_anno int,p_solo uuid)returns jsonb language plpgsql security invoker set search_path=public set statement_timeout='120s'as $body$"+meta.raw+'$body$');
await a.exec(`revoke all on function private.commercial_raw_rpc_1159044(uuid,int,uuid)from public;revoke all on function private.commercial_rls_rpc_1159044(uuid,int,uuid)from public;grant execute on function private.commercial_rls_rpc_1159044(uuid,int,uuid)to authenticated,service_role;
create function public.commercial_guard_rpc_1159044(uuid,int,uuid)returns jsonb language sql security definer as $$select private.commercial_raw_rpc_1159044($1,$2,$3)$$;
create function public.contabilita_genera_da_documenti(p_company uuid,p_anno int,p_solo uuid default null)returns jsonb language plpgsql security invoker set search_path='' as $public$ BEGIN  IF coalesce(current_setting('role',true),'')='anon' AND auth.uid() IS NULL THEN RETURN public.commercial_guard_rpc_1159044($1,$2,$3); END IF;IF private.commercial_rpc_restricted($1,ARRAY[]::uuid[]||ARRAY[$1]::uuid[]||ARRAY[$3]::uuid[]) THEN IF coalesce(current_setting('role',true),'')<>'authenticated' OR current_user<>'authenticated' OR auth.uid() IS NULL THEN RAISE EXCEPTION 'Authenticated resource-aware reader required' USING ERRCODE='42501';END IF;RETURN private.commercial_rls_rpc_1159044($1,$2,$3); ELSE RETURN public.commercial_guard_rpc_1159044($1,$2,$3); END IF;END $public$;
revoke all on function public.contabilita_genera_da_documenti(uuid,int,uuid)from public;grant execute on function public.contabilita_genera_da_documenti(uuid,int,uuid)to authenticated,service_role;`);
await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));await a.exec(readFileSync('supabase/migrations/20290813000000_fattura_conto_generale_piano.sql','utf8'));passed++;
const roles=['05.01','20.01','13.10','05.10','13.04','06.01','30.01','30.02','30.06','30.40'];
for(let n=0;n<roles.length;n++)await a.query('insert into public.contabilita_conti(id,company_id,codice,codice_standard,descrizione,natura,attivo,movimentabile)values($1,$2,$3,$3,$4,$5,true,true)',[id(100+n),C,roles[n],`Account ${roles[n]}`,roles[n].startsWith('30')?'costo':'attivo']);
await a.query("insert into public.contabilita_conti(id,company_id,codice,descrizione,natura,attivo,movimentabile)values($1,$2,'CUSTOM-1','Custom Cost','costo',true,true),($3,$4,'FOREIGN','Foreign Cost','costo',true,true),($5,$2,'BAD','Revenue','ricavo',true,true)",[id(200),C,id(201),O,id(202)]);
await a.query('insert into public.companies values($1,true),($2,true)',[C,O]);
await a.query("insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,categoria_ai,stato,righe,conti_righe,detraibilita_percentuale,tipo_documento)values($1,$2,'SYN-1','2026-01-03',100,22,122,'materiali','contabilizzata','[]','{}',100,'TD01')",[F,C]);
await a.exec('grant select,update on public.fatture_ricevute to authenticated;');await identity();
const read=async()=>JSON.parse(JSON.stringify((await a.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,F])).rows[0].v));
let v=await read();assert.equal(v.conto_generale_id,null);assert.equal(v.conto_effettivo.id,id(106));assert.equal(v.conti.length,5);passed++;
const save=async(account,expected=null)=>((await a.query('select public.fattura_conto_generale_salva($1,$2,$3,$4,$5)v',[C,F,account,expected,(await read()).version])).rows[0].v);
await save(id(106));await a.exec('reset role');assert.equal((await a.query('select count(*)::int n from public.qa_audit')).rows[0].n,0);await identity();passed++;
await denied('update public.fatture_ricevute set conto_generale_id=$1 where id=$2',[id(200),F]);
await denied('select public.fattura_conto_generale_salva($1,$2,$3,null,(public.fattura_conto_generale_leggi($1,$2)->>$$version$$))',[C,F,id(201)],'22023');
await denied('select public.fattura_conto_generale_salva($1,$2,$3,null,(public.fattura_conto_generale_leggi($1,$2)->>$$version$$))',[C,F,id(202)],'22023');
v=await save(id(200));assert.equal(v.conto_generale_id,id(200));assert.equal(v.categoria_storica,'Custom Cost');passed++;
v=await save(id(200));assert.equal(v.invariata,true);passed++;
await denied('select public.fattura_conto_generale_salva($1,$2,$3,null,(public.fattura_conto_generale_leggi($1,$2)->>$$version$$))',[C,F,id(107)],'PT409');
await a.exec('reset role;update public.qa_actor set readonly=true');await identity();assert.equal((await read()).modificabile,false);await denied('select public.fattura_conto_generale_salva($1,$2,$3,$4,(public.fattura_conto_generale_leggi($1,$2)->>$$version$$))',[C,F,id(107),id(200)]);
await a.exec('reset role;update public.qa_actor set readonly=false,cost=false');await identity();await denied('select public.fattura_conto_generale_leggi($1,$2)',[C,F]);
await a.exec('reset role;update public.qa_actor set cost=true,edit=false');await identity();assert.equal((await read()).modificabile,false);await denied('select public.fattura_conto_generale_salva($1,$2,$3,$4,(public.fattura_conto_generale_leggi($1,$2)->>$$version$$))',[C,F,id(107),id(200)]);
await a.exec('reset role;update public.qa_actor set edit=true');await identity();await denied('select public.fattura_conto_generale_leggi($1,$2)',[O,F]);
await denied('select private.fattura_conto_generale_genera($1,2026,$2)',[C,F]);

// Posted Cost-only amendment uses exact native accounting math and native durable reversal.
await a.exec('reset role');
await a.query("insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,categoria_ai,stato,righe,conti_righe,detraibilita_percentuale,tipo_documento,updated_at)values($1,$2,'SYN-POSTED','2026-01-03',100,22,122,'materiali','contabilizzata','[{\"numero_linea\":1,\"imponibile\":100,\"aliquota_iva\":22}]','{}',100,'TD01','2026-01-03T10:00:00Z')",[id(21),C]);
const lines=[{conto_id:id(106),dare:100,avere:0},{conto_id:id(103),dare:22,avere:0},{conto_id:id(104),dare:0,avere:122}];
await a.query("select public.contabilita_inserisci_scrittura($1,'2026-01-03','Received','Synthetic',null,'2026-01-03',$2,'fattura_ricevuta',$3,null)",[C,JSON.stringify(lines),id(21)]);
await a.query("select public.contabilita_inserisci_scrittura($1,'2026-01-03','Outgoing','Synthetic',null,'2026-01-03',$2,'fattura_emessa',$3,null)",[C,JSON.stringify(lines),id(21)]);
const snap=(await a.query("select jsonb_agg(to_jsonb(s))v from public.contabilita_scritture s where origine='fattura_emessa'")).rows[0].v;
await identity();
const old=(await a.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,id(21)])).rows[0].v;
assert.equal(old.conto_effettivo.id,id(106));assert.equal((await a.query('select public.contabilita_puo_scrivere($1)v',[C])).rows[0].v,false);
const posted=(await a.query('select public.fattura_conto_generale_salva($1,$2,$3,null,$4)v',[C,id(21),id(200),old.version])).rows[0].v;
assert.equal(posted.stornate,1);passed++;
const retried=(await a.query('select public.fattura_conto_generale_salva($1,$2,$3,null,$4)v',[C,id(21),id(200),old.version])).rows[0].v;assert.equal(retried.invariata,true);passed++;
await a.exec('reset role');
const active=(await a.query("select r.conto_id,r.dare from public.contabilita_righe r join public.contabilita_scritture s on s.id=r.scrittura_id where s.origine='fattura_ricevuta'and s.origine_id=$1 and not exists(select 1 from public.contabilita_scritture z where z.storno_di=s.id)and r.dare=100",[id(21)])).rows;assert.deepEqual(active,[{conto_id:id(200),dare:'100.00'}]);passed++;
assert.deepEqual((await a.query("select jsonb_agg(to_jsonb(s))v from public.contabilita_scritture s where origine='fattura_emessa'")).rows[0].v,snap);passed++;
// A changed legacy classification invalidates its old version even if explicit FK remained null.
await a.query("insert into public.fatture_ricevute(id,company_id,numero_fattura,categoria_ai,stato,tipo_documento,updated_at)values($1,$2,'SYN-STALE','materiali','letta','TD01','2026-01-03T10:00:00Z')",[id(22),C]);await identity();const stale=(await a.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,id(22)])).rows[0].v;
await a.exec('reset role');await a.query("update public.fatture_ricevute set categoria_ai='noli',updated_at='2026-01-04T10:00:00Z'where id=$1",[id(22)]);await identity();
await denied('select public.fattura_conto_generale_salva($1,$2,$3,null,$4)',[C,id(22),id(200),stale.version],'PT409');
// Linked cost: native report-part math and both raw classification boundaries.
await a.exec('reset role');
for(const[name,path]of [['costo_nome_parte','20290219100000_conto_di_costo_dal_piano.sql'],['costo_ripartizione_da_righe','20290219100000_conto_di_costo_dal_piano.sql'],['costo_ripartizione_categorie_su_costo','20290212130000_costi_ripartiti_per_categoria.sql']]){const source=readFileSync('supabase/migrations/'+path,'utf8'),start=source.indexOf('CREATE OR REPLACE FUNCTION public.'+name+'(');assert.ok(start>=0);await a.exec(source.slice(start,source.indexOf('$$;',start)+3));}
await a.exec('create trigger qa_cost_parts before update of category,amount on public.company_costs for each row execute function public.costo_ripartizione_categorie_su_costo()');
await a.query("insert into public.company_costs(id,company_id,name,amount,category)values($1,$2,'Synthetic exclusive cost',100,'materiali')",[id(50),C]);
await a.query("insert into public.fatture_ricevute(id,company_id,numero_fattura,categoria_ai,company_cost_id,stato,tipo_documento,updated_at,righe,conti_righe)values($1,$2,'SYN-PARTS','materiali',$3,'letta','TD01','2026-01-03T10:00:00Z','[{\"numero_linea\":1,\"imponibile\":30},{\"numero_linea\":2,\"imponibile\":70}]','{\"1\":\"trasporti\"}')",[id(25),C,id(50)]);
await a.exec('grant select,update on public.company_costs to authenticated,service_role');
await identity();let linked=(await a.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,id(25)])).rows[0].v;
await a.query('select public.fattura_conto_generale_salva($1,$2,$3,null,$4)',[C,id(25),id(200),linked.version]);passed++;
await denied('update public.company_costs set category=$1 where id=$2',['tamper',id(50)]);
await denied('update public.fatture_ricevute set categoria_ai=$1 where id=$2',['tamper',id(25)]);
await a.exec('reset role');const parts=(await a.query('select category,amount,ripartizione_categorie p from public.company_costs where id=$1',[id(50)])).rows[0];assert.equal(parts.category,'Custom Cost');assert.equal(Number(parts.amount),100);assert.deepEqual(parts.p,[{categoria:'Custom Cost',importo:70},{categoria:'trasporti',importo:30}]);passed++;
await denied('update public.company_costs set category=$1 where id=$2',['owner mismatch',id(50)],'42501');
// A shared cost must never rewrite another invoice's reporting category.
await a.query("insert into public.fatture_ricevute(id,company_id,numero_fattura,categoria_ai,company_cost_id,stato,tipo_documento,updated_at)values($1,$2,'SYN-SHARED','materiali',$3,'letta','TD01','2026-01-03T10:00:00Z')",[id(26),C,id(50)]);await identity();linked=(await a.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,id(25)])).rows[0].v;
await denied('select public.fattura_conto_generale_salva($1,$2,$3,$4,$5)',[C,id(25),id(107),id(200),linked.version],'22023');
// Legacy linked-cost edits also invalidate the header's version before an explicit account exists.
await a.exec('reset role');await a.query("insert into public.company_costs(id,company_id,name,amount,category,updated_at)values($1,$2,'Legacy classification',100,'materiali','2026-01-03T10:00:00Z')",[id(51),C]);
await a.query("insert into public.fatture_ricevute(id,company_id,numero_fattura,categoria_ai,company_cost_id,stato,tipo_documento,updated_at,righe,conti_righe)values($1,$2,'SYN-CC-STALE','materiali',$3,'letta','TD01','2099-01-03T10:00:00Z','[]','{}')",[id(27),C,id(51)]);await identity();
const ccBefore=(await a.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,id(27)])).rows[0].v;
await a.query('update public.company_costs set category=$1 where id=$2',['noli',id(51)]);
await denied('select public.fattura_conto_generale_salva($1,$2,$3,null,$4)',[C,id(27),id(200),ccBefore.version],'PT409');
// A delegated read-only accountant has no Cost flags or general write and is not in this company.
await a.exec('reset role;update public.qa_actor set cost=false,accountant=false,account_read=true,readonly=false');await a.query("select set_config('qa.company',$1,false)",[O]);await a.exec('set role authenticated');
assert.equal((await a.query('select private.commercial_member($1,$2)v',[U,C])).rows[0].v,false);assert.equal((await a.query("select private.commercial_actor_scope_allowed($1,$2,null,null,null,'view')v",[U,C])).rows[0].v,false);
const accountantRead=(await a.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,F])).rows[0].v;
assert.equal(accountantRead.conto_effettivo.id,id(200));assert.equal(accountantRead.modificabile,false);assert.equal(accountantRead.conti.length,5);passed++;
await denied('select public.fattura_conto_generale_salva($1,$2,$3,$4,$5)',[C,F,id(107),id(200),accountantRead.version]);
await a.exec('reset role;update public.qa_actor set cost=true,account_read=false');await identity();
// Actual separate sessions and real advisory lock waits, only on native PostgreSQL.
if(!embedded){
 const b=cl.connect(),d=cl.connect();
 try{
  const actor=async x=>{await x.query("select set_config('qa.uid',$1,false),set_config('qa.company',$2,false)",[U,C]);await x.exec('set role authenticated');};await actor(b);await actor(d);
  await a.exec('reset role');for(const n of[23,24])await a.query("insert into public.fatture_ricevute(id,company_id,numero_fattura,categoria_ai,stato,tipo_documento,updated_at)values($1,$2,$3,'materiali','letta','TD01','2026-01-03T10:00:00Z')",[id(n),C,'SYN-CONCURRENT-'+n]);
  const pidB=(await b.query('select pg_backend_pid()p')).rows[0].p,pidD=(await d.query('select pg_backend_pid()p')).rows[0].p;
  const wait=async pids=>{for(let n=0;n<150;n++){const q=(await a.query("select count(*)::int n from pg_stat_activity where pid=any($1::int[])and wait_event='advisory'",[pids])).rows[0].n;if(q===pids.length)return;await new Promise(r=>setTimeout(r,10));}throw Error('Expected real advisory lock wait');};
  const request=(x,f,account,version)=>x.query('select public.fattura_conto_generale_salva($1,$2,$3,null,$4)v',[C,id(f),account,version]).then(r=>({value:r.rows[0].v}),error=>({error}));
  // A legacy cost editor may own the cost row first; finite SAVE must fail promptly,
  // not wait while retaining invoice/company locks and create a reverse-order cycle.
  const lockedVersion=(await b.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,id(27)])).rows[0].v.version;
  await a.exec('begin');await a.query('select id from public.company_costs where id=$1 for update',[id(51)]);
  await b.exec("set statement_timeout='1s'");let lockedOutcome=await request(b,27,id(200),lockedVersion);assert.equal(lockedOutcome.error?.code,'PT409');await a.exec('rollback');await b.exec("set statement_timeout='10s'");passed++;
  let version=(await b.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,id(23)])).rows[0].v.version;
  await a.exec('begin');await a.query("select pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||$1::text,0))",[C]);let pending=request(b,23,id(200),version);await wait([pidB]);await a.exec('update public.qa_actor set cost=false');await a.exec('commit');let outcome=await pending;assert.equal(outcome.error?.code,'42501');passed++;
  await a.exec('update public.qa_actor set cost=true');assert.equal((await a.query('select conto_generale_id from public.fatture_ricevute where id=$1',[id(23)])).rows[0].conto_generale_id,null);
  await a.exec('begin');await a.query("select pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||$1::text,0))",[C]);let p=request(b,23,id(200),version),q=request(d,23,id(107),version);await wait([pidB,pidD]);await a.exec('commit');let result=await Promise.all([p,q]);assert.equal(result.filter(x=>x.value).length,1);assert.equal(result.filter(x=>x.error?.code==='PT409').length,1);passed++;
  version=(await b.query('select public.fattura_conto_generale_leggi($1,$2)v',[C,id(24)])).rows[0].v.version;
  const before=Number((await a.query('select count(*)n from public.qa_audit')).rows[0].n);await a.exec('begin');await a.query("select pg_advisory_xact_lock(hashtextextended('contabilita-genera:'||$1::text,0))",[C]);p=request(b,24,id(200),version);q=request(d,24,id(200),version);await wait([pidB,pidD]);await a.exec('commit');result=await Promise.all([p,q]);assert.equal(result.filter(x=>x.value?.invariata===false).length,1);assert.equal(result.filter(x=>x.value?.invariata===true).length,1);assert.equal(Number((await a.query('select count(*)n from public.qa_audit')).rows[0].n)-before,1);passed++;
 }finally{await a.exec('rollback');await b.close();await d.close();}
}

console.log(JSON.stringify({passed,engine:embedded?'PGlite':'native PostgreSQL17',isolated:true,productionAccess:false,nativeGeneratorHash:'3015c220fc86b75e35e1b48d183373a4'}));
}finally{await a.close();cl.stop();}
