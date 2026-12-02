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
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_commercialflowexecutionactor_'+Date.now()+'_'+Math.floor(Math.random()*100000);await admin.query('CREATE DATABASE '+name);
  nativeFactory=async()=>{const c=new pg.Client({...options,database:name});await c.connect();return c};const client=await nativeFactory();
  db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const f of files){try{await db.exec(readFileSync(f,'utf8'));}catch(e){const x=e as any;console.error(f,x.position,x.internalPosition,x.internalQuery,x.where);throw e;}}
},60000);
afterAll(async()=>{await db?.close()});
beforeEach(async()=>{
 await owner();await db.exec(`TRUNCATE companies,marketing_pipelines,marketing_pipeline_stages,marketing_contacts,marketing_opportunities,marketing_calendars,marketing_calendar_availability,appointments,sedi CASCADE;TRUNCATE sms_logs,sms_messages,automation_flows,automation_nodes,automation_connections,automation_enrollments,automation_queue,automation_trigger_events,email_inbox,email_delivery_log,whatsapp_messages,company_openwa_jobs,company_openwa_messages,quotes,orders,tasks,invoices,profiles,user_roles,staff_permissions,company_feature_overrides CASCADE;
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





const SESSION=id(800),OTHER=id(801),WAIT=id(802),NEXT=id(803),TIMEOUT=id(804),ENROLL=id(805),SENT=id(806),REPLY=id(807),EVENT=id(808),SENDQUEUE=id(809),SENDNODE=id(810),SENDJOB=id(811);
beforeAll(async()=>{
 await db.exec(`CREATE TABLE messaging_whatsapp_config(company_id uuid PRIMARY KEY,phone_number_id text,is_connected boolean DEFAULT false);CREATE TABLE ai_whatsapp_numbers(id uuid PRIMARY KEY,company_id uuid,phone_number_id text,stato text DEFAULT 'active',webhook_verified boolean DEFAULT true,deleted_at timestamptz);ALTER TABLE company_openwa_sessions ADD identity_verified boolean DEFAULT true;`);
 await db.exec(readFileSync('supabase/migrations/20290802130200_commercial_automation_regression_fixes.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290802130500_commercial_provider_terminal_wait.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290802130700_commercial_generic_wait_delivery.sql','utf8'));
  await db.exec(readFileSync('supabase/migrations/20290802130800_commercial_trigger_retry_fairness.sql','utf8'));
  await db.exec(readFileSync('supabase/migrations/20290802130900_commercial_trigger_event_lease.sql','utf8'));
  await db.exec(readFileSync('supabase/migrations/20290802131100_commercial_direct_trigger_requests.sql','utf8'));
});
beforeEach(async()=>{
 await owner();await db.exec('TRUNCATE ai_whatsapp_numbers,company_openwa_sessions,messaging_whatsapp_config CASCADE');
 await q("INSERT INTO messaging_whatsapp_config(company_id,phone_number_id,is_connected)VALUES($1,'10000000000001',true)",[C]);
 await q('INSERT INTO company_openwa_sessions(id,company_id) VALUES($1,$2),($3,$2)',[SESSION,C,OTHER]);
 await q("INSERT INTO ai_whatsapp_numbers(id,company_id,phone_number_id) VALUES($1,$2,'10000000000001'),($3,$2,'10000000000002')",[SESSION,C,OTHER]);
 await actor(ADMIN);
 for(const [node,config] of [[WAIT,{item_id:'wait_for_event',await_event:'company_whatsapp_locale_message_received',timeout_days:7}], [NEXT,{item_id:'end_automation'}],[TIMEOUT,{item_id:'end_automation'}],[SENDNODE,{item_id:'invia_whatsapp_locale_azienda'}]])await q("INSERT INTO automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES($1,$2,$3,'action',$4)",[node,C,FLOW,JSON.stringify(config)]);
 await q("INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id,label)VALUES($1,$2,$3,$4,'event'),($1,$2,$3,$5,'timeout')",[C,FLOW,WAIT,NEXT,TIMEOUT]);
 await owner();await q("INSERT INTO automation_enrollments(id,company_id,flow_id,entity_id,entity_type,status,created_at)VALUES($1,$2,$3,$4,'contact','active',now()-interval '1 hour')",[ENROLL,C,FLOW,CONTACT]);
 await q("UPDATE automation_queue SET current_node_id=$1,enrollment_id=$2,status='processing' WHERE id=$3",[WAIT,ENROLL,QUEUE]);
 await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES($1,$2,$3,$4,$5,$6,'contact','processing',$7)",[SENDQUEUE,C,FLOW,ENROLL,SENDNODE,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
});
async function message(provider='openwa',session=SESSION,received=true,privateScope=true,offset='-10 seconds'){
 const mid=received?REPLY:SENT,table=provider==='openwa'?'company_openwa_messages':'whatsapp_messages';
 const extra=provider==='openwa'?{session_id:session,status:received?'received':'sent',body:'Synthetic'}:{wa_number_id:provider==='legacy'?null:session,content_text:'Synthetic',from_phone:received?'393331234567':'10000000000001',to_phone:received?'10000000000001':'393331234567',commercial_source_queue_id:received?null:SENDQUEUE};
 if(!received && provider==='openwa') {
  const proof=await v('select commercial_automation_render_fence($1,$2)',[C,SENDQUEUE]);
  await q("INSERT INTO company_openwa_jobs(id,company_id,contact_id,source_queue_id,flow_id,enrollment_id,actor_id,status,commercial_render_fence)VALUES($1,$2,$3,$4,$5,$6,$7,'sent',$8)",[SENDJOB,C,CONTACT,SENDQUEUE,FLOW,ENROLL,ADMIN,JSON.stringify(proof)]);
  Object.assign(extra,{request_id:SENDJOB});
 }
 const row={id:mid,company_id:C,contact_id:CONTACT,direction:received?'inbound':'outbound',...extra,...(privateScope?{commercial_pipeline_id:PIPE,commercial_opportunity_id:OPP}:{})};
 const keys=Object.keys(row);await q(`INSERT INTO ${table}(${keys.join(',')},created_at)VALUES(${keys.map((_,i)=>'$'+(i+1)).join(',')},now()+$${keys.length+1}::interval)`,[...Object.values(row),offset]);
 if(received)await q("INSERT INTO automation_trigger_events(id,company_id,entity_id,entity_type,trigger_event,processed,payload,created_at)VALUES($1,$2,$3,'contact',$4,true,$5,now()+$6::interval)",[EVENT,C,CONTACT,provider==='openwa'?'company_whatsapp_locale_message_received':'company_whatsapp_meta_message_received',JSON.stringify({provider,session_id:session,wa_number_id:session,message_id:mid}),offset]);
 if(!received) {
  await q("UPDATE automation_queue SET status='completed' WHERE id=$1",[SENDQUEUE]);
  await q("UPDATE automation_queue SET context_json=context_json||jsonb_build_object('whatsapp_last_send',jsonb_build_object('provider',$1::text,'session_id',$2::text,'sender_graph_id',$5::text,'message_id',$3::text,'sent_at',now())) WHERE id=$4",[provider==='legacy'?'meta':provider,provider==='legacy'?null:session,mid,QUEUE,provider==='legacy'?'10000000000001':null]);
 }
 return mid;
}

it('preserves poisoned triggers while letting newer events pass during bounded retry backoff',async()=>{
 await db.exec('RESET ROLE');
 await q("INSERT INTO automation_trigger_events(id,company_id,entity_id,entity_type,trigger_event,payload,processed,created_at)SELECT ('20000000-0000-4000-a000-'||lpad((6000+n)::text,12,'0'))::uuid,$1,$2,'contact','contact_created','{\"original\":true}',false,now()-interval '2 days'+make_interval(secs=>n) FROM generate_series(0,100)n",[C,CONTACT]);
 await db.exec('SET ROLE service_role');
 const first=await q('SELECT * FROM commercial_automation_trigger_candidates(100)');expect(first).toHaveLength(100);
 const before=first[0];
 for(const event of first){expect(await v('SELECT commercial_automation_trigger_claim($1,$2,$3)',[C,event.id,SESSION])).toBe(true);expect(await v('SELECT commercial_automation_trigger_retry($1,$2,$3)',[C,event.id,SESSION])).toBe(true);}
 const next=await q('SELECT * FROM commercial_automation_trigger_candidates(100)');expect(next.map((e:any)=>e.id)).toEqual([id(6100)]);
 const retried=(await q('SELECT *,extract(epoch FROM(next_attempt_at-clock_timestamp()))seconds FROM automation_trigger_events WHERE id=$1',[before.id]))[0];
 expect(retried.retry_attempts).toBe(1);expect(Number(retried.seconds)).toBeGreaterThan(110);expect(Number(retried.seconds)).toBeLessThanOrEqual(120);
 expect(retried.payload).toEqual(before.payload);expect(new Date(retried.created_at).getTime()).toBe(new Date(before.created_at).getTime());
 expect(await v('SELECT commercial_automation_trigger_retry($1,$2,$3)',[id(999),before.id,SESSION])).toBe(false);
 await q('UPDATE automation_trigger_events SET next_attempt_at=now()-interval \'1 second\' WHERE id=$1',[before.id]);
 expect((await q('SELECT id FROM commercial_automation_trigger_candidates(100)')).map((e:any)=>e.id)).toContain(before.id);
 await q('UPDATE automation_trigger_events SET retry_attempts=100 WHERE id=$1',[before.id]);await v('SELECT commercial_automation_trigger_claim($1,$2,$3)',[C,before.id,SESSION]);await v('SELECT commercial_automation_trigger_retry($1,$2,$3)',[C,before.id,SESSION]);
 expect(Number(await v('SELECT extract(epoch FROM(next_attempt_at-clock_timestamp())) FROM automation_trigger_events WHERE id=$1',[before.id]))).toBeLessThanOrEqual(3600);
});
it.each(['anon','authenticated'])('does not expose trigger retry scheduling to %s',async role=>{
 await owner();await db.exec('SET ROLE '+role);
 await expect(q('SELECT * FROM commercial_automation_trigger_candidates(100)')).rejects.toThrow('permission denied');
 await expect(v('SELECT commercial_automation_trigger_retry($1,$2,$3)',[C,EVENT,SESSION])).rejects.toThrow('permission denied');
});
async function begin(provider='openwa',sent=true){
 if(provider==='meta'){await actor(ADMIN);await q("UPDATE automation_nodes SET config_json=jsonb_set(config_json,'{await_event}','\"company_whatsapp_meta_message_received\"') WHERE id=$1",[WAIT]);await owner();}
 if(sent && !await v('select count(*)::int from '+(provider==='openwa'?'company_openwa_messages':'whatsapp_messages')+' where id=$1',[SENT]))await message(provider,SESSION,false,true,'-30 seconds');
 const proof=await v('select commercial_automation_render_fence($1,$2)',[C,QUEUE]);
 return v('select commercial_automation_begin_whatsapp_wait($1,$2,$3,$4)',[C,QUEUE,JSON.stringify(proof),JSON.stringify({await_event:provider==='openwa'?'company_whatsapp_locale_message_received':'company_whatsapp_meta_message_received',await_session_id:SESSION,timeout_days:7,sent_message_id:sent?SENT:null})]);
}
async function waits(){return q("select * from automation_queue where enrollment_id=$1 and context_json->>'whatsapp_wait_source_id'=$2",[ENROLL,QUEUE]);}
// Advance the isolated test clock without making the real timeout boundary
// editable through a public queue row or the service RPC.
async function expireWait(waitId:string){
 await q("UPDATE private.commercial_whatsapp_wait_state SET deadline=now()-interval '1 second' WHERE $1=ANY(waiting_ids)",[waitId]);
 await q('UPDATE automation_queue SET execute_at=(SELECT deadline FROM private.commercial_whatsapp_wait_state WHERE $1=ANY(waiting_ids)) WHERE id=$1',[waitId]);
}
it.each(['openwa','meta'])('reconciles an already-processed early %s reply once, using the actual send',async provider=>{
 await message(provider);expect((await begin(provider)).outcomes[0]).toMatchObject({resolved:true,branch:'event'});
 expect(await v('select count(*)::int from automation_queue where current_node_id=$1 and status=\'pending\'',[NEXT])).toBe(1);
 expect((await v('select commercial_automation_begin_whatsapp_wait($1,$2,$3,$4)',[C,QUEUE,'{}','{}'])).duplicate).toBe(true);
 for(const w of await waits())expect((await v('select commercial_automation_whatsapp_wait($1,$2,true)',[C,w.id])).resolved).toBe(false);
 expect(await v('select count(*)::int from automation_queue where current_node_id=$1 and status=\'pending\'',[NEXT])).toBe(1);
 expect(await v('select count(*)::int from automation_queue where current_node_id=$1 and status=\'pending\'',[TIMEOUT])).toBe(0);
});
it('does not resume for another Locale session',async()=>{await message('openwa',OTHER);await begin();expect((await waits())[0].status).toBe('waiting');});
it('does not resume on a reply older than the persisted send',async()=>{await message('openwa',SESSION,true,true,'-60 seconds');await begin();expect((await waits())[0].status).toBe('waiting');});
it('does not reactivate a paused enrollment',async()=>{await begin();await q("UPDATE automation_enrollments SET status='paused' WHERE id=$1",[ENROLL]);await message();const w=(await waits())[0];expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).resolved).toBe(false);expect(await v('select status from automation_enrollments where id=$1',[ENROLL])).toBe('paused');});
it('cancels a revoked session without executing a successor',async()=>{await begin();await message();await q('UPDATE company_openwa_sessions SET revoked_at=now() WHERE id=$1',[SESSION]);const w=(await waits())[0];expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('revoked');expect(await v('select count(*)::int from automation_queue where current_node_id=$1 and status=\'pending\'',[NEXT])).toBe(0);});
it('STOP completes without queuing a reply or timeout branch',async()=>{await begin();await message();await q("UPDATE automation_trigger_events SET payload=payload||'{\"optout\":true}' WHERE id=$1",[EVENT]);const w=(await waits())[0];expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('optout');expect(await v('select status from automation_enrollments where id=$1',[ENROLL])).toBe('canceled');});
it('stop_on_reply sees Locale within the exact channel and denies an unrelated contact',async()=>{await message();expect(await v('select commercial_automation_whatsapp_reply($1,$2,$3,now()-interval \'1 hour\')',[C,QUEUE,CONTACT])).toBe(true);await expect(v('select commercial_automation_whatsapp_reply($1,$2,$3,now()-interval \'1 hour\')',[C,QUEUE,USER])).rejects.toThrow();});
it('Meta window matches sender+recipient before limit and supports real legacy Graph-ID logs',async()=>{
 await q("INSERT INTO whatsapp_messages(company_id,wa_number_id,direction,from_phone,to_phone,created_at)SELECT $1,$2,'inbound','39333999'||lpad(n::text,4,'0'),'10000000000001',now() FROM generate_series(1,70)n",[C,SESSION]);
 await q("INSERT INTO whatsapp_messages(company_id,wa_number_id,direction,from_phone,to_phone,created_at)VALUES($1,$2,'inbound','+39 333 1234567','10000000000001',now()-interval '1 minute')",[C,SESSION]);
 expect((await v('select whatsapp_window_status($1,$2,$3,NULL)',[C,'393331234567',SESSION])).open).toBe(true);
 expect((await v('select whatsapp_window_status($1,$2,$3,NULL)',[C,'393331234567',OTHER])).open).toBe(false);
 await q("UPDATE whatsapp_messages SET wa_number_id=NULL WHERE from_phone='+39 333 1234567'");
 expect((await v('select whatsapp_window_status($1,$2,NULL,$3)',[C,'393331234567','10000000000001'])).open).toBe(true);
 expect((await v('select whatsapp_window_status($1,$2,$3,NULL)',[C,'393331234567',SESSION])).open).toBe(true);
 expect((await v('select whatsapp_window_status($1,$2,NULL,$3)',[C,'393331234567','10000000000002'])).open).toBe(false);
});
it('denies a changed execution fence even when a reply has already been persisted',async()=>{
 await begin();await message();await actor(ADMIN);await q('UPDATE automation_flows SET version=version+1 WHERE id=$1',[FLOW]);await owner();
 const w=(await waits())[0];expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('revoked');
 expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[NEXT])).toBe(0);
});
it('timeout wins once without an eligible reply',async()=>{
 await begin();const w=(await waits())[0];await expireWait(w.id);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,true)',[C,w.id])).branch).toBe('timeout');
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,true)',[C,w.id])).resolved).toBe(false);
 expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[TIMEOUT])).toBe(1);
});
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1').each(['openwa','meta','legacy'])('concurrent %s reply and timeout workers enqueue one event branch and no timeout',async provider=>{
 if(provider==='legacy'){await legacySendProof();await beginLegacy();await legacyInbound();}else{await begin(provider);await message(provider);}const w=(await waits())[0];await expireWait(w.id);
 const clients=await Promise.all([nativeFactory!(),nativeFactory!()]);
 try {
  for(const c of clients)await c.query('SET ROLE service_role');
  const results=await Promise.all(clients.map((c,i)=>c.query('select commercial_automation_whatsapp_wait($1,$2,$3) result',[C,w.id,i===0])));
  expect(results.filter(r=>r.rows[0].result.resolved)).toHaveLength(1);
  expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[NEXT])).toBe(1);
  expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[TIMEOUT])).toBe(0);
 } finally {for(const c of clients)await c.end();}
});
it.each(['anon','authenticated'])('keeps wait registration and reconciliation private from %s',async role=>{
 await owner();await db.exec('SET ROLE '+role);
 await expect(v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,QUEUE])).rejects.toThrow('permission denied');
 await expect(v("select commercial_automation_begin_whatsapp_wait($1,$2,'{}','{}')",[C,QUEUE])).rejects.toThrow('permission denied');
});
it.each(['openwa','meta'])('includes an exact lower-bound reply for %s but rejects a different provider',async provider=>{
 await begin(provider);await message(provider==='openwa'?'meta':'openwa');const w=(await waits())[0];
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).resolved).toBe(false);
 await q('DELETE FROM automation_trigger_events WHERE id=$1',[EVENT]);await q('DELETE FROM '+(provider==='openwa'?'whatsapp_messages':'company_openwa_messages')+' WHERE id=$1',[REPLY]);
 await message(provider);const table=provider==='openwa'?'company_openwa_messages':'whatsapp_messages';
 await q(`UPDATE ${table} SET created_at=(SELECT created_at FROM ${table} WHERE id=$1) WHERE id=$2`,[SENT,REPLY]);
 await q(`UPDATE automation_trigger_events SET created_at=(SELECT created_at FROM ${table} WHERE id=$1) WHERE id=$2`,[REPLY,EVENT]);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('event');
});
it('rejects a reply on another Meta number before resuming on the correct one',async()=>{
 await begin('meta');await message('meta',OTHER);const w=(await waits())[0];
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).resolved).toBe(false);
 await q('UPDATE whatsapp_messages SET wa_number_id=$1 WHERE id=$2',[SESSION,REPLY]);
 await q("UPDATE automation_trigger_events SET payload=payload||jsonb_build_object('session_id',$1::text,'wa_number_id',$1::text) WHERE id=$2",[SESSION,EVENT]);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('event');
});
it.each(['openwa','meta'])('a redacted %s event cannot resume while an equivalent unredacted source can',async provider=>{
 await begin(provider);await message(provider);const w=(await waits())[0];
 await q("UPDATE automation_trigger_events SET payload=payload||'{\"redacted\":true}' WHERE id=$1",[EVENT]);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).resolved).toBe(false);
 await q("UPDATE automation_trigger_events SET payload=payload-'redacted' WHERE id=$1",[EVENT]);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('event');
});
it('another private opportunity of the same contact cannot satisfy or stop this channel',async()=>{
 await begin();await message();const w=(await waits())[0],otherOpportunity=id(820);
 await q("INSERT INTO marketing_opportunities(id,company_id,contact_id,pipeline_id,name)VALUES($1,$2,$3,$4,'Different private source')",[otherOpportunity,C,CONTACT,PIPE]);
 await q('UPDATE company_openwa_messages SET commercial_opportunity_id=$1 WHERE id=$2',[otherOpportunity,REPLY]);
 await q("UPDATE automation_trigger_events SET payload=payload||'{\"probe\":true}' WHERE id=$1",[EVENT]);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).resolved).toBe(false);
 expect(await v("select commercial_automation_whatsapp_reply($1,$2,$3,now()-interval '1 hour')",[C,QUEUE,CONTACT])).toBe(false);
 await q('UPDATE company_openwa_messages SET commercial_opportunity_id=$1 WHERE id=$2',[OPP,REPLY]);
 await q("UPDATE automation_trigger_events SET payload=payload-'probe' WHERE id=$1",[EVENT]);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('event');
});
it.each(['openwa','meta'])('cannot borrow a %s send from another enrollment',async provider=>{
 await message(provider,SESSION,false);const otherEnrollment=id(821);
 await q("INSERT INTO automation_enrollments(id,company_id,flow_id,entity_id,entity_type,status)VALUES($1,$2,$3,$4,'contact','active')",[otherEnrollment,C,FLOW,CONTACT]);
 await q('UPDATE automation_queue SET enrollment_id=$1 WHERE id=$2',[otherEnrollment,SENDQUEUE]);
 await expect(begin(provider)).rejects.toThrow('Original send proof unavailable');
 await q('UPDATE automation_queue SET enrollment_id=$1 WHERE id=$2',[ENROLL,SENDQUEUE]);
 expect((await begin(provider)).registered).toBe(true);
});
it('does not trust an injected payload receipt instead of the persisted previous send',async()=>{
 await message('openwa',SESSION,false);await q("UPDATE automation_queue SET context_json=context_json-'whatsapp_last_send' WHERE id=$1",[QUEUE]);
 await expect(begin()).rejects.toThrow('Wait receipt is not the persisted previous send');
});
it('a terminal provider wait completes on timeout without reexecuting the wait node',async()=>{
 await actor(ADMIN);await q("DELETE FROM automation_connections WHERE flow_id=$1 AND label='timeout'",[FLOW]);await owner();
 await begin();const w=(await waits())[0];expect(w.context_json.terminal_wait).toBe(true);
 await q("UPDATE automation_queue SET status='completed' WHERE id=$1",[QUEUE]);
 await expireWait(w.id);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,true)',[C,w.id])).branch).toBe('timeout');
 expect(await v('select status from automation_enrollments where id=$1',[ENROLL])).toBe('completed');
 expect(await v("select count(*)::int from automation_queue where enrollment_id=$1 and status='pending'",[ENROLL])).toBe(0);
});
it('quarantined source messages remain unavailable to stop-on-reply and reconciliation',async()=>{
 await begin();await message();const w=(await waits())[0];
 await q('UPDATE company_openwa_messages SET commercial_unresolved=true WHERE id=$1',[REPLY]);
 expect(await v("select commercial_automation_whatsapp_reply($1,$2,$3,now()-interval '1 hour')",[C,QUEUE,CONTACT])).toBe(false);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).resolved).toBe(false);
 await q('UPDATE company_openwa_messages SET commercial_unresolved=false WHERE id=$1',[REPLY]);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('event');
});
const END=id(850);
async function configureSecondWait(provider:string,via='event'){
 const next=via==='event'?NEXT:TIMEOUT;
 await actor(ADMIN);
 await q('UPDATE automation_nodes SET config_json=$1 WHERE id=$2',[JSON.stringify({item_id:'wait_for_event',await_event:provider==='openwa'?'company_whatsapp_locale_message_received':'company_whatsapp_meta_message_received',timeout_days:7}),next]);
 await q("INSERT INTO automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES($1,$2,$3,'action','{\"item_id\":\"end_automation\"}')",[END,C,FLOW]);
 await q("INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id,label)VALUES($1,$2,$3,$4,'event')",[C,FLOW,next,END]);
 await owner();
}
async function nextWait(provider:string,node=NEXT){
 await q("UPDATE automation_queue SET status='completed' WHERE id=$1",[QUEUE]);
 const source=(await q("SELECT * FROM automation_queue WHERE current_node_id=$1 AND status='pending'",[node]))[0];
 await q("UPDATE automation_queue SET status='processing' WHERE id=$1",[source.id]);
 const fence=await v('select commercial_automation_render_fence($1,$2)',[C,source.id]);
 const result=await v('select commercial_automation_begin_whatsapp_wait($1,$2,$3,$4)',[C,source.id,JSON.stringify(fence),JSON.stringify({await_event:provider==='openwa'?'company_whatsapp_locale_message_received':'company_whatsapp_meta_message_received',await_session_id:SESSION,timeout_days:7,sent_message_id:SENT})]);
 const wait=(await q("SELECT * FROM automation_queue WHERE context_json->>'whatsapp_wait_source_id'=$1",[source.id]))[0];
 return {source,wait,result};
}
async function anotherReply(provider:string,eventId=id(900),at?:string){
 const table=provider==='openwa'?'company_openwa_messages':'whatsapp_messages',original=(await q(`SELECT * FROM ${table} WHERE id=$1`,[REPLY]))[0];
 const row={...original,id:id(901),created_at:at??new Date().toISOString()};
 const keys=Object.keys(row);await q(`INSERT INTO ${table}(${keys.join(',')})VALUES(${keys.map((_,i)=>'$'+(i+1)).join(',')})`,Object.values(row).map(x=>x!==null&&typeof x==='object'&&!(x instanceof Date)?JSON.stringify(x):x));
 await q("INSERT INTO automation_trigger_events(id,company_id,entity_id,entity_type,trigger_event,processed,payload,created_at)VALUES($1,$2,$3,'contact',$4,true,$5,$6)",[eventId,C,CONTACT,provider==='openwa'?'company_whatsapp_locale_message_received':'company_whatsapp_meta_message_received',JSON.stringify({provider,session_id:SESSION,wa_number_id:SESSION,message_id:row.id}),row.created_at]);
}
it.each(['openwa','meta'])('a second sequential %s wait needs another reply in its causal chain',async provider=>{
 await configureSecondWait(provider);await message(provider);
 expect((await begin(provider)).outcomes[0].branch).toBe('event');
 const second=await nextWait(provider);expect(second.result.outcomes[0].resolved).toBe(false);
 expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[END])).toBe(0);
 await anotherReply(provider);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,second.wait.id])).branch).toBe('event');
 expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[END])).toBe(1);
});
it.each(['openwa','meta'])('distinct already-persisted %s replies at the same timestamp can satisfy successive waits',async provider=>{
 await configureSecondWait(provider);await message(provider);
 const at=await v('SELECT created_at::text FROM automation_trigger_events WHERE id=$1',[EVENT]);await anotherReply(provider,id(900),at);
 expect((await begin(provider)).outcomes[0].branch).toBe('event');
 const second=await nextWait(provider);expect(second.result.outcomes[0].branch).toBe('event');
 const end=await v("select context_json from automation_queue where current_node_id=$1 and status='pending'",[END]);expect(end.resolved_event_id).toBe(id(900));
});
it.each(['openwa','meta'])('a timeout cursor prevents a later %s wait from accepting an old late-arriving reply',async provider=>{
 await configureSecondWait(provider,'timeout');await begin(provider);const first=(await waits())[0];await expireWait(first.id);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,true)',[C,first.id])).branch).toBe('timeout');
 await message(provider,SESSION,true,true,'-10 seconds');
 const second=await nextWait(provider,TIMEOUT);expect(second.result.outcomes[0].resolved).toBe(false);
 await anotherReply(provider);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,second.wait.id])).branch).toBe('event');
});
it.each(['openwa','meta'])('explicit parallel %s waits may independently react to the same reply',async provider=>{
 await begin(provider);const parallel=id(920),source=(await q('select * from automation_queue where id=$1',[QUEUE]))[0];
 await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES($1,$2,$3,$4,$5,$6,'contact','processing',$7)",[parallel,C,FLOW,ENROLL,WAIT,CONTACT,JSON.stringify(source.context_json)]);
 const fence=await v('select commercial_automation_render_fence($1,$2)',[C,parallel]);
 await v('select commercial_automation_begin_whatsapp_wait($1,$2,$3,$4)',[C,parallel,JSON.stringify(fence),JSON.stringify({await_event:provider==='openwa'?'company_whatsapp_locale_message_received':'company_whatsapp_meta_message_received',await_session_id:SESSION,timeout_days:7,sent_message_id:SENT})]);
 await message(provider);const all=await q("select id from automation_queue where enrollment_id=$1 and status='waiting'",[ENROLL]);expect(all).toHaveLength(2);
 for(const wait of all)expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,wait.id])).branch).toBe('event');
 expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[NEXT])).toBe(2);
});
it('a forged cursor cannot claim a different event was already consumed',async()=>{
 await configureSecondWait('openwa');await message();await begin();await q("UPDATE automation_queue SET status='completed' WHERE id=$1",[QUEUE]);
 const source=(await q("select * from automation_queue where current_node_id=$1 and status='pending'",[NEXT]))[0];
 const context=source.context_json,key=Object.keys(context.whatsapp_wait_cursors)[0];context.whatsapp_wait_cursors[key].event_id=id(999);
 await q("UPDATE automation_queue SET status='processing',context_json=$1 WHERE id=$2",[JSON.stringify(context),source.id]);
 const fence=await v('select commercial_automation_render_fence($1,$2)',[C,source.id]);
 await expect(v('select commercial_automation_begin_whatsapp_wait($1,$2,$3,$4)',[C,source.id,JSON.stringify(fence),JSON.stringify({await_event:'company_whatsapp_locale_message_received',await_session_id:SESSION,timeout_days:7,sent_message_id:SENT})])).rejects.toThrow('Wait cursor source unavailable');
});
async function legacySendProof(){
 await message('legacy',SESSION,false,true,'-30 seconds');
 await q("UPDATE automation_queue SET context_json=jsonb_set(context_json,'{whatsapp_last_send}',jsonb_build_object('provider','meta','session_id',NULL,'sender_graph_id','10000000000001','message_id',$1::text,'sent_at',now())) WHERE id=$2",[SENT,QUEUE]);
 await actor(ADMIN);await q("UPDATE automation_nodes SET config_json=jsonb_set(config_json,'{await_event}','\"company_whatsapp_meta_message_received\"') WHERE id=$1",[WAIT]);await owner();
}
async function legacyInbound(mid=REPLY,graph='10000000000001',offset='-10 seconds'){
 await q("INSERT INTO whatsapp_messages(id,company_id,contact_id,wa_number_id,direction,from_phone,to_phone,content_text,commercial_pipeline_id,commercial_opportunity_id,created_at)VALUES($1,$2,$3,NULL,'inbound','393331234567',$4,'Synthetic legacy reply',$5,$6,now()+$7::interval)",[mid,C,CONTACT,graph,PIPE,OPP,offset]);
}
async function beginLegacy(source=QUEUE){
 const fence=await v('select commercial_automation_render_fence($1,$2)',[C,source]);
 return v('select commercial_automation_begin_whatsapp_wait($1,$2,$3,$4)',[C,source,JSON.stringify(fence),JSON.stringify({await_event:'company_whatsapp_meta_message_received',await_session_id:null,await_sender_graph_id:'10000000000001',timeout_days:7,sent_message_id:SENT})]);
}
it('legacy Meta reconciles an early persisted inbound even without a provider-specific event',async()=>{
 await legacySendProof();await legacyInbound();expect(await v('select count(*)::int from automation_trigger_events')).toBe(0);
 expect((await beginLegacy()).outcomes[0].branch).toBe('event');
 expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[NEXT])).toBe(1);
 expect(await v('select count(*)::int from automation_trigger_events')).toBe(0);
});
it('legacy Meta checks the actual Graph sender and rechecks revocation of that configuration',async()=>{
 await legacySendProof();await legacyInbound(REPLY,'10000000000002');await beginLegacy();const w=(await waits())[0];
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).resolved).toBe(false);
 await q("UPDATE whatsapp_messages SET to_phone='10000000000001' WHERE id=$1",[REPLY]);
 await q('UPDATE messaging_whatsapp_config SET is_connected=false WHERE company_id=$1',[C]);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('revoked');
 expect(await v("select count(*)::int from automation_queue where current_node_id=$1 and status='pending'",[NEXT])).toBe(0);
});
it('legacy Meta does not reuse a physical reply when a canonical event is attached later',async()=>{
 await configureSecondWait('meta');await legacySendProof();await legacyInbound();await beginLegacy();
 const at=await v('select created_at::text from whatsapp_messages where id=$1',[REPLY]);
 await q("INSERT INTO automation_trigger_events(id,company_id,entity_id,entity_type,trigger_event,processed,payload,created_at)VALUES($1,$2,$3,'contact','company_whatsapp_meta_message_received',true,$4,$5)",[EVENT,C,CONTACT,JSON.stringify({provider:'meta',message_id:REPLY}),at]);
 await q("UPDATE automation_queue SET status='completed' WHERE id=$1",[QUEUE]);
 const source=(await q("select * from automation_queue where current_node_id=$1 and status='pending'",[NEXT]))[0];await q("UPDATE automation_queue SET status='processing' WHERE id=$1",[source.id]);
 expect((await beginLegacy(source.id)).outcomes[0].resolved).toBe(false);
 const wait=(await q("select id from automation_queue where context_json->>'whatsapp_wait_source_id'=$1",[source.id]))[0];
 await legacyInbound(id(930),'10000000000001','0 seconds');
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,wait.id])).branch).toBe('event');
});
it('legacy Meta rejects a receipt from a different connected configuration or private source',async()=>{
 await legacySendProof();await q("UPDATE messaging_whatsapp_config SET phone_number_id='10000000000002' WHERE company_id=$1",[C]);
 await expect(beginLegacy()).rejects.toThrow('Original send proof unavailable');
 await q("UPDATE messaging_whatsapp_config SET phone_number_id='10000000000001' WHERE company_id=$1",[C]);
 await legacyInbound();await q('UPDATE whatsapp_messages SET commercial_unresolved=true WHERE id=$1',[REPLY]);
 expect((await beginLegacy()).outcomes[0].resolved).toBe(false);
});

it.each(['openwa','meta'])('a terminal %s wait without outgoing edges resolves exactly once on timeout',async provider=>{
 await actor(ADMIN);await q('DELETE FROM automation_connections WHERE flow_id=$1',[FLOW]);await owner();
 const result=await begin(provider);expect(result.registered).toBe(true);
 const pending=await waits();expect(pending).toHaveLength(1);const w=pending[0];expect(w.context_json.terminal_wait).toBe(true);
 await q("UPDATE automation_queue SET status='completed' WHERE id=$1",[QUEUE]);
 await expireWait(w.id);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,true)',[C,w.id])).branch).toBe('timeout');
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,true)',[C,w.id])).resolved).toBe(false);
 expect(await v('select status from automation_enrollments where id=$1',[ENROLL])).toBe('completed');
 expect(await v("select count(*)::int from automation_queue where enrollment_id=$1 and status IN('pending','processing','waiting')",[ENROLL])).toBe(0);
});
it.each(['openwa','meta'])('a terminal %s wait without outgoing edges completes on a reply without enqueuing a successor',async provider=>{
 await actor(ADMIN);await q('DELETE FROM automation_connections WHERE flow_id=$1',[FLOW]);await owner();
 expect((await begin(provider)).registered).toBe(true);const w=(await waits())[0];
 await q("UPDATE automation_queue SET status='completed' WHERE id=$1",[QUEUE]);await message(provider);
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,false)',[C,w.id])).branch).toBe('event');
 expect((await v('select commercial_automation_whatsapp_wait($1,$2,true)',[C,w.id])).resolved).toBe(false);
 expect(await v('select status from automation_enrollments where id=$1',[ENROLL])).toBe('completed');
 expect(await v("select count(*)::int from automation_queue where enrollment_id=$1 and status IN('pending','processing','waiting')",[ENROLL])).toBe(0);
});

it.each([true,false])('paused enrollments and draft flows do not starve live wait candidates, timeout=%s',async timeout=>{
 await begin();const active=(await waits())[0];await expireWait(active.id);
 const draftFlow=id(960);
 await q("INSERT INTO automation_flows(id,company_id,name,created_by,status)VALUES($1,$2,'Frozen flow',$3,'draft')",[draftFlow,C,ADMIN]);
 for(const frozen of ['paused','draft']) {
  const flow=frozen==='draft'?draftFlow:FLOW;
  await q("INSERT INTO automation_enrollments(id,company_id,flow_id,entity_id,entity_type,status)SELECT gen_random_uuid(),$1,$2,$3,'contact',$4 FROM generate_series(1,110)",[C,flow,CONTACT,frozen==='paused'?'paused':'waiting']);
  await q("INSERT INTO automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,execute_at,updated_at,context_json)SELECT $1,$2,e.id,$3,$4,'contact','waiting',now()-interval '1 day','2000-01-01Z',$5 FROM automation_enrollments e WHERE e.company_id=$1 AND e.flow_id=$2 AND e.id<>$6 AND e.status=$7",[C,flow,WAIT,CONTACT,JSON.stringify(active.context_json),ENROLL,frozen==='paused'?'paused':'waiting']);
 }
 const candidates=await q('SELECT * FROM commercial_automation_wait_candidates($1,100)',[timeout]);
 expect(candidates.map((r:any)=>r.id)).toEqual([active.id]);
 expect(await v("SELECT count(*)::int FROM automation_queue WHERE status='waiting' AND updated_at='2000-01-01Z'")).toBe(220);
 const oldBatch=await q("SELECT id FROM automation_queue WHERE status='waiting' ORDER BY updated_at,id LIMIT 100");expect(oldBatch.some((r:any)=>r.id===active.id)).toBe(false);
});
it.each(['anon','authenticated'])('wait candidate selection is private from %s',async role=>{
 await owner();await db.exec('SET ROLE '+role);
 await expect(q('SELECT * FROM commercial_automation_wait_candidates(false,100)')).rejects.toThrow('permission denied');
});

it('pages every matching generic wait after excluding unrelated and paused rows, without changing frozen work',async()=>{
 const paused=id(3900),legacy=id(3901);
 await q("INSERT INTO automation_enrollments(id,company_id,flow_id,entity_id,entity_type,status)VALUES($1,$2,$3,$4,'contact','paused')",[paused,C,FLOW,CONTACT]);
 for(const [enrollment,event,count]of [[paused,'contact_updated',110],[ENROLL,'other_event',110],[ENROLL,'contact_updated',125]] as const) {
  await q("INSERT INTO automation_queue(company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)SELECT $1,$2,$3,$4,$5,'contact','waiting',jsonb_build_object('waiting_for',$6::text) FROM generate_series(1,$7::int)",[C,FLOW,enrollment,WAIT,CONTACT,event,count]);
 }
 await q("INSERT INTO automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES($1,$2,$3,$4,$5,$6,'contact','waiting','{\"waiting_for\":\"\",\"await_event\":\"contact_updated\"}')",[legacy,C,FLOW,ENROLL,WAIT,CONTACT]);
 const collected:string[]=[];let after:string|null=null;
 for(;;){
  const rows=await q('SELECT * FROM commercial_automation_event_wait_candidates($1,$2,$3,$4,100)',[C,CONTACT,'contact_updated',after]);
  collected.push(...rows.map((r:any)=>r.id));if(rows.length<100)break;after=rows.at(-1).id;
 }
 expect(collected).toHaveLength(126);expect(new Set(collected).size).toBe(126);expect(collected).toContain(legacy);
 expect(await v("SELECT count(*)::int FROM automation_queue WHERE enrollment_id=$1 AND status='waiting'",[paused])).toBe(110);
 expect((await q('SELECT * FROM commercial_automation_event_wait_candidates($1,$2,$3,NULL,100)',[id(99999),CONTACT,'contact_updated']))).toEqual([]);
 expect((await q('SELECT * FROM commercial_automation_event_wait_candidates($1,$2,$3,NULL,100)',[C,'unrelated-text-identity','contact_updated']))).toEqual([]);
 expect((await q('SELECT * FROM commercial_automation_event_wait_candidates($1,$2,$3,NULL,100)',[C,CONTACT,'different_event']))).toEqual([]);
});

it.each(['anon','authenticated'])('generic event wait selection is private from %s',async role=>{
 await owner();await db.exec('SET ROLE '+role);
 await expect(q('SELECT * FROM commercial_automation_event_wait_candidates($1,$2,$3,NULL,100)',[C,CONTACT,'contact_updated'])).rejects.toThrow('permission denied');
});
