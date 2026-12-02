import {read,installCanonicalAccess} from '@/test/helpers/programmazioneCommercialeCanonico';
import {PGlite} from '@electric-sql/pglite';
import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
import type {CruscottoProgrammazioneDati} from '@/lib/programmazione/cruscotto';

const A='a0000000-0000-4000-a000-000000000001',ADMIN='a0000000-0000-4000-a000-000000000002',USER='a0000000-0000-4000-a000-000000000003';
const H='a0000000-0000-4000-a000-000000000006',O='a0000000-0000-4000-a000-000000000008';
const P='90000000-0000-4000-a000-000000000001',PRIVATE='90000000-0000-4000-a000-000000000002';
let db:PGlite;

async function actor(){await db.exec(`reset role;set test.actor='${USER}';set test.company='${A}';set test.own='false';set test.hr='true';set test.cost='true';set test.tickets='true';set test.warehouse='true';set test.operai='true';set test.ticket_own='false';set test.external='false';set test.blocked='false';set role authenticated`);}
async function dashboard(){return(await db.query<{r:CruscottoProgrammazioneDati}>(`select public.programmazione_cruscotto($1,'2026-11-30','2026-11-30','{}')r`,[A])).rows[0].r;}
async function sourceRows(name:'tickets'|'prelievi_campo'|'campo_rapportini'){return(await db.query<{id:string}>(`select id from public.${name}`)).rows;}
async function scope(action='view'){return(await db.query<{ok:boolean}>('select public.commercial_ancestor_access($1,to_jsonb(o),$2)ok from public.orders o where id=$3',[A,action,O])).rows[0]?.ok;}

