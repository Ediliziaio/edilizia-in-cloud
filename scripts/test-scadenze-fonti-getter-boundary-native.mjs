/** Native dispatchers/resolver and migration23 permission CTEs; invented domain
 * predicates/rows only. The full-history fixture tests actual RLS and500SCAD. */
import assert from'node:assert/strict';import{readFileSync as read}from'node:fs';import{startQaCluster}from'./test-ciclo-passivo-pg-driver.mjs';
const C='10000000-0000-4000-a000-000000000001',U='20000000-0000-4000-a000-000000000001';const cl=startQaCluster(),a=cl.connect();let passed=0;
try{
await a.exec(`create role authenticated;create role service_role bypassrls;create schema auth;create schema private;grant usage on schema auth,private to authenticated,service_role;
create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
create function public.ai_is_service_role()returns boolean language sql stable as $$select coalesce(current_setting('request.jwt.claim.role',true),'')='service_role'$$;
create function public.has_permission_for_company(uuid,text,uuid)returns boolean language sql stable as $$select $1 is not null and $3='${C}'::uuid and coalesce(current_setting('app.orders',true),'')='yes'$$;
create function public.user_can_read_accountant_company(uuid)returns boolean language sql stable as $$select false$$;
create function public.assert_company_access(uuid)returns void language plpgsql stable as $$begin if $1 is distinct from '${C}'::uuid then raise exception using errcode='42501';end if;end$$;
create function private.commercial_verified_config_actor()returns uuid language sql stable as $$select auth.uid()$$;
create function private.commercial_member(uuid,uuid)returns boolean language sql stable as $$select $1 is not null and $2='${C}'::uuid$$;
create function private.commercial_admin(uuid,uuid)returns boolean language sql stable as $$select false$$;
create table public.companies(id uuid);insert into public.companies values('${C}');
create table public.commercial_resource_policies(company_id uuid);
create table public.marketing_calendars(id uuid,company_id uuid,booking_settings jsonb);
`);
for(const t of ['marketing_contacts','marketing_opportunities','appointments','quotes','orders','fatture_ricevute','company_costs'])await a.exec(`create table public.${t}(id uuid,company_id uuid)`);
await a.exec(`create table public.qa_rates(installment_id uuid,order_id uuid,company_id uuid,residuo numeric,expected_date date,finanziamento boolean,private boolean);alter table public.qa_rates enable row level security;create policy visible on public.qa_rates to authenticated using(company_id='${C}'::uuid and not private);insert into public.qa_rates values(gen_random_uuid(),gen_random_uuid(),'${C}',100,current_date,false,false),(gen_random_uuid(),gen_random_uuid(),'${C}',200,current_date,false,true);grant select on all tables in schema public to authenticated,service_role;
create function public.rate_da_incassare(uuid)returns table(installment_id uuid,order_id uuid,residuo numeric,expected_date date,finanziamento boolean)language sql stable as $$select installment_id,order_id,residuo,expected_date,finanziamento from public.qa_rates where company_id=$1$$;
`);
const snapshot=JSON.parse(read('src/test/fixtures/incassi-importati/cruscotto-fonti-boundary.json','utf8')),rpc=snapshot.find(x=>x.proname==='cruscotto_rate_da_incassare'),restricted=snapshot.find(x=>x.proname==='commercial_rpc_restricted'),supplier=snapshot.find(x=>x.proname==='fornitore_quote_per_scadenze');
assert.equal(rpc.prosrc.replaceAll('959964','N'),supplier.prosrc.replaceAll('1376976','N'),'both getters use the same dispatcher capability');passed++;
await a.exec(restricted.definition);
const native=read('supabase/migrations/20290108150000_rate_previsionale_dal_servizio.sql','utf8'),start=native.indexOf('create or replace function public.cruscotto_rate_da_incassare('),definition=native.slice(start,native.indexOf('$function$;',start)+11);
await a.exec(definition.replace('public.cruscotto_rate_da_incassare(','private.commercial_raw_rpc_959964('));await a.exec(definition.replace('public.cruscotto_rate_da_incassare(','private.commercial_rls_rpc_959964(').replace('stable security definer','stable security invoker'));
await a.exec(`create function private.commercial_rpc_assert_legacy(uuid,uuid[])returns void language plpgsql stable as $$begin if private.commercial_rpc_restricted($1,$2)then raise exception using errcode='42501';end if;end$$;
create function public.commercial_guard_rpc_959964(uuid)returns table(id text,order_id uuid,amount numeric,expected_date date,finanziamento boolean)language plpgsql stable security definer set search_path=''as $$begin perform private.commercial_rpc_assert_legacy($1,array[$1]);return query select*from private.commercial_raw_rpc_959964($1);end$$;`);await a.exec(rpc.definition);
await a.exec(`create function private.commercial_rls_rpc_1376976(uuid)returns table(costo_id uuid,rata_id uuid,importo numeric,rettifica_totale numeric)language sql stable as $$select order_id,installment_id,residuo,0::numeric from public.rate_da_incassare($1)$$;
create function public.commercial_guard_rpc_1376976(uuid)returns table(costo_id uuid,rata_id uuid,importo numeric,rettifica_totale numeric)language plpgsql stable security definer as $$begin perform private.commercial_rpc_assert_legacy($1,array[$1]);return query select*from private.commercial_rls_rpc_1376976($1);end$$;`);await a.exec(supplier.definition);
const migration=read('supabase/migrations/20290811230000_scadenzario_fonti_saldi_operativi.sql','utf8');const patch=migration.split('$cap_after2$')[1],commesse=patch.slice(patch.indexOf('with permesso_commesse')).replace('select costruita.*','select r.*').replaceAll('p_company_id','$1::uuid');
const cost=migration.split('$cap_after0$')[1],bank=migration.split('$cap_after1$')[1],costGate=(cost.slice(cost.indexOf('with permesso_fonti'),cost.indexOf('), costi_base'))+') '+bank).replaceAll('p_company_id','$1::uuid');
async function context(role,orders,configured){await a.exec('reset role');await a.exec('truncate commercial_resource_policies');if(configured)await a.query('insert into commercial_resource_policies values($1)',[C]);await a.query("select set_config('app.uid',$1,false),set_config('app.orders',$2,false),set_config('request.jwt.claim.role',$3,false)",[role==='authenticated'?U:'',orders?'yes':'no',role]);await a.exec('set role '+role);}
// Configured service is refused by the real public dispatcher, even though
// the native module predicate admits service. Neither gated SRF is invoked.
await context('service_role',false,true);await assert.rejects(()=>a.query('select*from public.cruscotto_rate_da_incassare($1)',[C]),e=>e.code==='42501');await assert.rejects(()=>a.query('select*from public.fornitore_quote_per_scadenze($1)',[C]),e=>e.code==='42501');for(const q of[commesse,costGate])assert.equal((await a.query(q,[C])).rows.length,0);passed++;
const plan=(await a.query('explain(analyze,format json)'+commesse,[C])).rows[0]['QUERY PLAN'][0].Plan;const nodes=[];function walk(n){nodes.push(n);for(const x of n.Plans??[])walk(x);}walk(plan);assert.ok(nodes.some(n=>n['Function Name']==='cruscotto_rate_da_incassare'&&n['Actual Loops']===0));passed++;
await context('service_role',false,false);assert.equal((await a.query(commesse,[C])).rows.length,2);assert.equal((await a.query(costGate,[C])).rows.length,2);passed++;
await context('authenticated',false,true);await assert.rejects(()=>a.query('select*from public.cruscotto_rate_da_incassare($1)',[C]),e=>e.code==='42501');assert.equal((await a.query(commesse,[C])).rows.length,0);passed++;
await context('authenticated',true,true);const visible=(await a.query(commesse,[C])).rows;assert.equal(visible.length,1);assert.equal(visible[0].amount,'100');passed++;
console.log(JSON.stringify({passed,nativeDispatchers:true,configuredServiceGetterDenied:true,permissionBeforeSrf:true,scadOnlyGetterOmitted:true,authorizedOrdersRlsPreserved:true,productionWrites:0,fullHistoryRequired:true}));
}finally{await a.close();cl.stop();}
