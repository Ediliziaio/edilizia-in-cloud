import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any,nativeFactory:(()=>Promise<any>)|undefined;
const id=(n:number)=>`20000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),ADMIN=id(2),USER=id(3),EXCLUDED=id(4),PIPE=id(5),LEGACY=id(6),CONTACT=id(7),OPP=id(8),_CAL=id(9),FLOW=id(10),PUBLICFLOW=id(11),QUEUE=id(12),_EVENT=id(13),SITE=id(14),STAGE=id(15);
const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-email-scope.sql','src/test/fixtures/commercial-resource-automation-fields.sql','supabase/migrations/20271111000028_automation_assign_round_robin_state.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123600_commercial_automation_data_scope.sql','src/test/fixtures/commercial-workflow-transitions.sql','supabase/migrations/20290801123900_commercial_workflow_transitions.sql','src/test/fixtures/commercial-flow-actor-openwa.sql','supabase/migrations/20290801124100_commercial_flow_execution_actor.sql','supabase/migrations/20290801124200_commercial_email_scope.sql'];
const q=async(sql:string,args:unknown[]=[])=>{try{return (await db.query(sql,args)).rows;}catch(e){console.error((e as any).where);throw e;}};
const v=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args))[0])[0] as any;
const actor=async(who:string)=>db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${who}',false);SET ROLE authenticated`);
const owner=()=>db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_genericwaitatomic_'+Date.now()+'_'+Math.floor(Math.random()*100000);await admin.query('CREATE DATABASE '+name);
  nativeFactory=async()=>{const c=new pg.Client({...options,database:name});await c.connect();return c};const client=await nativeFactory();
  db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const f of files){try{await db.exec(readFileSync(f,'utf8'));}catch(e){const x=e as any;console.error(f,x.position,x.internalPosition,x.internalQuery,x.where);throw e;}}
},60000);
afterAll(async()=>{await db?.close()});
beforeEach(async()=>{
 await db.exec('ROLLBACK');await owner();await db.exec(`TRUNCATE companies,marketing_pipelines,marketing_pipeline_stages,marketing_contacts,marketing_opportunities,marketing_calendars,marketing_calendar_availability,appointments,sedi CASCADE;TRUNCATE sms_logs,sms_messages,automation_flows,automation_nodes,automation_connections,automation_enrollments,automation_queue,automation_trigger_events,email_inbox,email_delivery_log,whatsapp_messages,company_openwa_jobs,company_openwa_messages,quotes,orders,tasks,invoices,profiles,user_roles,staff_permissions,company_feature_overrides CASCADE;
 INSERT INTO companies(id)VALUES('${C}');INSERT INTO profiles(id,company_id)VALUES('${ADMIN}','${C}'),('${USER}','${C}'),('${EXCLUDED}','${C}');INSERT INTO user_roles(user_id,role)VALUES('${ADMIN}','company_admin'),('${USER}','company_staff'),('${EXCLUDED}','company_staff');INSERT INTO staff_permissions(user_id,company_id)VALUES('${USER}','${C}'),('${EXCLUDED}','${C}');
 INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES('${C}','crm_advanced_access',true),('${C}','crm_self_booking',true),('${C}','crm_public_calendars',true);
 INSERT INTO marketing_pipelines(id,company_id,name)VALUES('${PIPE}','${C}','Reserved'),('${LEGACY}','${C}','Public');INSERT INTO marketing_pipeline_stages(id,company_id,pipeline_id,name)VALUES('${STAGE}','${C}','${PIPE}','New');
 INSERT INTO marketing_contacts(id,company_id,assigned_to,first_name,email,last_activity_at)VALUES('${CONTACT}','${C}','${EXCLUDED}','Shared','shared@example.invalid','2000-01-01Z');
 INSERT INTO marketing_opportunities(id,company_id,contact_id,pipeline_id,value,assigned_to)VALUES('${OPP}','${C}','${CONTACT}','${PIPE}',900,'${USER}');
 INSERT INTO sedi(id,company_id)VALUES('${SITE}','${C}');
 INSERT INTO automation_flows(id,company_id,name,created_by,config_json)VALUES('${FLOW}','${C}','Reserved flow','${ADMIN}','{"commercial_scope":{"pipeline_ids":["${PIPE}"],"include_public":false}}'),('${PUBLICFLOW}','${C}','Public flow','${EXCLUDED}','{}');
 `);
 await actor(ADMIN);await v("SELECT commercial_save_resource_access($1,'pipeline',$2,$3)",[C,PIPE,JSON.stringify({mode:'users',grants:[{subject_type:'user',subject_id:USER,effect:'allow',actions:['view','view_opportunities','create','edit','move','assign','manage_automations']} ]})]);
 await actor(ADMIN);await q('UPDATE automation_flows SET commercial_actor_id=$1,version=coalesce(version,0)+1 WHERE id=$2',[ADMIN,FLOW]);await actor(EXCLUDED);await q('UPDATE automation_flows SET commercial_actor_id=$1 WHERE id=$2',[EXCLUDED,PUBLICFLOW]); await owner();await db.exec('TRUNCATE email_outbox,email_threads,email_oauth_connections,email_logs,company_openwa_access,company_openwa_sessions,company_openwa_suppressions CASCADE');await q("UPDATE marketing_contacts SET phone='393331234567',telefono_normalized='393331234567' WHERE id=$1",[CONTACT]);
 await q('INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,\'contact\',$4,\'pending\',$5)',[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
});





const WAIT=id(9000),NEXT=id(9001),TIMEOUT=id(9002),EXTRA=id(9003),ENROLL=id(9004),W=id(9005),SIB=id(9006),EV=id(9007),RUN=id(9008);
beforeAll(async()=>{
 await db.exec('ALTER TABLE automation_queue ADD COLUMN created_at timestamptz NOT NULL DEFAULT now()');
 await db.exec(readFileSync('supabase/migrations/20290802130700_commercial_generic_wait_delivery.sql','utf8'));
 const candidateSql=readFileSync('supabase/migrations/20290802130500_commercial_provider_terminal_wait.sql','utf8');await db.exec(candidateSql.slice(candidateSql.indexOf('CREATE FUNCTION public.commercial_automation_wait_candidates')));
 await db.exec(readFileSync('supabase/migrations/20290802131000_commercial_generic_wait_atomic_transition.sql','utf8'));
});
beforeEach(async()=>{
 await owner();await db.exec('TRUNCATE flow_execution_runs');await actor(ADMIN);
 for(const node of [WAIT,NEXT,TIMEOUT,EXTRA])await q("INSERT INTO automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES($1,$2,$3,'action','{}')",[node,C,FLOW]);
 await q("INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id,label)VALUES($1,$2,$3,$4,'event'),($1,$2,$3,$5,'timeout')",[C,FLOW,WAIT,NEXT,TIMEOUT]);
 await owner();await q("INSERT INTO automation_enrollments(id,company_id,flow_id,entity_id,entity_type,status)VALUES($1,$2,$3,$4,'contact','waiting')",[ENROLL,C,FLOW,CONTACT]);
 await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json)VALUES($1,$2,$3,$4,$5,$6,'contact','waiting',now()-interval '1 second',$7)",[W,C,FLOW,ENROLL,TIMEOUT,CONTACT,JSON.stringify({wait_node_id:WAIT,waiting_for:'contact_replied',payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
 await q("INSERT INTO automation_trigger_events(id,company_id,entity_id,entity_type,trigger_event,payload,processed)VALUES($1,$2,$3,'contact','contact_replied',$4,true)",[EV,C,CONTACT,JSON.stringify({opportunity_id:OPP})]);
 await q("INSERT INTO flow_execution_runs(id,company_id,flow_id,enrollment_id,status)VALUES($1,$2,$3,$4,'running')",[RUN,C,FLOW,ENROLL]);
 await db.exec('SET ROLE service_role');
});
const resolveWait=(timeout=false,event=EV,company=C)=>v('SELECT commercial_automation_resolve_wait($1,$2,$3,$4)',[company,W,timeout?null:event,timeout]);
const queued=()=>q("SELECT * FROM automation_queue WHERE enrollment_id=$1 AND status='pending' ORDER BY current_node_id",[ENROLL]);
it('rolls back a killed transaction before the branch is committed and replays a lost receipt without duplicates',async()=>{
 await db.exec('BEGIN');try{expect(await resolveWait()).toMatchObject({resolved:true,queued:1});}finally{await db.exec('ROLLBACK');}
 expect(await v('SELECT status FROM automation_queue WHERE id=$1',[W])).toBe('waiting');expect(await queued()).toEqual([]);
 expect(await resolveWait()).toMatchObject({resolved:true,branch:'event',queued:1});expect(await resolveWait()).toMatchObject({resolved:false});
 expect((await queued()).map((r:any)=>r.current_node_id)).toEqual([NEXT]);expect(await v('SELECT status FROM automation_queue WHERE id=$1',[W])).toBe('cancelled');
});
it('rolls back all branches on an enqueue failure, leaving the original wait retryable',async()=>{
 await actor(ADMIN);await q("INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id,label)VALUES($1,$2,$3,$4,'event')",[C,FLOW,WAIT,EXTRA]);
 await owner();await db.exec(`CREATE FUNCTION public.fixture_wait_enqueue_failure() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.current_node_id='${EXTRA}' THEN RAISE EXCEPTION 'Injected branch insert failure';END IF;RETURN NEW;END$$;CREATE TRIGGER fixture_wait_enqueue_failure BEFORE INSERT ON automation_queue FOR EACH ROW EXECUTE FUNCTION public.fixture_wait_enqueue_failure();SET ROLE service_role`);
 await expect(resolveWait()).rejects.toThrow('Injected branch insert failure');expect(await queued()).toEqual([]);expect(await v('SELECT status FROM automation_queue WHERE id=$1',[W])).toBe('waiting');expect(await v('SELECT status FROM automation_enrollments WHERE id=$1',[ENROLL])).toBe('waiting');
 await db.exec('RESET ROLE;DROP TRIGGER fixture_wait_enqueue_failure ON automation_queue;DROP FUNCTION public.fixture_wait_enqueue_failure();SET ROLE service_role');
 expect(await resolveWait()).toMatchObject({resolved:true,queued:2});expect(await queued()).toHaveLength(2);
});
it('lets exactly one event or timeout branch win and retains parallel pending work',async()=>{
 expect(await resolveWait(true)).toMatchObject({resolved:true,branch:'timeout',queued:1});expect(await resolveWait()).toMatchObject({resolved:false});expect((await queued()).map((r:any)=>r.current_node_id)).toEqual([TIMEOUT]);
});
it('closes terminal waits without a successor and leaves published parallel branches running',async()=>{
 await actor(ADMIN);await q('DELETE FROM automation_connections WHERE flow_id=$1',[FLOW]);
 await q("UPDATE automation_queue SET current_node_id=$2,context_json=context_json||'{\"terminal_wait\":true}' WHERE id=$1",[W,WAIT]);await db.exec('SET ROLE service_role');
 expect(await resolveWait(true)).toMatchObject({resolved:true,queued:0});expect(await v('SELECT status FROM automation_enrollments WHERE id=$1',[ENROLL])).toBe('completed');expect(await v('SELECT status FROM flow_execution_runs WHERE id=$1',[RUN])).toBe('completed');
});
it('preserves default unlabeled event branches and cancels all sibling timeout rows only once',async()=>{
 await actor(ADMIN);await q("UPDATE automation_connections SET label=NULL WHERE flow_id=$1 AND label='event'",[FLOW]);await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json)SELECT $1,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json FROM automation_queue WHERE id=$2",[SIB,W]);await db.exec('SET ROLE service_role');
 expect(await resolveWait()).toMatchObject({resolved:true,queued:1});expect(await v("SELECT count(*)::int FROM automation_queue WHERE id=ANY($1::uuid[]) AND status='cancelled'",[[W,SIB]])).toBe(2);expect(await queued()).toHaveLength(1);
});
it('fails closed for wrong company, wrong event, revoked source, paused enrollment and unpublished flow',async()=>{
 expect(await resolveWait(false,EV,id(9999))).toMatchObject({resolved:false});expect(await resolveWait(false,id(9999))).toMatchObject({resolved:false});
 await db.exec('RESET ROLE');await q("UPDATE automation_enrollments SET status='paused' WHERE id=$1",[ENROLL]);await db.exec('SET ROLE service_role');expect(await resolveWait()).toMatchObject({resolved:false});
 await db.exec('RESET ROLE');await q("UPDATE automation_enrollments SET status='waiting' WHERE id=$1",[ENROLL]);await q("UPDATE automation_flows SET status='draft' WHERE id=$1",[FLOW]);await db.exec('SET ROLE service_role');expect(await resolveWait()).toMatchObject({resolved:false});
 await db.exec('RESET ROLE');await q("UPDATE automation_flows SET status='published',commercial_actor_id=$2 WHERE id=$1",[FLOW,EXCLUDED]);await db.exec('SET ROLE service_role');expect(await resolveWait()).toMatchObject({resolved:true,branch:'revoked'});expect(await queued()).toEqual([]);
});
it.each(['anon','authenticated'])('does not expose atomic transition to %s',async role=>{await owner();await db.exec('SET ROLE '+role);await expect(resolveWait()).rejects.toThrow('permission denied');});
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('serializes competing event/timeout transactions and gives the loser no branch',async()=>{
 const other=await nativeFactory!();try{
  await db.exec('BEGIN');expect(await resolveWait()).toMatchObject({resolved:true});
  await other.query('SET ROLE service_role');const losing=other.query('SELECT commercial_automation_resolve_wait($1,$2,NULL,true)result',[C,W]);await db.exec('COMMIT');expect((await losing).rows[0].result).toMatchObject({resolved:false});expect(await queued()).toHaveLength(1);
 }finally{await other.end();}
});

