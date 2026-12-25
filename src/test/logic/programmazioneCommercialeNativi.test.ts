import {PGlite} from '@electric-sql/pglite';
import {afterAll,beforeAll,beforeEach,describe,expect,it} from 'vitest';
import {read,routine,installCanonicalAccess} from '@/test/helpers/programmazioneCommercialeCanonico';
import type {Giornata} from '@/lib/programmazione/giornata';

const A='a0000000-0000-4000-a000-000000000001',ADMIN='a0000000-0000-4000-a000-000000000002',USER='a0000000-0000-4000-a000-000000000003';
const H='a0000000-0000-4000-a000-000000000006',O='a0000000-0000-4000-a000-000000000008',O2='a0000000-0000-4000-a000-000000000009';
const P='90000000-0000-4000-a000-000000000001',G='90000000-0000-4000-a000-000000000011',I='90000000-0000-4000-a000-000000000012';
let db:PGlite;
let wrappers:{firma:string;definition:string;definer:boolean}[];
type Preview={versioni:Record<string,number>;problemi:{bloccante:boolean}[]};
const day=(giorno='2026-12-07',order=O):Giornata=>({giorno,interventi:[{id:I,tipo:'commessa',orderId:order,titolo:'Attività programmata',codice:null,indirizzo:null,faseId:null,inizio:'08:00',fine:'12:00',persone:[H],capoId:null,mezzi:[],note:null}]});
async function actor(user=USER){await db.exec(`reset role;set test.actor='${user}';set test.company='${A}';set test.edit='true';set test.readonly='false';set test.blocked='false';set test.external='false';set test.own='false';set role authenticated`);}
async function preview(days=[day()]){return(await db.query<{r:Preview}>('select public.programmazione_verifica_giorni($1,$2::jsonb)r',[A,JSON.stringify(days)])).rows[0].r;}
async function apply(days=[day()],versions:Record<string,number>={'2026-12-07':0}){return db.query('select public.programmazione_salva_giorni($1,$2::jsonb,$3::jsonb,gen_random_uuid())r',[A,JSON.stringify(days),JSON.stringify(versions)]);}
async function rowCount(table:string){return(await db.query<{n:number}>(`select count(*)::int n from public.${table}`)).rows[0].n;}
beforeAll(async()=>{
 db=new PGlite();
 for(const path of ['src/test/fixtures/programmazioneIncarichi.sql','supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql','src/test/fixtures/programmazioneIncarichiSeed.sql','src/test/fixtures/programmazioneRuoliPromemoria.sql','supabase/migrations/20290805100000_programmazione_ruoli_promemoria.sql','src/test/fixtures/programmazioneCruscotto.sql','src/test/fixtures/programmazioneCommercialeFonti.sql'])await db.exec(read(path));
 await db.exec(read('src/test/fixtures/programmazioneEventi.sql').replaceAll('add column ','add column if not exists '));
 await db.exec(read('src/test/fixtures/programmazioneCommercialeNativi.sql'));
 await installCanonicalAccess(db);
 const resource=read('supabase/migrations/20290801123100_commercial_resource_access.sql'),actorSource=read('supabase/migrations/20290801124100_commercial_flow_execution_actor.sql'),boundary=read('supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql');
 await db.exec(routine(resource,'private.commercial_system_writer'));
 await db.exec(routine(read('supabase/migrations/20290801123300_commercial_workflow_isolation.sql'),'private.commercial_optional_uuid'));await db.exec(routine(actorSource,'private.commercial_verified_config_actor'));
 await db.exec(routine(boundary,'private.commercial_rpc_restricted'));await db.exec(routine(boundary,'private.commercial_rpc_assert_legacy'));
 await db.exec('revoke all on function private.commercial_rpc_restricted(uuid,uuid[]),private.commercial_rpc_assert_legacy(uuid,uuid[])from public,anon;grant execute on function private.commercial_rpc_restricted(uuid,uuid[]),private.commercial_rpc_assert_legacy(uuid,uuid[])to authenticated,service_role;');
 await db.exec(read('src/test/fixtures/programmazioneCommercialeNativiCatalogo.sql'));
 wrappers=(await db.query<{firma:string;definition:string;definer:boolean}>("select p.oid::regprocedure::text firma,pg_get_functiondef(p.oid)definition,p.prosecdef definer from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname in('programmazione_leggi','programmazione_salva','programmazione_pubblica','commercial_guard_rpc_1425894','commercial_guard_rpc_1425895','commercial_guard_rpc_1425899')order by p.proname")).rows;
 await db.exec(read('supabase/migrations/20290804110000_programmazione_giorni_atomici.sql'));
 await db.exec(read('supabase/migrations/20290806100000_programmazione_eventi_multicanale.sql'));
 await db.exec('alter table public.orders enable row level security;create policy ordine_visibile on public.orders for select to authenticated using(company_id=public.get_effective_company_id()and public.commercial_ancestor_access(company_id,to_jsonb(orders)));');
 // Accesso nativo dichiarato ai dati della programmazione; il loop restrictive
 // commerciale effettivo deve limitarlo anche per la singola fonte figlia.
 await db.exec('grant select on public.programmazione_interventi to authenticated;alter table public.programmazione_interventi enable row level security;create policy programma_fonte_company on public.programmazione_interventi for select to authenticated using(company_id=public.get_effective_company_id());');
 const workflow=read('supabase/migrations/20290801123300_commercial_workflow_isolation.sql');
 const policyStart=workflow.indexOf('DO $$ DECLARE t record;comp text;BEGIN',workflow.indexOf('CREATE FUNCTION private.commercial_ancestor_allowed(')),policyEnd=workflow.indexOf('-- Reserved activity',policyStart);
 if(policyStart<0||policyEnd<policyStart)throw new Error('Policy antenati canoniche non trovate');await db.exec(workflow.slice(policyStart,policyEnd));

 await db.exec("alter table public.mezzi add column stato text default 'in_servizio';grant select on public.mezzi to authenticated;");
 await db.exec(read("supabase/migrations/20291213235801_programmazione_operativa.sql"));
 await db.exec(`insert into private.programmazione_opzioni(company_id,disponibile,attiva,origine,vista) values('${A}',true,true,'manuale','note')`);
},30_000);
beforeEach(async()=>{
 await db.exec(`reset role;set test.actor='${ADMIN}';set test.company='${A}';set test.readonly='false';truncate public.programmazione_giornate,public.programmazione_interventi,public.programmazione_persone,public.programmazione_mezzi,public.programmazione_esterni,public.programmazione_avvisi,public.order_campo_assignments,public.notifications,public.email_outbox,public.user_action_log,public.commercial_resource_grants,public.commercial_resource_policies cascade;
 update public.orders set commercial_pipeline_id=case when id='${O}'then '${P}'::uuid end;
 insert into public.marketing_pipelines(id,company_id,name)values('${P}','${A}','Ambito condiviso')on conflict(id)do nothing;
 insert into public.company_feature_overrides(company_id,feature_key,is_enabled)select '${A}','crm_advanced_access',true where not exists(select 1 from public.company_feature_overrides where company_id='${A}');
 insert into public.staff_permissions(user_id,company_id)select '${USER}','${A}'where not exists(select 1 from public.staff_permissions where user_id='${USER}');
 insert into public.commercial_resource_policies(company_id,resource_type,resource_id,mode)values('${A}','pipeline','${P}','company');`);
 await actor();
});
afterAll(async()=>db?.close());

