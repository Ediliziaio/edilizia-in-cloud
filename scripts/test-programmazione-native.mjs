/** QA PostgreSQL17 reale, senza credenziali o rete esterna. Solo schema e dati sintetici. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {startQaCluster} from './test-ciclo-passivo-pg-driver.mjs';
const out=resolve(process.env.EIC_QA_OUTPUT??'.tmp/programmazione-native');mkdirSync(out,{recursive:true});
const cluster=startQaCluster(out),db=cluster.connect(),a=cluster.connect(),b=cluster.connect();
const A='a0000000-0000-4000-a000-000000000001',U='a0000000-0000-4000-a000-000000000002',H='a0000000-0000-4000-a000-000000000006',O='a0000000-0000-4000-a000-000000000008';
const report={productionAccess:false,externalCalls:0,dataset:'synthetic',database:'PostgreSQL17 native',auth:'fixture claims, actual authenticated ACL',fullSupabaseHistory:false,sources:[],results:[]};
const source=p=>{const s=readFileSync(p,'utf8');report.sources.push({path:p,sha256:createHash('sha256').update(s).digest('hex')});return s;};
const actor=c=>c.exec(`set test.actor='${U}';set test.company='${A}';set test.edit='true';set test.readonly='false';set test.external='false';set test.blocked='false';set role authenticated`);
async function op(c,{preview=true,version=null,al=null}={}){return(await c.query('select public.programmazione_incarichi_operazione($1,\'assegna\',$2::uuid[],$3::uuid[],\'{}\'::uuid[],\'tecnico\',null,$4::date,false,$5,$6,null,null,false)r',[A,[O],[H],al,preview,version])).rows[0].r;}
async function count(table){return(await db.query(`select count(*)::int n from public.${table}`)).rows[0].n;}
async function test(name,f){await f();report.results.push({name,status:'PASS'});}
async function waited(pid){const stop=Date.now()+1800;while(Date.now()<stop){if((await db.query('select wait_event_type w from pg_stat_activity where pid=$1',[pid])).rows[0]?.w==='Lock')return;await new Promise(r=>setTimeout(r,15));}throw new Error('Second session did not wait for transaction lock');}
try{
 for(const p of ['src/test/fixtures/programmazioneIncarichi.sql','supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql','src/test/fixtures/programmazioneIncarichiSeed.sql','src/test/fixtures/programmazioneRuoliPromemoria.sql','supabase/migrations/20290805100000_programmazione_ruoli_promemoria.sql','src/test/fixtures/programmazioneCruscotto.sql','supabase/migrations/20290805130000_programmazione_cruscotto.sql'])await db.exec(source(p));
 await Promise.all([actor(a),actor(b)]);
 await test('same confirmed batch waits and retries without duplicate audit',async()=>{
  const preview=await op(a);await a.exec('begin');await op(a,{preview:false,version:preview.versione});
  const pid=Number((await b.query('select pg_backend_pid()n')).rows[0].n);const pending=op(b,{preview:false,version:preview.versione}).then(value=>({value}),error=>({error}));await waited(pid);await a.exec('commit');const r=await pending;assert.ifError(r.error);assert.equal(r.value.modifiche,0);assert.equal(await count('programmazione_incarichi_cantiere'),1);assert.equal(await count('central_audit_log'),1);
 });
 await test('conflicting concurrent changes reject stale preview atomically',async()=>{
  const first=await op(a,{al:'2099-12-01'}),second=await op(b,{al:'2099-12-02'});await a.exec('begin');await op(a,{preview:false,version:first.versione,al:'2099-12-01'});
  const pid=Number((await b.query('select pg_backend_pid()n')).rows[0].n);const pending=op(b,{preview:false,version:second.versione,al:'2099-12-02'}).then(value=>({value}),error=>({error}));await waited(pid);await a.exec('commit');const r=await pending;assert.equal(r.error?.code,'PT409');assert.equal((await db.query('select al::text al from public.programmazione_incarichi_cantiere where attivo')).rows[0].al,'2099-12-01');
 });
 await test('custom roles use real assignment validator and preserve global roles',async()=>{
  const before=await count('user_roles');const s=(await a.query('select public.programmazione_impostazioni($1)r',[A])).rows[0].r;const role={id:'azienda:10000000-0000-4000-8000-000000000001',nome:'Direttore tecnico',base:'tecnico',attivo:true};
  const cfg={ruoli:[role],promemoria:s.promemoria};await a.query('select public.programmazione_impostazioni_salva($1,$2::jsonb,$3)r',[A,cfg,s.versione]);
  const call=async(preview,version=null)=>(await a.query("select public.programmazione_incarichi_operazione($1,'assegna',$2::uuid[],$3::uuid[],'{}'::uuid[],$4,null,null,false,$5,$6,null,null,false)r",[A,[O],[H],role.id,preview,version])).rows[0].r;const p=await call(true);await call(false,p.versione);assert.equal(await count('user_roles'),before);
 });
 await test('settings optimistic concurrency rejects obsolete changes',async()=>{
  const s=(await a.query('select public.programmazione_impostazioni($1)r',[A])).rows[0].r;const cfg={ruoli:s.ruoli.filter(x=>x.id.startsWith('azienda:')),promemoria:s.promemoria};await a.query('select public.programmazione_impostazioni_salva($1,$2::jsonb,$3)',[A,cfg,s.versione]);await assert.rejects(b.query('select public.programmazione_impostazioni_salva($1,$2::jsonb,$3)',[A,cfg,s.versione]),e=>e.code==='PT409');
 });
 await test('dashboard is read-only and cross-tenant protected',async()=>{
  const before=await count('central_audit_log');const r=(await a.query("select public.programmazione_cruscotto($1,'2026-12-01','2026-12-07','{\"limite\":50}')r",[A])).rows[0].r;assert.ok(r.indicatori);assert.equal(await count('central_audit_log'),before);await assert.rejects(a.query("select public.programmazione_cruscotto($1,'2026-12-01','2026-12-07','{}')",['b0000000-0000-4000-a000-000000000001']),e=>e.code==='42501');
 });
 await test('reminder execution is service-only and cannot be invoked by app',async()=>{await assert.rejects(a.query('select public.programmazione_promemoria_tick($1,now(),false)',[A]),e=>e.code==='42501');});
 await test('reapplying incremental migrations preserves assignments and audit',async()=>{
  const n=await count('programmazione_incarichi_cantiere'),audit=await count('central_audit_log');for(const p of ['supabase/migrations/20290805100000_programmazione_ruoli_promemoria.sql','supabase/migrations/20290805130000_programmazione_cruscotto.sql'])await db.exec(source(p));assert.equal(await count('programmazione_incarichi_cantiere'),n);assert.equal(await count('central_audit_log'),audit);
 });
 await test('assignments never generate payroll, timesheets or financial records',async()=>{assert.equal(await count('order_employees'),0);assert.equal(await count('programmazione_interventi'),0);assert.equal(await count('hr_giornate'),0);});

 await test('bounded dashboard benchmark with1002 sites and6000 extra assignments',async()=>{
  await db.query("insert into public.orders(id,company_id,assigned_to,order_code,description,status)select('a0000000-0000-4000-f000-'||lpad(n::text,12,'0'))::uuid,$1,$2,'SYNTH-'||n,'Benchmark fittizio','in_corso'from generate_series(1,1000)n",[A,U]);
  await db.query("insert into public.programmazione_incarichi_cantiere(company_id,order_id,hr_profilo_id,ruolo)select $1,id,$2,r from public.orders cross join unnest(array['operaio','tecnico','geometra','project_manager','acquisti','supervisore'])r where order_code like'SYNTH-%'",[A,H]);
  const ms=[];for(let i=0;i<3;i++){const start=performance.now();const r=(await a.query("select public.programmazione_cruscotto($1,'2026-12-01','2026-12-07','{\"limite\":50}')r",[A])).rows[0].r;ms.push(Math.round((performance.now()-start)*10)/10);assert.ok(r.cantieri.length<=50);assert.equal(r.totali.cantieri,1002);}
  report.benchmark={sites:1002,extraAssignments:6000,days:7,readMilliseconds:ms,medianMilliseconds:[...ms].sort((a,b)=>a-b)[1],environment:'native PG17 synthetic; not production throughput'};
 });
 await db.exec('create database giornate_sintetiche');
 const g=cluster.connect('giornate_sintetiche'),ga=cluster.connect('giornate_sintetiche'),gb=cluster.connect('giornate_sintetiche');
 try{
  await g.exec(source('src/test/fixtures/programmazioneGiorniAtomici.sql').replace('create role anon; create role authenticated;',''));
  for(const path of ['supabase/migrations/20290724103600_programmazione_fasi_assistenza.sql','supabase/migrations/20290804110000_programmazione_giorni_atomici.sql'])await g.exec(source(path));
  const id=n=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;const co=id(10),hr=id(20),ord=id(30);
  await g.query("insert into public.orders(id,company_id,status)values($1,$2,'in_corso')",[ord,co]);await g.query("insert into public.hr_profili values($1,$2,null,true,'Mario','Demo')",[hr,co]);
  for(const c of [ga,gb])await c.exec(`select set_config('test.user','${id(99)}',false);set test.permesso='si';set role authenticated`);
  const day=(data,title='Prova')=>({giorno:data,interventi:[{id:id(101),tipo:'commessa',orderId:ord,titolo:title,codice:null,indirizzo:null,faseId:null,note:null,persone:[hr],mezzi:[],esterni:[],capoId:null,inizio:'08:00',fine:'12:00'}]});
  const check=async(c,days)=>(await c.query('select public.programmazione_verifica_giorni($1,$2::jsonb)r',[co,JSON.stringify(days)])).rows[0].r;
  const save=async(c,days,v,req)=>(await c.query('select public.programmazione_salva_giorni($1,$2::jsonb,$3::jsonb,$4)r',[co,JSON.stringify(days),JSON.stringify(v),req])).rows[0].r;
  await test('native day batch concurrent sessions preserve the winning version',async()=>{
   const days=[day('2026-12-07')],p=await check(ga,days);await ga.exec('begin');await save(ga,days,p.versioni,id(90));
   const pid=Number((await gb.query('select pg_backend_pid()n')).rows[0].n);const pending=save(gb,[day('2026-12-07','Conflitto')],p.versioni,id(91)).then(value=>({value}),error=>({error}));await waited(pid);await ga.exec('commit');const r=await pending;assert.equal(r.error?.code,'PT409');assert.equal((await g.query('select titolo from public.programmazione_interventi')).rows[0].titolo,'Prova');
  });
  await test('native day retry does not increase versions or audit',async()=>{
   const before=(await g.query('select count(*)::int n from public.user_action_log')).rows[0].n;assert.equal((await save(gb,[day('2026-12-07')],{'2026-12-07':0},id(90))).giaApplicata,true);assert.equal((await g.query('select count(*)::int n from public.user_action_log')).rows[0].n,before);
  });
  await test('native two-day error rolls back every write',async()=>{
   const days=[day('2026-12-08'),day('2026-12-09')];days[1].interventi[0].orderId=id(777);await assert.rejects(save(ga,days,{'2026-12-08':0,'2026-12-09':0},id(92)));assert.equal((await g.query("select count(*)::int n from public.programmazione_giornate where giorno>'2026-12-07'")).rows[0].n,0);
  });
  await test('native days operation checks read-only permission on actual authenticated role',async()=>{
   await gb.exec("set test.readonly='si'");await assert.rejects(check(gb,[day('2026-12-10')]),e=>e.code==='42501');await gb.exec("set test.readonly='no'");
  });
  await test('five editors race to reschedule work across New Year without partial changes',async()=>{
   const editors=Array.from({length:5},()=>cluster.connect('giornate_sintetiche'));
   try{
    await Promise.all(editors.map((c,k)=>c.exec(`select set_config('test.user','${id(110+k)}',false);set test.permesso='si';set role authenticated`)));
    const from='2026-12-31',to='2027-01-02';
    const initial=day(from);initial.interventi[0].id=id(201);
    await save(ga,[initial],{[from]:0},id(202));
    const moves=editors.map((_,k)=>{
      const next=day(to,'Destinazione '+k);next.interventi[0].id=id(220+k);
      return [{giorno:from,interventi:[]},next];
    });
    const revisions=await Promise.all(editors.map((c,k)=>check(c,moves[k])));
    const results=await Promise.allSettled(editors.map((c,k)=>save(c,moves[k],revisions[k].versioni,id(230+k))));
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    for(const r of results)if(r.status==='rejected')assert.equal(r.reason.code,'PT409');
    const after=await check(ga,moves[0]);
    assert.deepEqual(after.precedenti[from].interventi,[]);
    assert.equal(after.precedenti[to].interventi.length,1);
    assert.equal(after.precedenti[to].interventi[0].titolo,'Destinazione '+results.findIndex(r=>r.status==='fulfilled'));
   }finally{await Promise.all(editors.map(c=>c.close()));}
  });
  await test('night shift survives midnight, rollback on second-day absence and repeat save',async()=>{
   const migration=source('supabase/migrations/20291214001004_programmazione_mezzanotte.sql');
   await g.exec(migration);await g.exec(migration);
   assert.equal((await ga.query('select public.programmazione_supporta_mezzanotte() ok')).rows[0].ok,true);
   const from='2027-01-31',to='2027-02-01';
   const shifts=[day(from),day(to)];
   Object.assign(shifts[0].interventi[0],{id:id(301),inizio:'22:15',fine:'24:00'});
   Object.assign(shifts[1].interventi[0],{id:id(302),inizio:'00:00',fine:'06:30'});
   const rev=(await check(ga,shifts)).versioni;
   await g.query('insert into public.test_riposi values($1,$2)',[hr,to]);
   await assert.rejects(save(ga,shifts,rev,id(303)),err=>err.code==='22023');
   assert.deepEqual((await check(ga,shifts)).versioni,rev);
   await g.query('delete from public.test_riposi where profilo_id=$1 and giorno=$2',[hr,to]);
   await save(ga,shifts,rev,id(304));
   const saved=await check(gb,shifts);
   assert.equal(saved.precedenti[from].interventi[0].fine,'24:00');
   assert.equal(saved.precedenti[to].interventi[0].inizio,'00:00');
   await ga.query('select public.programmazione_salva($1,$2,$3::jsonb,$4,true)',[co,from,JSON.stringify(saved.precedenti[from].interventi),saved.versioni[from]]);
   assert.equal((await check(gb,shifts)).precedenti[from].interventi[0].fine,'24:00');
  });
 }finally{await Promise.all([ga.close(),gb.close(),g.close()]);}

 // DB distinto: le fixture dichiarano i soli contratti necessari, mentre
 // programmazione_pubblica e il motore05/06 sono SQL applicativo reale.
 // Nessuna casella OAuth reale, token o provider viene caricato o chiamato.
 await db.exec('create database eventi_sintetici');
 const e=cluster.connect('eventi_sintetici'),ea=cluster.connect('eventi_sintetici'),eb=cluster.connect('eventi_sintetici');
 try{
  const fixture=source('src/test/fixtures/programmazioneIncarichi.sql');
  const roles='create role anon;create role authenticated;create role service_role;';
  assert.ok(fixture.includes(roles),'Expected shared fixture role prefix');
  // I ruoli sono globali al cluster e sono già stati creati nel primo DB.
  await e.exec(fixture.replace(roles,''));
  for(const path of ['supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql','src/test/fixtures/programmazioneRuoliPromemoria.sql','supabase/migrations/20290805100000_programmazione_ruoli_promemoria.sql','src/test/fixtures/programmazioneEventi.sql'])await e.exec(source(path));
  const original=source('supabase/migrations/20290613150000_programmazione_giornata.sql');
  const start=original.indexOf('create or replace function public.programmazione_pubblica('),end=original.indexOf('-- ── L\'operaio',start);
  assert.ok(start>=0&&end>start,'Native publication function extraction boundaries');
  const nativePublish=original.slice(start,end);await e.exec(nativePublish);
  await e.exec(source('supabase/migrations/20290806100000_programmazione_eventi_multicanale.sql'));
  report.events={database:'eventi_sintetici',fixtureContracts:true,publicationFunction:'public.programmazione_pubblica(uuid,date,integer)',publicationSqlSha256:createHash('sha256').update(nativePublish).digest('hex'),twoNativeServiceSessions:true,oauthCredentials:false,providersInvoked:0,deliveryStatus:'draft outbox and database leases only; no actual delivery'};
  const worker='a0000000-0000-4000-a000-000000000003',day='11111111-1111-4111-a111-111111111111',intervention='22222222-2222-4222-a222-222222222222',mailbox='eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee';
  const seed=source('src/test/fixtures/programmazioneIncarichiSeed.sql').replace('truncate public.notifications,','truncate public.programmazione_persone,public.notifications,');
  const cfg=(reminderSimulation=false)=>({ruoli:[],promemoria:{attivo:reminderSimulation,modalita:'simulazione',ora:'00:00',giorni:[1,2,3,4,5,6,7],canali:['in_app'],tipo:'domani',email_connessione:null,whatsapp_numero:null},eventi:{modalita:'automatico',canali:['email'],email_connessione:mailbox,whatsapp_numero:null,regole:{pubblicazione:['email'],modifica:['email'],rimozione:['email'],incarichi:['email']}}});
  const saveConfig=(c=cfg(),v=0)=>e.query('select public.programmazione_impostazioni_salva($1,$2::jsonb,$3)r',[A,JSON.stringify(c),v]);
  // La fixture prepara versione1; il client invia quella osservata, senza SELECT diretto su tabelle private.
  const publish=c=>c.query('select public.programmazione_pubblica($1,current_date+1,$2)r',[A,1]);
  const prepare=async(c,dry=false)=>(await c.query('select public.programmazione_eventi_prepara($1,now(),$2)r',[A,dry])).rows[0].r;
  const claim=async(c,dry=false)=>(await c.query('select public.programmazione_promemoria_prendi($1,20,$2,now())r',[A,dry])).rows[0].r;
  const service=c=>c.exec(`reset role;set test.actor='';set test.company='${A}';set request.jwt.claim.role='service_role';set role service_role`);
  const eventCount=async table=>(await e.query(`select count(*)::int n from public.${table}`)).rows[0].n;
  const reset=async()=>{
   await Promise.all([ea.exec('rollback;reset role'),eb.exec('rollback;reset role')]);
   await e.exec('reset role;update public.profiles set is_blocked=false;truncate public.notifications,public.company_governance_settings,public.notifiche_preferenze,public.programmazione_persone,public.email_outbox,public.email_oauth_connections,public.ai_whatsapp_numbers,public.push_subscriptions,public.push_tokens,public.programmazione_avvisi;');
   await e.exec(seed);
   await e.query('update public.profiles set email=$1,phone=$2 where id=$3',['operatore@example.test','+390000000000',worker]);
   await e.query('insert into public.email_oauth_connections(id,company_id,user_id,email_address,status)values($1,$2,$3,$4,\'active\')',[mailbox,A,U,'casella@example.test']);
   await e.query("insert into public.notifiche_preferenze(company_id,utente_id,programmazione_canali)values($1,$2,array['email'])",[A,worker]);
   await e.query("insert into public.programmazione_giornate(id,company_id,giorno,stato)values($1,$2,current_date+1,'bozza')",[day,A]);
   await e.query("insert into public.programmazione_interventi(id,order_id,giornata_id,company_id,titolo)values($1,$2,$3,$4,'Posa serramenti')",[intervention,O,day,A]);
   await e.query('insert into public.programmazione_persone(intervento_id,hr_profilo_id,company_id)values($1,$2,$3)',[intervention,H,A]);
   await Promise.all([service(ea),service(eb)]);
  };
  await test('native event publication adds structured metadata to exactly one existing notification',async()=>{
   await reset();await saveConfig();await actor(e);await publish(e);await publish(e);
   const notifications=(await e.query('select id,user_id,programmazione_evento,programmazione_meta from public.notifications')).rows;
   // L'ufficio non è il destinatario: controllo finale dal ruolo owner reale.
   await e.exec(`reset role;set test.actor='${worker}';set role authenticated`);
   const own=(await e.query('select id,user_id,programmazione_evento from public.notifications')).rows;
   assert.equal(own.length,1);assert.equal(own[0].user_id,worker);assert.equal(own[0].programmazione_evento.evento,'pubblicazione');assert.equal(own[0].programmazione_evento.giornata_id,day);
   assert.equal(notifications.length,0,'Administrative actor is not owner in this synthetic RLS contract');
   await assert.rejects(prepare(e,true),error=>error.code==='42501');await e.exec(`reset role;set test.actor='${U}'`);
   const before=(await e.query('select*from public.notifications')).rows;
   const dry=await prepare(ea,true);assert.equal(dry.messaggi.length,1);assert.deepEqual(dry.messaggi[0].canali,['email']);assert.deepEqual((await e.query('select*from public.notifications')).rows,before);assert.equal(await eventCount('email_outbox'),0);
   assert.equal((await prepare(ea)).accodati,1);assert.equal((await prepare(eb)).accodati,0);assert.equal(await eventCount('notifications'),1);
  });
  await test('two native service transactions claim one event lease and create one draft outbox',async()=>{
   await reset();await saveConfig();await actor(e);await publish(e);await e.exec('reset role');await prepare(ea);
   await ea.exec('begin');
   const first=await claim(ea);assert.equal(first.length,1);assert.equal(first[0].stato,'sending');assert.equal(first[0].canale,'email');assert.ok(first[0].token);
   // Il primo lease e l'outbox sono ancora non committati: la seconda
   // connessione esegue davvero SKIP LOCKED sullo stesso avviso.
   await eb.exec('begin');const competing=await claim(eb);assert.deepEqual(competing,[]);await eb.exec('commit');
   assert.equal(await eventCount('email_outbox'),0,'First transaction is still uncommitted');await ea.exec('commit');
   assert.equal(await eventCount('email_outbox'),1);assert.equal(await eventCount('notifications'),1);assert.deepEqual(await claim(eb),[]);
   const job=(await e.query('select status,origine,user_id,oauth_connection_id from public.email_outbox')).rows[0];assert.equal(job.status,'draft');assert.equal(job.origine,'programmazione');assert.equal(job.user_id,U);assert.equal(job.oauth_connection_id,mailbox);
   const receipt=(await e.query("select programmazione_consegne->'email' receipt from public.notifications")).rows[0].receipt;assert.equal(receipt.token,first[0].token);assert.equal(receipt.tentativi,1);
   report.events.concurrentClaim={firstLeases:first.length,secondLeases:competing.length,draftOutboxes:1,leaseAttempts:receipt.tentativi,firstTransactionOpenDuringSecondClaim:true};
  });
  await test('native event source changes invalidate delivery and read-only publication writes nothing',async()=>{
   await reset();await saveConfig();await actor(e);await publish(e);await e.exec('reset role;update public.programmazione_giornate set modificata_dopo=true');
   assert.equal((await prepare(ea)).accodati,0);assert.equal(await eventCount('email_outbox'),0);
   await e.exec('update public.programmazione_giornate set modificata_dopo=false');assert.equal((await prepare(ea)).accodati,1);
   await e.exec('update public.programmazione_giornate set modificata_dopo=true');const jobs=await claim(ea);assert.equal(jobs.length,1);assert.equal(jobs[0].stato,'blocked');assert.equal(await eventCount('email_outbox'),0);
   await reset();await saveConfig();const before={notifications:await eventCount('notifications'),accesses:await eventCount('order_campo_assignments'),day:(await e.query('select*from public.programmazione_giornate')).rows};
   await actor(e);await e.exec("set test.readonly='true'");await assert.rejects(publish(e),error=>error.code==='42501');await e.exec("reset role;set test.readonly='false'");
   assert.equal(await eventCount('notifications'),before.notifications);assert.equal(await eventCount('order_campo_assignments'),before.accesses);assert.deepEqual((await e.query('select*from public.programmazione_giornate')).rows,before.day);assert.equal(await eventCount('email_outbox'),0);
  });
  await test('native mailbox ownership denies another user mailbox even to tenant admin',async()=>{
   await reset();await saveConfig();const other='cccccccc-cccc-4ccc-accc-cccccccccccc';await e.query("insert into public.email_oauth_connections(id,company_id,user_id,email_address,status)values($1,$2,$3,'privata@example.test','active')",[other,A,worker]);
   await actor(e);const settings=(await e.query('select public.programmazione_impostazioni($1)r',[A])).rows[0].r;const mail=settings.connettori.find(c=>c.id==='email');assert.deepEqual(mail.opzioni,[{id:mailbox,nome:'casella@example.test'}]);
   const invalid=cfg();invalid.eventi.email_connessione=other;await assert.rejects(saveConfig(invalid,1),error=>error.code==='22023');await e.exec('reset role');
   const stored=(await e.query('select programmazione,programmazione_eventi_email_owner from public.company_governance_settings')).rows[0];assert.equal(stored.programmazione.eventi.email_connessione,mailbox);assert.equal(stored.programmazione.versione,1);assert.equal(stored.programmazione_eventi_email_owner,U);assert.equal(await eventCount('email_outbox'),0);
  });
  await test('native automatic events preserve reminder simulation and dry-run produces no deliveries',async()=>{
   await reset();await saveConfig(cfg(true));await actor(e);await publish(e);await e.exec('reset role');
   const reminder=(await ea.query('select public.programmazione_promemoria_tick($1,now(),false)r',[A])).rows[0].r;assert.equal(reminder.dovuto,false);assert.equal(reminder.accodati,0);assert.equal(await eventCount('notifications'),1);assert.equal(await eventCount('email_outbox'),0);
   const preview=await prepare(ea,true);assert.equal(preview.messaggi.length,1);assert.equal((await e.query('select programmazione_meta from public.notifications')).rows[0].programmazione_meta,null);
   assert.equal((await prepare(ea)).accodati,1);const before=(await e.query('select programmazione_consegne from public.notifications')).rows;
   const jobs=await claim(ea,true);assert.equal(jobs.length,1);assert.equal(jobs[0].stato,'preview');assert.deepEqual((await e.query('select programmazione_consegne from public.notifications')).rows,before);assert.equal(await eventCount('email_outbox'),0);
  });
  await test('published baseline tracks changes, protects private fields and resets on re-publication',async()=>{
   await reset();
   // Completa il contratto minimo della fixture eventi per le impronte delle schede.
   await e.exec(`
     alter table public.programmazione_interventi
       add column servono integer, add column richiede text[], add column tipo text default 'commessa',
       add column codice text, add column fonte_id uuid, add column fase_id uuid,
       add column fase_assistenza_id uuid, add column fase_manutenzione_id uuid,
       add column lat numeric, add column lng numeric, add column note text;
     create table public.programmazione_mezzi(intervento_id uuid, mezzo_id uuid);
     create table public.programmazione_esterni(intervento_id uuid, external_team_id uuid);
   `);
   await e.exec(source('supabase/migrations/20291214001002_programmazione_ultima_pubblicazione.sql'));
   await e.exec(source('supabase/migrations/20291214001003_programmazione_storico_giorno.sql'));
   const history=async(company=A)=>(await e.query("select public.programmazione_storico($1,current_date+1,2) r",[company])).rows[0].r;
   const diff=async(version)=>(await e.query(
    'select public.programmazione_variazioni($1,current_date+1,$2) r',[A,version]
   )).rows[0].r;
   const clean={rimosse:0,schede:[]};
   await actor(e);
   assert.equal(await diff(1),null);
   await publish(e);
   assert.deepEqual(await diff(1),clean);
   await assert.rejects(e.query('select * from private.programmazione_ultima_pubblicazione'),err=>err.code==='42501');
   await e.exec("reset role");
   await e.query("update public.programmazione_interventi set inizio='08:30',note='Chiavi in ufficio' where id=$1",[intervention]);
   await e.query('insert into public.programmazione_mezzi values ($1,$2)',[intervention,'d0000000-0000-4000-8000-000000000001']);
   await e.query('update public.programmazione_giornate set modificata_dopo=true,versione=2 where id=$1',[day]);
   await actor(e);
   await assert.rejects(diff(1),err=>err.code==='PT409');
   const expected={rimosse:0,schede:[{id:intervention,nuova:false,campi:['Istruzioni','Mezzi','Orari']}]};
   assert.deepEqual(await diff(2),expected);
   await e.exec("begin");
   await e.query('select public.programmazione_pubblica($1,current_date+1,2)',[A]);
   assert.deepEqual(await diff(2),clean);
   await e.exec("rollback");
   assert.deepEqual(await diff(2),expected);
   await e.query('select public.programmazione_pubblica($1,current_date+1,2)',[A]);
   assert.deepEqual(await diff(2),clean);
   assert.deepEqual((await history()).map(r=>[r.versione,r.pubblicazione]),[[2,true],[2,false],[1,true]]);
   assert.ok(!(JSON.stringify(await history())).includes('Chiavi'));
   await assert.rejects(e.query('select * from private.programmazione_storico_giorno'),err=>err.code==='42501');
   await assert.rejects(history('00000000-0000-4000-8000-000000000022'),err=>err.code==='42501');
   await e.exec("set test.readonly='true'");
   await assert.rejects(history(),err=>err.code==='42501');
  });
 }finally{await Promise.all([ea.exec('rollback').catch(()=>{}),eb.exec('rollback').catch(()=>{})]);await Promise.all([ea.close(),eb.close(),e.close()]);}
}catch(e){report.error={message:e.message,code:e.code};process.exitCode=1;}
finally{await Promise.all([a.close(),b.close(),db.close()]);cluster.stop();writeFileSync(resolve(out,'native-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));}