it('keeps an unrelated parallel branch active after a terminal timeout',async()=>{
 await actor(ADMIN);await q('DELETE FROM automation_connections WHERE flow_id=$1',[FLOW]);
 await q("UPDATE automation_queue SET current_node_id=$2,context_json=context_json||'{\"terminal_wait\":true}' WHERE id=$1",[W,WAIT]);
 await owner();await q("INSERT INTO automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)SELECT company_id,flow_id,enrollment_id,$2,entity_id,entity_type,'pending',context_json FROM automation_queue WHERE id=$1",[W,EXTRA]);await db.exec('SET ROLE service_role');
 expect(await resolveWait(true)).toMatchObject({resolved:true,queued:0});expect(await v('SELECT status FROM automation_enrollments WHERE id=$1',[ENROLL])).toBe('active');expect(await v('SELECT status FROM flow_execution_runs WHERE id=$1',[RUN])).toBe('running');expect((await queued()).map((r:any)=>r.current_node_id)).toEqual([EXTRA]);
});
it('keeps provider session/time checks and applies a current optout atomically',async()=>{
 await owner();await q("UPDATE automation_queue SET context_json=context_json||$2::jsonb WHERE id=$1",[W,JSON.stringify({waiting_for:'company_whatsapp_locale_message_received',await_session_id:id(9010),wait_started_at:'2000-01-01T00:00:00Z'})]);
 await q("UPDATE automation_trigger_events SET trigger_event='company_whatsapp_locale_message_received',payload=$2 WHERE id=$1",[EV,JSON.stringify({opportunity_id:OPP,provider:'openwa',session_id:id(9011),optout:true})]);await db.exec('SET ROLE service_role');
 expect(await resolveWait()).toMatchObject({resolved:false});
 await owner();await q("UPDATE automation_trigger_events SET payload=$2 WHERE id=$1",[EV,JSON.stringify({opportunity_id:OPP,provider:'openwa',session_id:id(9010),optout:true})]);await db.exec('SET ROLE service_role');
 expect(await resolveWait()).toMatchObject({resolved:true,branch:'optout',queued:0});expect(await v('SELECT status FROM automation_enrollments WHERE id=$1',[ENROLL])).toBe('canceled');expect(await queued()).toEqual([]);expect(await v('SELECT status FROM flow_execution_runs WHERE id=$1',[RUN])).toBe('completed');
});
it('does not bypass provider-bound receipt state or resolve an early timeout',async()=>{
 await owner();await q("UPDATE automation_queue SET execute_at=now()+interval '1 hour' WHERE id=$1",[W]);await db.exec('SET ROLE service_role');expect(await resolveWait(true)).toMatchObject({resolved:false});
 await owner();await q("UPDATE automation_queue SET context_json=context_json||$2::jsonb WHERE id=$1",[W,JSON.stringify({waiting_for:'company_whatsapp_locale_message_received',whatsapp_wait_source_id:id(9012)})]);await db.exec('SET ROLE service_role');expect(await resolveWait()).toMatchObject({resolved:false});expect(await queued()).toEqual([]);
});