beforeAll(async()=>{
 db=new PGlite();
 for(const path of ['src/test/fixtures/programmazioneIncarichi.sql','supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql','src/test/fixtures/programmazioneIncarichiSeed.sql','src/test/fixtures/programmazioneRuoliPromemoria.sql','supabase/migrations/20290805100000_programmazione_ruoli_promemoria.sql','src/test/fixtures/programmazioneCruscotto.sql','supabase/migrations/20290805130000_programmazione_cruscotto.sql','src/test/fixtures/programmazioneCommercialeFonti.sql'])await db.exec(read(path));
 await installCanonicalAccess(db);
 const workflow=read('supabase/migrations/20290801123300_commercial_workflow_isolation.sql');
 // Policy native minime, dichiarate: la restrictive canonica deve prevalere
 // anche quando il modulo dà l'accesso ordinario alla riga dell'azienda.
 await db.exec(`grant select on public.tickets,public.prelievi_campo,public.campo_rapportini to authenticated;
 alter table public.orders enable row level security;create policy fonte_order_company on public.orders for select to authenticated using(company_id=public.get_effective_company_id());
 create policy fonte_order_scope on public.orders as restrictive for select to authenticated using(public.commercial_ancestor_access(company_id,to_jsonb(orders)));
 alter table public.tickets enable row level security;create policy fonte_ticket_company on public.tickets for select to authenticated using(company_id=public.get_effective_company_id()and public.has_permission_for_company(auth.uid(),'can_view_tickets',company_id)and public.check_staff_visibility(auth.uid(),assigned_to));
 alter table public.prelievi_campo enable row level security;create policy fonte_prelievo_company on public.prelievi_campo for select to authenticated using(company_id=public.get_effective_company_id()and public.has_permission_for_company(auth.uid(),'can_view_warehouse',company_id));
 create policy fonte_rapportino_company on public.campo_rapportini for select to authenticated using(company_id=public.get_effective_company_id());`);
 const policyStart=workflow.indexOf('DO $$ DECLARE t record;comp text;BEGIN',workflow.indexOf('CREATE FUNCTION private.commercial_ancestor_allowed('));
 const policyEnd=workflow.indexOf('-- Reserved activity',policyStart);
 if(policyStart<0||policyEnd<policyStart)throw new Error('Policy antenati canoniche non trovate');
 await db.exec('grant select on public.programmazione_interventi to authenticated;alter table public.programmazione_interventi enable row level security;create policy fonte_programma_company on public.programmazione_interventi for select to authenticated using(company_id=public.get_effective_company_id());');
 await db.exec(workflow.slice(policyStart,policyEnd));
},30_000);
beforeEach(async()=>{
 await db.exec(`reset role;set test.actor='${ADMIN}';set test.company='${A}';truncate public.tickets,public.prelievi_campo,public.campo_rapportini,public.hr_giornate,public.commercial_resource_grants,public.commercial_resource_policies,public.programmazione_giornate,public.programmazione_interventi,public.programmazione_persone;
 update public.orders set commercial_pipeline_id=case when id='${O}'then '${P}'::uuid end;
 insert into public.marketing_pipelines(id,company_id,name)values('${P}','${A}','Pipeline condivisa'),('${PRIVATE}','${A}','Pipeline privata')on conflict(id)do nothing;
 insert into public.company_feature_overrides(company_id,feature_key,is_enabled)select '${A}','crm_advanced_access',true where not exists(select 1 from public.company_feature_overrides where company_id='${A}');
 insert into public.staff_permissions(user_id,company_id)select '${USER}','${A}'where not exists(select 1 from public.staff_permissions where user_id='${USER}');
 insert into public.commercial_resource_policies(company_id,resource_type,resource_id,mode)values('${A}','pipeline','${P}','company'),('${A}','pipeline','${PRIVATE}','admin');
 update public.hr_profili set employee_id='${USER}'where id='${H}';
 insert into public.employees(id,company_id,user_id,first_name,last_name)values('${USER}','${A}','${USER}','Mario','Rossi')on conflict(id)do nothing;
 insert into public.tickets(id,company_id,order_id,assigned_to,subject,merce_mancante,merce_richiesta)values(gen_random_uuid(),'${A}','${O}','${USER}','Titolo fonte riservata','Materiale fonte riservata',true);
 insert into public.prelievi_campo(id,company_id,order_id,data,stato)values(gen_random_uuid(),'${A}','${O}','2026-11-30','richiesto');
 insert into public.campo_rapportini(id,company_id,order_id,user_id,data_lavoro,stato,presenze,presenze_registrate,costo_registrato_at)values(gen_random_uuid(),'${A}','${O}','${USER}','2026-11-30','approvato','[{"employee_id":"${USER}","ore":8}]','[{"employee_id":"${USER}","ore":8,"costo":200}]',now());`);
 await actor();
});
afterAll(async()=>db?.close());