describe('Batch e pubblicazione sui dispatcher commerciali effettivi di main',()=>{
 it('04/06 conservano definizione, security, firma e default dei tre dispatcher e guard pubblici',async()=>{await db.exec('reset role');for(const before of wrappers){const after=(await db.query<{definition:string;definer:boolean}>('select pg_get_functiondef($1::regprocedure)definition,(select prosecdef from pg_proc where oid=$1::regprocedure)definer',[before.firma])).rows[0];expect(after.definition).toBe(before.definition);expect(after.definer).toBe(before.definer);}});
 it('staff con scope eleggibile controlla e salva davvero tramite batch definer senza rientrare nel dispatcher invoker',async()=>{const p=await preview();expect(p.problemi.some(x=>x.bloccante)).toBe(false);await expect(apply([day()],p.versioni)).resolves.toBeTruthy();await db.exec('reset role');expect(await rowCount('programmazione_giornate')).toBe(1);expect(await rowCount('programmazione_interventi')).toBe(1);expect((await db.query<{titolo:string}>('select titolo from public.programmazione_interventi')).rows[0].titolo).toBe('Attività programmata');expect(await rowCount('notifications')).toBe(0);});
 it('sola lettura e risorsa esclusa negano il batch senza scritture parziali',async()=>{await db.exec("set test.readonly='true'");await expect(preview()).rejects.toMatchObject({code:'42501'});await db.exec(`reset role;update public.commercial_resource_policies set mode='admin'where resource_id='${P}'`);await actor();await expect(preview()).rejects.toMatchObject({code:'42501'});await db.exec('reset role');expect(await rowCount('programmazione_giornate')).toBe(0);expect(await rowCount('user_action_log')).toBe(0);});
 it('visibilità senza diritto di modifica non autorizza il batch',async()=>{
  await db.exec(`reset role;insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions)values('${A}','pipeline','${P}','user','${USER}','deny',array['edit']);`);await actor();
  expect((await db.query<{ok:boolean}>('select public.commercial_ancestor_access(company_id,to_jsonb(o),\'view\')ok from public.orders o where id=$1',[O])).rows[0].ok).toBe(true);
  await expect(preview()).rejects.toMatchObject({code:'42501'});await db.exec('reset role');expect(await rowCount('programmazione_giornate')).toBe(0);
 });
 it('anche un nuovo intervento rispetta il WITH CHECK commerciale della fonte',async()=>{
  await db.exec(`reset role;insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions)values('${A}','pipeline','${P}','user','${USER}','deny',array['view_values']);`);await actor();
  expect((await db.query<{ok:boolean}>("select public.commercial_ancestor_access($1,jsonb_build_object('company_id',$1::uuid,'order_id',$2::uuid),'edit')ok",[A,O])).rows[0].ok).toBe(false);
  await expect(preview()).rejects.toMatchObject({code:'42501'});await expect(apply()).rejects.toMatchObject({code:'42501'});await db.exec('reset role');expect(await rowCount('programmazione_giornate')).toBe(0);expect(await rowCount('programmazione_interventi')).toBe(0);expect(await rowCount('user_action_log')).toBe(0);
 });
 it('un intervento preesistente divenuto nascosto impedisce la sostituzione del giorno completo',async()=>{const p=await preview();await apply([day()],p.versioni);await db.exec(`reset role;update public.commercial_resource_policies set mode='admin'where resource_id='${P}'`);await actor();await expect(preview([day('2026-12-07',O2)])).rejects.toMatchObject({code:'42501'});await db.exec('reset role');expect((await db.query<{id:string}>('select order_id id from public.programmazione_interventi')).rows).toEqual([{id:O}]);});
 it.each(['preflight','batch','pubblicazione']as const)('intervento negato dalla fonte RLS blocca %s senza scritture',async(azione)=>{
  await db.exec(`reset role;insert into public.programmazione_giornate(id,company_id,giorno,stato,versione)values('${G}','${A}','2026-12-07','bozza',1);insert into public.programmazione_interventi(id,company_id,order_id,giornata_id,titolo,tipo,inizio,fine)values('${I}','${A}','${O}','${G}','Fonte non autorizzata','commessa','08:00','12:00');insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id)values('${I}','${H}','${A}');insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions)values('${A}','pipeline','${P}','user','${USER}','deny',array['view_values']);`);await actor();
  expect((await db.query('select id from public.orders where id=$1',[O])).rows).toHaveLength(1);expect((await db.query('select id from public.programmazione_interventi')).rows).toEqual([]);
  const richiesta=azione==='preflight'?preview():azione==='batch'?apply([day()],{'2026-12-07':1}):db.query('select public.programmazione_pubblica($1,\'2026-12-07\',1)',[A]);await expect(richiesta).rejects.toMatchObject({code:'42501'});
  await db.exec('reset role');expect((await db.query<{stato:string}>('select stato from public.programmazione_giornate')).rows[0].stato).toBe('bozza');expect((await db.query<{titolo:string}>('select titolo from public.programmazione_interventi')).rows[0].titolo).toBe('Fonte non autorizzata');expect(await rowCount('notifications')).toBe(0);expect(await rowCount('order_campo_assignments')).toBe(0);expect(await rowCount('user_action_log')).toBe(0);
 });
 it('le copie native degli adattatori restano non invocabili direttamente dallo staff',async()=>{await expect(db.query('select private.programmazione_leggi_nativa($1,$2::date)',[A,'2026-12-07'])).rejects.toMatchObject({code:'42501'});await expect(db.query("select private.programmazione_salva_nativa($1,'2026-12-07','[]',0,true)",[A])).rejects.toMatchObject({code:'42501'});});
 it('pubblicazione admin non attribuisce accessi né notifiche al destinatario escluso',async()=>{
  await db.exec(`reset role;insert into public.programmazione_giornate(id,company_id,giorno,stato,versione)values('${G}','${A}',current_date+1,'bozza',1);insert into public.programmazione_interventi(id,company_id,order_id,giornata_id,titolo,tipo,inizio,fine)values('${I}','${A}','${O}','${G}','Titolo riservato','commessa','08:00','12:00');insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id)values('${I}','${H}','${A}');insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions)values('${A}','pipeline','${P}','user','${USER}','deny',array['view']);`);
  await actor(ADMIN);await expect(db.query('select public.programmazione_pubblica($1,current_date+1,1)',[A])).resolves.toBeTruthy();await db.exec('reset role');expect(await rowCount('notifications')).toBe(0);expect(await rowCount('order_campo_assignments')).toBe(0);expect(await rowCount('email_outbox')).toBe(0);
 });
 it('destinatario con ordine visibile ma intervento negato non riceve titolo, accesso o evento',async()=>{
  await db.exec(`reset role;insert into public.programmazione_giornate(id,company_id,giorno,stato,versione)values('${G}','${A}',current_date+1,'bozza',1);insert into public.programmazione_interventi(id,company_id,order_id,giornata_id,titolo,tipo,inizio,fine)values('${I}','${A}','${O}','${G}','Titolo fonte riservata','commessa','08:00','12:00');insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id)values('${I}','${H}','${A}');insert into public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions)values('${A}','pipeline','${P}','user','${USER}','deny',array['view_values']);`);await actor();
  expect((await db.query('select id from public.orders where id=$1',[O])).rows).toHaveLength(1);expect((await db.query('select id from public.programmazione_interventi')).rows).toEqual([]);await actor(ADMIN);
  await db.query('select public.programmazione_pubblica($1,current_date+1,1)',[A]);await db.exec('reset role');expect(await rowCount('notifications')).toBe(0);expect(await rowCount('order_campo_assignments')).toBe(0);expect(await rowCount('email_outbox')).toBe(0);
 });
 it('staff con scope commerciale ammesso pubblica tramite il ramo RLS senza privilegi privati',async()=>{
  await db.exec(`reset role;insert into public.programmazione_giornate(id,company_id,giorno,stato,versione)values('${G}','${A}',current_date+1,'bozza',1);insert into public.programmazione_interventi(id,company_id,order_id,giornata_id,titolo,tipo,inizio,fine)values('${I}','${A}','${O}','${G}','Attività accessibile','commessa','08:00','12:00');insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id)values('${I}','${H}','${A}');`);
  await actor();await expect(db.query('select public.programmazione_pubblica($1,current_date+1,1)',[A])).resolves.toBeTruthy();await db.exec('reset role');expect(await rowCount('notifications')).toBe(1);
 });
 it('pubblicazione eleggibile conserva una sola notifica nativa e il suo evento strutturato',async()=>{
  const p=await preview([day('2026-12-07')]);await apply([day()],p.versioni);await db.exec("reset role;update public.programmazione_giornate set giorno=current_date+1");await actor(ADMIN);await db.query('select public.programmazione_pubblica($1,current_date+1,1)',[A]);await db.query('select public.programmazione_pubblica($1,current_date+1,1)',[A]);await db.exec('reset role');expect(await rowCount('notifications')).toBe(1);expect((await db.query<{event:{evento:string}}> ('select programmazione_evento event from public.notifications')).rows[0].event.evento).toBe('pubblicazione');expect(await rowCount('email_outbox')).toBe(0);
 });
});