it('does not execute or cancel a future registration or a provider-bound sibling sharing the same wait node',async()=>{
 await owner();await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json)SELECT $1,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,now()+interval '1 hour',context_json FROM automation_queue WHERE id=$2",[SIB,W]);await db.exec('SET ROLE service_role');
 expect(await resolveWait(true)).toMatchObject({resolved:true,queued:1});expect(await v('SELECT status FROM automation_queue WHERE id=$1',[SIB])).toBe('waiting');expect(await queued()).toHaveLength(1);
 await owner();await q("UPDATE automation_queue SET status='waiting' WHERE id=$1",[W]);await q("UPDATE automation_queue SET context_json=context_json||$2::jsonb WHERE id=$1",[SIB,JSON.stringify({waiting_for:'company_whatsapp_locale_message_received',whatsapp_wait_source_id:id(9012)})]);await db.exec('SET ROLE service_role');
 expect(await resolveWait()).toMatchObject({resolved:true,queued:1});expect(await v('SELECT status FROM automation_queue WHERE id=$1',[SIB])).toBe('waiting');
});

it('does not wake a new wait from a replayed event predating its registration',async()=>{
 await owner();await q("UPDATE automation_queue SET created_at=(SELECT created_at+interval '1 second' FROM automation_trigger_events WHERE id=$2) WHERE id=$1",[W,EV]);await db.exec('SET ROLE service_role');
 expect(await resolveWait()).toMatchObject({resolved:false});expect(await v('SELECT status FROM automation_queue WHERE id=$1',[W])).toBe('waiting');expect(await queued()).toEqual([]);
});
it('does not cancel a later generic registration when an earlier registration receives an event',async()=>{
 await owner();await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,created_at)SELECT $1,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at+interval '1 hour',context_json,created_at+interval '1 second' FROM automation_queue WHERE id=$2",[SIB,W]);await db.exec('SET ROLE service_role');
 expect(await resolveWait()).toMatchObject({resolved:true,queued:1});expect(await v('SELECT status FROM automation_queue WHERE id=$1',[SIB])).toBe('waiting');expect(await queued()).toHaveLength(1);
});

