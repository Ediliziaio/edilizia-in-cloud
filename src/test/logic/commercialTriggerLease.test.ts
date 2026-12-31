import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any,nativeFactory:(()=>Promise<any>)|undefined;
const id=(n:number)=>`97000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),FOREIGN=id(2),ADMIN=id(3),CONTACT=id(4),EVENT=id(5),FLOW=id(6),TRIGGER=id(7),NEXT=id(8),A=id(9),B=id(10);
const q=async(sql:string,args:unknown[]=[])=> (await db.query(sql,args)).rows;
const v=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args))[0])[0] as any;
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_trigger_lease_'+Date.now();await admin.query('CREATE DATABASE '+name);
  nativeFactory=async()=>{const c=new pg.Client({...options,database:name});await c.connect();return c};const client=await nativeFactory();
  db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-email-scope.sql','src/test/fixtures/commercial-resource-automation-fields.sql','supabase/migrations/20271111000028_automation_assign_round_robin_state.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123600_commercial_automation_data_scope.sql','src/test/fixtures/commercial-workflow-transitions.sql','supabase/migrations/20290801123900_commercial_workflow_transitions.sql','src/test/fixtures/commercial-flow-actor-openwa.sql','supabase/migrations/20290801124100_commercial_flow_execution_actor.sql','supabase/migrations/20290802130800_commercial_trigger_retry_fairness.sql','supabase/migrations/20290802130900_commercial_trigger_event_lease.sql','supabase/migrations/20290802131100_commercial_direct_trigger_requests.sql'];
 for(const f of files){
  if(f.includes('20290801123100_'))await db.exec(`CREATE TABLE automation_execution_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,flow_id uuid NOT NULL,enrollment_id uuid,node_id uuid,node_type text,status text NOT NULL DEFAULT 'ok',input_json jsonb,output_json jsonb,error_message text,created_at timestamptz NOT NULL DEFAULT now());GRANT ALL ON automation_execution_log TO service_role;ALTER TABLE automation_execution_log ENABLE ROW LEVEL SECURITY;`);
  await db.exec(readFileSync(f,'utf8'));
 }
 await db.exec('CREATE TABLE campo_rapportini(id uuid primary key, company_id uuid, order_id uuid); GRANT SELECT ON campo_rapportini TO service_role;');
 await db.exec(`
   alter table automation_flows add column if not exists bulk_trigger_config jsonb;
   create table if not exists automation_dead_letter(company_id uuid, flow_id uuid, resolved_at timestamptz);
 `);
 for (const migration of ['20300208100000_automazioni_bozza','20300208110000_automazioni_rapportini','20300208120000_automazioni_diagnosi']) {
   const sql=readFileSync('supabase/migrations/'+migration+'.sql','utf8');
   await db.exec(sql);
   await db.exec(sql); // riapplicazione su schema già aggiornato
 }
}, process.env.EIC_SLOW_BUILD === "1" ? 180000 : 60000);
afterAll(async()=>{await db?.close()});
beforeEach(async()=>{
 await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false);DROP FUNCTION IF EXISTS public.fixture_fail_trigger_insert() CASCADE;TRUNCATE campo_rapportini,orders,automation_trigger_events,automation_enrollments,automation_queue,flow_execution_runs,automation_execution_log,automation_connections,automation_nodes,automation_flows,marketing_contacts,profiles,user_roles,companies CASCADE");
 await q('INSERT INTO companies(id)VALUES($1),($2)',[C,FOREIGN]);await q('INSERT INTO profiles(id,company_id)VALUES($1,$2)',[ADMIN,C]);await q("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin')",[ADMIN]);
 await q("INSERT INTO marketing_contacts(id,company_id,first_name)VALUES($1,$2,'Synthetic')",[CONTACT,C]);
 await q("INSERT INTO automation_flows(id,company_id,name,created_by,config_json,status,version)VALUES($1,$2,'Synthetic',$3,'{}','published',1)",[FLOW,C,ADMIN]);
 await q("INSERT INTO automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES($1,$2,$3,'trigger','{\"trigger_event\":\"contact_created\",\"allow_re_enrollment\":true}'),($4,$2,$3,'action','{\"item_id\":\"end_automation\"}')",[TRIGGER,C,FLOW,NEXT]);
 await q('INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id)VALUES($1,$2,$3,$4)',[C,FLOW,TRIGGER,NEXT]);
 await q("INSERT INTO automation_trigger_events(id,company_id,entity_id,entity_type,trigger_event,payload,processed,created_at)VALUES($1,$2,$3,'contact','contact_created','{}',false,now()-interval '40 days')",[EVENT,C,CONTACT]);
 await db.exec('SET ROLE service_role');
});
async function claim(token=A){return v('SELECT commercial_automation_trigger_claim($1,$2,$3)',[C,EVENT,token]);}
async function expire(){await db.exec('RESET ROLE');await q("UPDATE private.commercial_trigger_leases SET lease_until=now()-interval '1 second' WHERE event_id=$1",[EVENT]);await db.exec('SET ROLE service_role');}
async function enroll(token=A){return v('SELECT commercial_automation_trigger_enroll($1,$2,$3,$4,$5)',[C,EVENT,token,FLOW,JSON.stringify({flow_version:1,flow_config:{},trigger_node:TRIGGER,trigger_config:{trigger_event:'contact_created',allow_re_enrollment:true},scope:null,payload:{}})]);}
it('recovers a hard crash only through an expired private lease, with stale-worker fencing and old-worker exclusion',async()=>{
 const original=(await q('SELECT payload,created_at FROM automation_trigger_events WHERE id=$1',[EVENT]))[0];
 expect(await claim()).toBe(true);expect(await v('SELECT processed FROM automation_trigger_events WHERE id=$1',[EVENT])).toBe(true);
 expect(await q('SELECT id FROM commercial_automation_trigger_candidates(100)')).toEqual([]);
 expect(await q('UPDATE automation_trigger_events SET processed=true WHERE id=$1 AND NOT processed RETURNING id',[EVENT])).toEqual([]);
 await q('UPDATE automation_trigger_events SET processed=false WHERE id=$1',[EVENT]);expect(await v('SELECT processed FROM automation_trigger_events WHERE id=$1',[EVENT])).toBe(true);
 await expire();expect((await q('SELECT id FROM commercial_automation_trigger_candidates(100)')).map((r:any)=>r.id)).toEqual([EVENT]);expect(await claim(B)).toBe(true);
 for(const op of ['renew','finish','retry'])expect(await v(`SELECT commercial_automation_trigger_${op}($1,$2,$3)`,[C,EVENT,A])).toBe(false);
 expect(await v('SELECT commercial_automation_trigger_finish($1,$2,$3)',[C,EVENT,B])).toBe(true);
 expect(await claim()).toBe(false);expect(await q('SELECT id FROM commercial_automation_trigger_candidates(100)')).toEqual([]);
 const final=(await q('SELECT payload,created_at FROM automation_trigger_events WHERE id=$1',[EVENT]))[0];expect(final.payload).toEqual(original.payload);expect(new Date(final.created_at).getTime()).toBe(new Date(original.created_at).getTime());
});
it('does not reinterpret historical processed rows, and prevents retention from deleting leased recovery evidence',async()=>{
 expect(await claim()).toBe(true);await q("DELETE FROM automation_trigger_events WHERE processed AND created_at<now()-interval '30 days'");expect(await v('SELECT count(*)::int FROM automation_trigger_events WHERE id=$1',[EVENT])).toBe(1);
 await expire();await q("DELETE FROM automation_trigger_events WHERE processed AND created_at<now()-interval '30 days'");expect(await v('SELECT count(*)::int FROM automation_trigger_events WHERE id=$1',[EVENT])).toBe(1);
 expect(await claim(B)).toBe(true);await v('SELECT commercial_automation_trigger_finish($1,$2,$3)',[C,EVENT,B]);await q("DELETE FROM automation_trigger_events WHERE processed AND created_at<now()-interval '30 days'");expect(await v('SELECT count(*)::int FROM automation_trigger_events WHERE id=$1',[EVENT])).toBe(0);
 await q("INSERT INTO automation_trigger_events(id,company_id,processed)VALUES($1,$2,true)",[EVENT,C]);expect(await claim()).toBe(false);
});
it('renews only a current lease and schedules token-fenced retry backoff without exposing the event to an old claim',async()=>{
 await claim();expect(await v('SELECT commercial_automation_trigger_renew($1,$2,$3)',[C,EVENT,A])).toBe(true);
 expect(await v('SELECT commercial_automation_trigger_retry($1,$2,$3)',[FOREIGN,EVENT,A])).toBe(false);
 expect(await v('SELECT commercial_automation_trigger_retry($1,$2,$3)',[C,EVENT,A])).toBe(true);
 expect(await v('SELECT processed FROM automation_trigger_events WHERE id=$1',[EVENT])).toBe(true);expect(await q('SELECT id FROM commercial_automation_trigger_candidates(100)')).toEqual([]);expect(await claim(B)).toBe(false);
});
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('allows one of two concurrent workers to own a source event',async()=>{
 const clients=await Promise.all([nativeFactory!(),nativeFactory!()]);try{for(const c of clients)await c.query('SET ROLE service_role');const results=await Promise.all(clients.map((c,i)=>c.query('SELECT commercial_automation_trigger_claim($1,$2,$3) claimed',[C,EVENT,i?B:A])));expect(results.filter(r=>r.rows[0].claimed)).toHaveLength(1);}finally{for(const c of clients)await c.end();}
});
it('atomically enrolls all first steps and a run, and never re-enters a completed flow for a retried source event',async()=>{
 await claim();const result=await enroll();expect(result.enrolled).toBe(true);
 expect(await v('SELECT count(*)::int FROM automation_enrollments')).toBe(1);expect(await v('SELECT count(*)::int FROM automation_queue')).toBe(1);expect(await v('SELECT count(*)::int FROM flow_execution_runs')).toBe(1);
 await q("UPDATE automation_enrollments SET status='completed'");await expire();await claim(B);expect((await enroll(B)).duplicate).toBe(true);
 expect(await v('SELECT count(*)::int FROM automation_enrollments')).toBe(1);expect(await v('SELECT count(*)::int FROM automation_queue')).toBe(1);expect(await v('SELECT count(*)::int FROM flow_execution_runs')).toBe(1);
 await expect(enroll(A)).rejects.toThrow('Stale trigger lease');
});
it.each(['queue','run'])('rolls back an enrollment and its receipt when the %s insert fails, then recovers on retry',async failure=>{
 await claim();await db.exec('RESET ROLE');const table=failure==='queue'?'automation_queue':'flow_execution_runs';
 await db.exec(`CREATE FUNCTION public.fixture_fail_trigger_insert()RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'injected atomic failure';END$$;CREATE TRIGGER fixture_fail_trigger_insert BEFORE INSERT ON ${table} FOR EACH ROW EXECUTE FUNCTION public.fixture_fail_trigger_insert()`);await db.exec('SET ROLE service_role');
 await expect(enroll()).rejects.toThrow('injected atomic failure');
 for(const t of ['automation_enrollments','automation_queue','flow_execution_runs','automation_execution_log','private.commercial_trigger_flow_receipts'])expect(await v('SELECT count(*)::int FROM '+t)).toBe(0);
 await db.exec(`RESET ROLE;DROP TRIGGER fixture_fail_trigger_insert ON ${table};DROP FUNCTION public.fixture_fail_trigger_insert();SET ROLE service_role`);
 expect((await enroll()).enrolled).toBe(true);expect(await v('SELECT count(*)::int FROM automation_queue')).toBe(1);
});
it.each(['anon','authenticated'])('keeps leases, flow receipts and worker RPCs inaccessible to %s',async role=>{
 await db.exec('RESET ROLE;SET ROLE '+role);
 await expect(q('SELECT * FROM private.commercial_trigger_leases')).rejects.toThrow('permission denied');
 for(const op of ['claim','renew','finish','retry'])await expect(v(`SELECT commercial_automation_trigger_${op}($1,$2,$3)`,[C,EVENT,A])).rejects.toThrow('permission denied');
 await expect(enroll()).rejects.toThrow('permission denied');
  await expect(registerDirect()).rejects.toThrow('permission denied');
  await expect(v('SELECT commercial_automation_trigger_is_direct($1,$2)',[C,EVENT])).rejects.toThrow('permission denied');
});

async function registerDirect(key=id(20),actor:string|null=ADMIN,token=A,extra:Record<string,unknown>={}){
 return v('SELECT commercial_automation_register_trigger($1,$2,$3,$4,$5)',[C,actor,key,token,JSON.stringify({trigger_event:'contact_created',entity_id:CONTACT,entity_type:'contact',manual_flow_id:FLOW,payload:{first_name:'Synthetic',avviato_da:'spoofed'},...extra})]);
}
async function enrollDirect(registration:any,token=A){return v('SELECT commercial_automation_trigger_enroll($1,$2,$3,$4,$5)',[C,registration.event.id,token,FLOW,JSON.stringify({flow_version:1,flow_config:{},trigger_node:TRIGGER,trigger_config:{trigger_event:'contact_created',allow_re_enrollment:true},scope:null,payload:registration.event.payload})]);}
it('registers and claims one authorized manual source atomically, persists only its target and real starter, and acknowledges the original committed receipt',async()=>{
 const registration=await registerDirect();expect(registration.claimed).toBe(true);expect(registration.result).toBeNull();
 expect(registration.event.processed).toBe(true);expect(registration.event.payload).toMatchObject({_automation_flow_id:FLOW,avviato_da:ADMIN});
 expect(await v('SELECT commercial_automation_trigger_is_direct($1,$2)',[C,registration.event.id])).toBe(true);expect(await v('SELECT commercial_automation_trigger_is_direct($1,$2)',[C,EVENT])).toBe(false);
 expect(await q('UPDATE automation_trigger_events SET processed=true WHERE id=$1 AND NOT processed RETURNING id',[registration.event.id])).toEqual([]);
 const outcome=await enrollDirect(registration);expect(outcome.enrolled).toBe(true);await q("UPDATE automation_enrollments SET status='completed'");
 const retried=await registerDirect(id(20),ADMIN,B,{payload:{first_name:'Changed after the request'}});
 expect(retried.result).toMatchObject({completed:true,enrolled:1,enrollment_id:outcome.enrollment_id,enrollment_ids:[outcome.enrollment_id]});
 expect(await v('SELECT count(*)::int FROM automation_enrollments')).toBe(1);expect(await v('SELECT count(*)::int FROM automation_trigger_events')).toBe(2);
});
it('does not acknowledge an uncommitted manual enrollment and preserves a retry invisible to old workers',async()=>{
 const registration=await registerDirect();const retry=await registerDirect(id(20),ADMIN,B);expect(retry.claimed).toBe(false);expect(retry.result).toBeNull();
 expect(await v('SELECT commercial_automation_trigger_retry($1,$2,$3)',[C,registration.event.id,A])).toBe(true);
 expect(await v('SELECT processed FROM automation_trigger_events WHERE id=$1',[registration.event.id])).toBe(true);
 expect(await q('UPDATE automation_trigger_events SET processed=true WHERE id=$1 AND NOT processed RETURNING id',[registration.event.id])).toEqual([]);
 expect((await registerDirect(id(20),ADMIN,B)).claimed).toBe(false);
 await q('UPDATE automation_trigger_events SET next_attempt_at=now()-interval \'1 second\' WHERE id=$1',[registration.event.id]);
 const recovered=await registerDirect(id(20),ADMIN,B);expect(recovered.claimed).toBe(true);expect((await enrollDirect(recovered,B)).enrolled).toBe(true);
});
it('rejects request-key reuse with a different actor, target, contact or event',async()=>{
 await registerDirect();
 await expect(registerDirect(id(20),id(99),B)).rejects.toThrow('request key conflict');
 await expect(registerDirect(id(20),ADMIN,B,{manual_flow_id:id(90)})).rejects.toThrow('request key conflict');
 await expect(registerDirect(id(20),ADMIN,B,{entity_id:id(91)})).rejects.toThrow('request key conflict');
 await expect(registerDirect(id(20),ADMIN,B,{trigger_event:'contact_updated'})).rejects.toThrow('request key conflict');
 expect(await v('SELECT count(*)::int FROM automation_trigger_events')).toBe(2);
});
it.each(['test_mode','dry_run'])('never persists a direct preview carrying %s',async flag=>{
 await expect(registerDirect(id(20),ADMIN,A,{payload:{[flag]:true}})).rejects.toThrow('Invalid direct trigger request');
 expect(await v('SELECT count(*)::int FROM automation_trigger_events')).toBe(1);
});
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('serializes two HTTP retries of the same manual request into one durable event and one claim',async()=>{
 const clients=await Promise.all([nativeFactory!(),nativeFactory!()]);try{
  for(const client of clients)await client.query('SET ROLE service_role');
  const input=JSON.stringify({trigger_event:'contact_created',entity_id:CONTACT,entity_type:'contact',manual_flow_id:FLOW,payload:{}});
  const results=await Promise.all(clients.map((client,i)=>client.query('SELECT commercial_automation_register_trigger($1,$2,$3,$4,$5) result',[C,ADMIN,id(20),i?B:A,input])));
  expect(new Set(results.map(r=>r.rows[0].result.event.id)).size).toBe(1);expect(results.filter(r=>r.rows[0].result.claimed)).toHaveLength(1);
  expect(await v('SELECT count(*)::int FROM automation_trigger_events')).toBe(2);
 }finally{for(const client of clients)await client.end();}
});

it.each([true,false])("valida i rapportini anche con blocco per commessa %s", async(per_commessa)=>{
 const trigger={trigger_event:"report_submitted",allow_re_enrollment:true,per_commessa};
 await db.exec("RESET ROLE");
 await q("insert into orders(id,company_id) values ($1,$2)",[CONTACT,C]);
 await q("insert into campo_rapportini values ($1,$2,$3),($4,$2,$3)",[id(81),C,CONTACT,id(82)]);
 await q("update automation_nodes set config_json=$1 where id=$2",[JSON.stringify(trigger),TRIGGER]);
 await q("insert into campo_rapportini values ($1,$2,$3)",[id(83),FOREIGN,CONTACT]);
 await db.exec("SET ROLE service_role");
 for(const [index,doc] of [81,82,81,83,81].entries()){
   const event=id(91+index),payload={rapportino_id:id(doc),order_id:CONTACT};
   await q("insert into automation_trigger_events(id,company_id,entity_id,entity_type,trigger_event,payload,processed,created_at) values ($1,$2,$3,'order','report_submitted',$4,false,now())",[event,C,CONTACT,JSON.stringify(payload)]);
   await v("select commercial_automation_trigger_claim($1,$2,$3)",[C,event,A]);
   if(index===4)payload.rapportino_id=id(82);
   const request=v("select commercial_automation_trigger_enroll($1,$2,$3,$4,$5)",[C,event,A,FLOW,JSON.stringify({flow_version:1,flow_config:{},trigger_node:TRIGGER,trigger_config:trigger,scope:null,payload})]);
   if(index>=3) await expect(request).rejects.toThrow("Rapportino non riconducibile");
   else expect((await request).enrolled).toBe(index<(per_commessa?1:2));
 }
 expect(await v("select count(distinct report_id)::int from automation_enrollments")).toBe(per_commessa?0:2);
 expect(await v("select count(*)::int from automation_queue")).toBe(per_commessa?1:2);
});