it("nota privata, permesso revocato prima della conferma e ripristino dello scope con pubblicazione",async()=>{
 const g=day("2026-12-14");
 const conferma=()=>db.query("select public.programmazione_conferma_nota($1,$2,1,0,$3::jsonb,false) v",[A,g.giorno,JSON.stringify(g.interventi)]);
 await db.query("select public.programmazione_nota($1,$2,'Appunto riservato',0)",[A,g.giorno]);
 await db.exec(`reset role;update public.commercial_resource_policies set mode='admin' where resource_id='${P}'`);
 await actor();
 await expect(conferma()).rejects.toMatchObject({code:"42501"});
 await db.exec(`reset role;update public.commercial_resource_policies set mode='company' where resource_id='${P}'`);
 expect(await rowCount("programmazione_giornate")).toBe(0);
 await actor();
 expect((await conferma()).rows).toEqual([{v:1}]);
 const leggi=()=>db.query("select public.programmazione_lettura_operativa($1,$2) r",[A,g.giorno]);
 await expect(db.query("select public.programmazione_leggi($1,$2)",[A,g.giorno])).rejects.toMatchObject({code:"42501",message:"permission denied for table programmazione_giornate"});
 expect((await leggi()).rows).toMatchObject([{r:{letturaVerificata:true,versione:1,interventi:[{titolo:"Attività programmata"}]}}]);
 await db.exec(`reset role;update public.commercial_resource_policies set mode='admin' where resource_id='${P}'`);
 await actor();
 await expect(leggi()).rejects.toMatchObject({code:"42501"});
 await db.exec(`reset role;update public.commercial_resource_policies set mode='company' where resource_id='${P}'`);
 await db.exec("reset role");
 expect(await rowCount("notifications")).toBe(0);
 await actor(ADMIN);
 await db.query("select public.programmazione_pubblica_operativa($1,$2,1)",[A,g.giorno]);
 await db.query("select public.programmazione_pubblica_operativa($1,$2,1)",[A,g.giorno]);
 await db.exec("reset role");
 const eventi=(await db.query("select * from public.notifications")).rows;
 expect(eventi).toHaveLength(1);
 expect(JSON.stringify(eventi)).not.toContain("Appunto riservato");
 expect(await rowCount("email_outbox")).toBe(0);
});