describe('Cruscotto: sorgenti contro autorizzazione commerciale canonica e RLS',()=>{
 it('caso eleggibile mantiene fonti, ore e costo approvato autorizzato',async()=>{expect(await scope()).toBe(true);expect(await scope('view_values')).toBe(true);for(const source of ['tickets','prelievi_campo','campo_rapportini']as const)expect(await sourceRows(source)).toHaveLength(1);const d=await dashboard();expect(d.cantieri.find(x=>x.id===O)).toMatchObject({ore_rapportini:8,costo_approvato:200,ultimo_rapportino:'2026-11-30'});expect(d.anomalie.filter(x=>x.tipo==='materiali')).toHaveLength(2);});
 it('ordine visibile ma valori negati: nessuna fonte figlia vietata entra nel payload',async()=>{
  await db.exec('reset role');await db.query("insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions)values($1,'pipeline',$2,'user',$3,'deny',array['view_values'])",[A,P,USER]);await actor();
  expect(await scope()).toBe(true);expect(await scope('view_values')).toBe(false);for(const source of ['tickets','prelievi_campo','campo_rapportini']as const)expect(await sourceRows(source)).toEqual([]);
  const d=await dashboard();expect(d.costi_visibili).toBe(false);expect(d.cantieri.find(x=>x.id===O)).toMatchObject({ore_rapportini:null,costo_approvato:null,ultimo_rapportino:null});expect(d.anomalie.filter(x=>x.tipo==='materiali')).toEqual([]);expect(JSON.stringify(d)).not.toMatch(/Titolo fonte riservata|Materiale fonte riservata/);
 });
 it('scope privato della fonte prevale anche se il padre e i suoi valori sono visibili',async()=>{
  await db.exec(`reset role;update public.tickets set commercial_pipeline_id='${PRIVATE}';update public.prelievi_campo set commercial_pipeline_id='${PRIVATE}';update public.campo_rapportini set commercial_pipeline_id='${PRIVATE}'`);await actor();
  expect(await scope()).toBe(true);expect(await scope('view_values')).toBe(true);for(const source of ['tickets','prelievi_campo','campo_rapportini']as const)expect(await sourceRows(source)).toEqual([]);
  const d=await dashboard();expect(d.cantieri.find(x=>x.id===O)).toMatchObject({ore_rapportini:null,costo_approvato:null,ultimo_rapportino:null});expect(d.anomalie.filter(x=>x.tipo==='materiali')).toEqual([]);
 });
 it('ordine escluso non viene ripescato dal can_see_order nativo permissivo',async()=>{await db.exec(`reset role;update public.commercial_resource_policies set mode='admin'where resource_id='${P}'`);await actor();expect((await db.query('select id from public.orders where id=$1',[O])).rows).toEqual([]);const d=await dashboard();expect(d.cantieri.some(x=>x.id===O)).toBe(false);expect(d.anomalie.filter(x=>x.order_id===O)).toEqual([]);});
 it('anche la data dell’ultimo rapportino nell’elenco rispetta la sorgente negata',async()=>{await db.exec('reset role');await db.query("insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions)values($1,'pipeline',$2,'user',$3,'deny',array['view_values'])",[A,P,USER]);await actor();expect(await sourceRows('campo_rapportini')).toEqual([]);const r=(await db.query<{r:{cantieri:{id:string;ultimo_rapportino:string|null}[]}}>('select public.programmazione_cantieri_elenco($1)r',[A])).rows[0].r;expect(r.cantieri.find(x=>x.id===O)?.ultimo_rapportino).toBeNull();});
 it('programma figlio negato non espone ore, giorni o incarichi al cruscotto e al personale',async()=>{
  const g='90000000-0000-4000-a000-000000000011',i='90000000-0000-4000-a000-000000000012';
  await db.exec(`reset role;insert into public.programmazione_giornate(id,company_id,giorno,stato,versione)values('${g}','${A}','2026-11-30','pubblicata',1);insert into public.programmazione_interventi(id,company_id,order_id,giornata_id,titolo,inizio,fine)values('${i}','${A}','${O}','${g}','Fonte programma riservata','08:00','12:00');insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id)values('${i}','${H}','${A}');insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions)values('${A}','pipeline','${P}','user','${USER}','deny',array['view_values']);`);await actor();
  expect(await scope()).toBe(true);expect((await db.query('select id from public.programmazione_interventi')).rows).toEqual([]);
  const d=await dashboard();expect.soft(d.indicatori.cantieri_programmati).toBe(0);expect.soft(d.indicatori.persone_programmate).toBe(0);expect.soft(d.indicatori.ore_previste).toBe(0);expect.soft(JSON.stringify(d)).not.toContain('Fonte programma riservata');
  const campo=(await db.query<{r:{cantieri:unknown[]}}>('select public.programmazione_miei_cantieri_periodo(\'2026-11-30\',\'2026-11-30\',\'assegnati\',0,50)r')).rows[0].r;expect(campo.cantieri).toEqual([]);
 });
 it('la restrizione canonica non sostituisce i permessi ordinari dei moduli fonte',async()=>{await db.exec("set test.tickets='false';set test.warehouse='false'");expect(await sourceRows('tickets')).toEqual([]);expect(await sourceRows('prelievi_campo')).toEqual([]);expect((await dashboard()).anomalie.filter(x=>x.tipo==='materiali')).toEqual([]);});
});