it('removes a full batch of fifty revoked waits so the healthy fifty-first timeout cannot starve',async()=>{
 await actor(USER);await q('UPDATE automation_flows SET commercial_actor_id=$2 WHERE id=$1',[FLOW,USER]);
 await actor(ADMIN);await v("SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')",[C,PIPE]);
 await owner();await q("UPDATE automation_queue SET updated_at=now()-interval '2 days' WHERE id=$1",[W]);
 for(let n=0;n<49;n++){
  const enId=id(9200+n),waitId=id(9300+n);
  await q("INSERT INTO automation_enrollments(id,company_id,flow_id,entity_id,entity_type,status)VALUES($1,$2,$3,$4,'contact','waiting')",[enId,C,FLOW,CONTACT]);
  await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json,created_at,updated_at)SELECT $1,company_id,flow_id,$2,current_node_id,entity_id,entity_type,status,execute_at,context_json,created_at,updated_at FROM automation_queue WHERE id=$3",[waitId,enId,W]);
 }
 const publicContact=id(9400),publicWait=id(9401),publicTimeout=id(9402),publicEn=id(9403),publicQ=id(9404);
 await q("INSERT INTO marketing_contacts(id,company_id,first_name)VALUES($1,$2,'Public')",[publicContact,C]);
 await actor(ADMIN);for(const node of [publicWait,publicTimeout])await q("INSERT INTO automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES($1,$2,$3,'action','{}')",[node,C,PUBLICFLOW]);
 await owner();await q("INSERT INTO automation_enrollments(id,company_id,flow_id,entity_id,entity_type,status)VALUES($1,$2,$3,$4,'contact','waiting')",[publicEn,C,PUBLICFLOW,publicContact]);
 await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,context_json)VALUES($1,$2,$3,$4,$5,$6,'contact','waiting',now()-interval '1 second',$7)",[publicQ,C,PUBLICFLOW,publicEn,publicTimeout,publicContact,JSON.stringify({wait_node_id:publicWait,waiting_for:'contact_replied',payload:{},_commercial_scope:null})]);
 await db.exec('SET ROLE service_role');const first=await q('SELECT * FROM commercial_automation_wait_candidates(true,50)');expect(first).toHaveLength(50);expect(first.every((r:any)=>r.flow_id===FLOW)).toBe(true);
 for(const row of first)expect(await v('SELECT commercial_automation_resolve_wait($1,$2,NULL,true)',[C,row.id])).toMatchObject({resolved:true,branch:'revoked',queued:0});
 const second=await q('SELECT * FROM commercial_automation_wait_candidates(true,50)');expect(second.map((r:any)=>r.id)).toEqual([publicQ]);
 expect(await v('SELECT commercial_automation_resolve_wait($1,$2,NULL,true)',[C,publicQ])).toMatchObject({resolved:true,branch:'timeout',queued:1});
 expect(await v('SELECT status FROM automation_enrollments WHERE id=$1',[ENROLL])).toBe('canceled');expect(await v('SELECT status FROM flow_execution_runs WHERE id=$1',[RUN])).toBe('completed');
});
it('cancels a revoked registration without cancelling independent parallel pending work',async()=>{
 await owner();await q("INSERT INTO automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)SELECT company_id,flow_id,enrollment_id,$2,entity_id,entity_type,'pending',context_json FROM automation_queue WHERE id=$1",[W,EXTRA]);
 await actor(USER);await q('UPDATE automation_flows SET commercial_actor_id=$2 WHERE id=$1',[FLOW,USER]);await actor(ADMIN);await v("SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')",[C,PIPE]);await db.exec('RESET ROLE;SET ROLE service_role');
 expect(await resolveWait(false,id(9999))).toMatchObject({resolved:false});expect(await v('SELECT status FROM automation_queue WHERE id=$1',[W])).toBe('waiting');
 expect(await resolveWait(true)).toMatchObject({resolved:true,branch:'revoked',queued:0});expect(await queued()).toHaveLength(1);expect(await v('SELECT status FROM automation_enrollments WHERE id=$1',[ENROLL])).toBe('waiting');expect(await v('SELECT status FROM flow_execution_runs WHERE id=$1',[RUN])).toBe('running');
});