describe("Agli operai la versione pubblicata, dietro i dispatcher commerciali",()=>{
 const MIGRAZIONE="supabase/migrations/20291231194500_programmazione_operai_versione_pubblicata.sql";
 const PUBBLICHE=["public.programmazione_pubblica(uuid,date,integer)","public.commercial_guard_rpc_1425899(uuid,date,integer)","private.commercial_rls_rpc_1425899(uuid,date,integer)"];
 const definizioni=(firme:string[])=>Promise.all(firme.map(async f=>(await db.query<{d:string}>("select pg_get_functiondef($1::regprocedure)d",[f])).rows[0].d));
 const app=async()=>{await actor();return(await db.query<{r:{note:string|null;visto:boolean;cambiato:string[]|null}[]}>("select public.campo_mio_programma(current_date+1)r")).rows[0].r;};
 const pubblica=async(chi:string,versione:number)=>{await actor(chi);return(await db.query<{r:{avvisati:number}}>("select public.programmazione_pubblica($1,current_date+1,$2)r",[A,versione])).rows[0].r;};
 let prima:string[];
 beforeAll(async()=>{
  await db.exec("reset role");
  for(const f of ["20291214200002_programmazione_ultima_pubblicazione","20291226100000_programmazione_pubblica_capocantiere_unico","20291226140000_programmazione_capocantiere_non_torna_indietro"])await db.exec(read(`supabase/migrations/${f}.sql`));
  // campo_mio_programma nella forma che le dà la 20290801124900: ingresso, guard, corpo vero e ramo «rls» per chi è ristretto.
  const vera=routine(read("supabase/migrations/20290724103600_programmazione_fasi_assistenza.sql"),"public.campo_mio_programma");
  await db.exec(`create table if not exists public.order_work_phases(id uuid primary key,name text);alter table public.order_work_phases add column if not exists name text;
   ${vera.replace("public.campo_mio_programma","private.commercial_raw_rpc_9000001")}
   ${vera.replace("public.campo_mio_programma","private.commercial_rls_rpc_9000001").replace("security definer","security invoker")}
   revoke all on function private.commercial_raw_rpc_9000001(date),private.commercial_rls_rpc_9000001(date)from public,anon,authenticated;grant execute on function private.commercial_rls_rpc_9000001(date)to authenticated;
   create function public.commercial_guard_rpc_9000001(p_giorno date)returns jsonb language plpgsql stable security definer set search_path=''as $f$ BEGIN PERFORM private.commercial_rpc_assert_legacy(NULL,ARRAY[]::uuid[]);RETURN private.commercial_raw_rpc_9000001($1);END $f$;
   create function public.campo_mio_programma(p_giorno date)returns jsonb language plpgsql stable set search_path=''as $f$ BEGIN IF private.commercial_rpc_restricted(NULL,ARRAY[]::uuid[])THEN RETURN private.commercial_rls_rpc_9000001($1);ELSE RETURN public.commercial_guard_rpc_9000001($1);END IF;END $f$;
   revoke all on function public.commercial_guard_rpc_9000001(date),public.campo_mio_programma(date)from public,anon;grant execute on function public.commercial_guard_rpc_9000001(date),public.campo_mio_programma(date)to authenticated;`);
  prima=await definizioni(PUBBLICHE);
  await actor();await expect(db.query("select public.campo_mio_programma(current_date)")).rejects.toMatchObject({code:"42501"});
  await db.exec("reset role");await db.exec(read(MIGRAZIONE));
 },30_000);
 beforeEach(async()=>{await db.exec(`reset role;insert into public.programmazione_giornate(id,company_id,giorno,stato,versione)values('${G}','${A}',current_date+1,'bozza',1);insert into public.programmazione_interventi(id,company_id,order_id,giornata_id,titolo,tipo,inizio,fine,note)values('${I}','${A}','${O}','${G}','Posa serramenti','commessa','08:00','12:00','Chiavi dal custode');insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id)values('${I}','${H}','${A}')`);});

 it("cambia solo i corpi veri: ingressi, guard e ramo «rls» della pubblicazione restano quelli",async()=>{
  await db.exec("reset role");
  expect(await definizioni(PUBBLICHE)).toEqual(prima);
  const [corpo,ingresso]=await definizioni(["private.commercial_raw_rpc_1425899(uuid,date,integer)","public.campo_mio_programma(date)"]);
  expect(corpo).toContain("private.programmazione_firma(");
  for(const segno of ["capocantiere_segue_il_capo","capocantiere_non_torna_indietro","programmazione_destinatario_scope","private.programmazione_evento_marca(","private.programmazione_incarichi_autorizza("])expect(corpo).toContain(segno);
  expect(ingresso).toContain("private.commercial_raw_rpc_9000001(");expect(ingresso).not.toContain("commercial_rls_rpc_9000001");
  await db.exec(read(MIGRAZIONE));
  expect(await definizioni(["private.commercial_raw_rpc_1425899(uuid,date,integer)","public.campo_mio_programma(date)"])).toEqual([corpo,ingresso]);
 });
 it("chi pubblica e chi lavora con lo scope commerciale: ritocco invisibile, poi un solo evento «modifica» che dice cosa cambia",async()=>{
  expect(await pubblica(USER,1)).toMatchObject({avvisati:1});
  expect(await app()).toMatchObject([{note:"Chiavi dal custode",visto:false,cambiato:null}]);
  await db.exec(`reset role;update public.programmazione_interventi set note='Cancello B';update public.programmazione_giornate set versione=2,modificata_dopo=true`);
  expect(await app()).toMatchObject([{note:"Chiavi dal custode"}]);
  expect(await pubblica(ADMIN,2)).toMatchObject({avvisati:1});expect(await pubblica(ADMIN,2)).toMatchObject({avvisati:0});
  expect(await app()).toMatchObject([{note:"Cancello B",visto:false,cambiato:["nota"]}]);
  await db.exec("reset role");
  const avvisi=(await db.query<{body:string;evento:{evento:string;versione:number;firma:string}}>("select body,programmazione_evento evento from public.notifications order by programmazione_evento->>'versione'")).rows;
  expect(avvisi.map(a=>[a.evento.evento,a.evento.versione])).toEqual([["pubblicazione",1],["modifica",2]]);
  expect(avvisi[1].body).toBe("Cambiato: nota.\n08:00 · Posa serramenti");
 });
});
