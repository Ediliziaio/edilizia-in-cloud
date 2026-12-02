import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any,nativeFactory:(()=>Promise<any>)|undefined;
const id=(n:number)=>`20000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),ADMIN=id(2),USER=id(3),EXCLUDED=id(4),PIPE=id(5),LEGACY=id(6),CONTACT=id(7),OPP=id(8),CAL=id(9),FLOW=id(10),PUBLICFLOW=id(11),QUEUE=id(12),EVENT=id(13),SITE=id(14),STAGE=id(15);
const files=['src/test/fixtures/commercial-integration-database.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123700_commercial_conversion_scope.sql','supabase/migrations/20290801124000_commercial_scope_riga_appena_creata.sql'];
const q=async(sql:string,args:unknown[]=[] as any[])=> (await db.query(sql,args)).rows;
const v=async(sql:string,args:unknown[]=[] as any[])=>Object.values((await q(sql,args))[0])[0] as any;
const actor=async(who:string)=>db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${who}',false);SET ROLE authenticated`);
const owner=()=>db.exec('RESET ROLE');
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_workflow_'+Date.now();await admin.query('CREATE DATABASE '+name);
  nativeFactory=async()=>{const c=new pg.Client({...options,database:name});await c.connect();return c};const client=await nativeFactory();
  db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const f of files)await db.exec(readFileSync(f,'utf8'));
},60000);
afterAll(async()=>{await db?.close()});
beforeEach(async()=>{
 await owner();await db.exec(`TRUNCATE companies,marketing_pipelines,marketing_pipeline_stages,marketing_contacts,marketing_opportunities,marketing_calendars,marketing_calendar_availability,appointments,sedi CASCADE;TRUNCATE meta_crm_conversion_events,google_ads_offline_conversion_events,sms_logs,sms_messages,automation_flows,automation_nodes,automation_connections,automation_enrollments,automation_queue,automation_trigger_events,email_inbox,email_delivery_log,whatsapp_messages,company_openwa_jobs,company_openwa_messages,quotes,orders,tasks,invoices,profiles,user_roles,staff_permissions,company_feature_overrides CASCADE;
 INSERT INTO companies(id)VALUES('${C}');INSERT INTO profiles(id,company_id)VALUES('${ADMIN}','${C}'),('${USER}','${C}'),('${EXCLUDED}','${C}');INSERT INTO user_roles(user_id,role)VALUES('${ADMIN}','company_admin'),('${USER}','company_staff'),('${EXCLUDED}','company_staff');INSERT INTO staff_permissions(user_id,company_id)VALUES('${USER}','${C}'),('${EXCLUDED}','${C}');
 INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES('${C}','crm_advanced_access',true),('${C}','crm_self_booking',true),('${C}','crm_public_calendars',true);
 INSERT INTO marketing_pipelines(id,company_id,name)VALUES('${PIPE}','${C}','Reserved'),('${LEGACY}','${C}','Public');INSERT INTO marketing_pipeline_stages(id,company_id,pipeline_id,name)VALUES('${STAGE}','${C}','${PIPE}','New');
 INSERT INTO marketing_contacts(id,company_id,assigned_to,first_name,email,last_activity_at)VALUES('${CONTACT}','${C}','${EXCLUDED}','Shared','shared@example.invalid','2000-01-01Z');
 INSERT INTO marketing_opportunities(id,company_id,contact_id,pipeline_id,value,assigned_to)VALUES('${OPP}','${C}','${CONTACT}','${PIPE}',900,'${USER}');
 INSERT INTO sedi(id,company_id)VALUES('${SITE}','${C}');
 INSERT INTO automation_flows(id,company_id,name,created_by,config_json)VALUES('${FLOW}','${C}','Reserved flow','${ADMIN}','{"commercial_scope":{"pipeline_ids":["${PIPE}"],"include_public":false}}'),('${PUBLICFLOW}','${C}','Public flow','${EXCLUDED}','{}');
 `);
 await actor(ADMIN);await v("SELECT commercial_save_resource_access($1,'pipeline',$2,$3)",[C,PIPE,JSON.stringify({mode:'users',grants:[{subject_type:'user',subject_id:USER,effect:'allow',actions:['view','view_opportunities','create','edit','move','assign','manage_automations']} ]})]);
 await owner();
 await q('INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,\'contact\',$4,\'pending\',$5)',[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null as null,opportunity_id:OPP}})]);
});
it('private event enrolls only explicitly bound flows; public events preserve legacy flows',async()=>{
 const s=await v('SELECT commercial_event_scope($1,\'opportunity\',$2,\'{}\')',[C,OPP]);
 expect(s.valid).toBe(true);expect(await v('SELECT commercial_automation_candidates($1,$2,$3)',[C,[FLOW,PUBLICFLOW],JSON.stringify(s.scope)])).toEqual([FLOW]);
 expect(await v('SELECT commercial_automation_candidates($1,$2,NULL)',[C,[FLOW,PUBLICFLOW]])).toEqual([PUBLICFLOW]);
});
it('service execution is rechecked after revoking the flow author access',async()=>{
 expect((await v('SELECT commercial_automation_queue_guard($1,$2)',[C,QUEUE])).allowed).toBe(true);
 await q('UPDATE automation_flows SET created_by=$1 WHERE id=$2',[EXCLUDED,FLOW]);
 expect((await v('SELECT commercial_automation_queue_guard($1,$2)',[C,QUEUE])).allowed).toBe(false);
});
it('hides private flow node targets even if the flow itself has no resource policy',async()=>{
 await q('INSERT INTO automation_nodes(company_id,flow_id,config_json)VALUES($1,$2,$3)',[C,PUBLICFLOW,JSON.stringify({nested:{stage_id:STAGE}})]);
 await actor(EXCLUDED);expect(await v('SELECT commercial_flow_visible($1,$2)',[C,PUBLICFLOW])).toBe(false);
});
it('recipient ACL excludes original shared contact owner from reserved notifications',async()=>{
 expect(await v('SELECT commercial_automation_recipient_allowed($1,$2,$3)',[C,QUEUE,EXCLUDED])).toBe(false);
 expect(await v('SELECT commercial_automation_recipient_allowed($1,$2,$3)',[C,QUEUE,USER])).toBe(true);
});
it('rejects spoofed event source IDs and cross-contact opportunity links',async()=>{
 expect((await v('SELECT commercial_event_scope($1,\'contact\',$2,$3,$4)',[C,CONTACT,JSON.stringify({opportunity_id:OPP}),id(99)])).valid).toBe(false);
 await q('INSERT INTO marketing_contacts(id,company_id,first_name)VALUES($1,$2,\'Other\')',[id(98),C]);
 expect((await v('SELECT commercial_event_scope($1,\'contact\',$2,$3)',[C,id(98),JSON.stringify({opportunity_id:OPP})])).valid).toBe(false);
});
it('old service tools are denied for staff with advanced policies and remain available to verified admin',async()=>{
 expect(await v('SELECT commercial_service_surface_allowed($1,$2)',[C,EXCLUDED])).toBe(false);expect(await v('SELECT commercial_service_surface_allowed($1,$2)',[C,ADMIN])).toBe(true);
});
it('email reply routes are stable, separated from public contact routing, tenant checked and service-only',async()=>{
 const s={pipeline_id:PIPE,calendar_id:null as null,opportunity_id:OPP};const a=await v('SELECT commercial_reply_route($1,$2,$3)',[C,CONTACT,JSON.stringify(s)]);
 expect(await v('SELECT commercial_reply_route($1,$2,$3)',[C,CONTACT,JSON.stringify(s)])).toBe(a);
 expect((await v('SELECT commercial_resolve_reply_route($1)',[a])).scope).toEqual(s);
 await actor(EXCLUDED);await expect(q('SELECT commercial_resolve_reply_route($1)',[a])).rejects.toThrow(/permission denied/);
});
it('unthreaded shared-contact inbound is quarantined and cannot resume a public or private automation',async()=>{
 const message=id(30);await q('INSERT INTO company_openwa_messages(id,company_id,contact_id,direction,body)VALUES($1,$2,$3,\'inbound\',\'Private reply\')',[message,C,CONTACT]);
 expect(await v('SELECT commercial_unresolved FROM company_openwa_messages WHERE id=$1',[message])).toBe(true);
 await q('INSERT INTO automation_trigger_events(id,company_id,entity_type,entity_id,payload)VALUES($1,$2,\'contact\',$3,$4)',[EVENT,C,CONTACT,JSON.stringify({provider:'openwa',message_id:message})]);
 expect((await v('SELECT commercial_event_scope($1,\'contact\',$2,\'{}\',$3)',[C,CONTACT,EVENT])).valid).toBe(false);
 expect(await v('SELECT commercial_service_visible_ids($1,$2,\'company_openwa_messages\',$3)',[EXCLUDED,C,[message]])).toEqual([] as any[]);
 expect(await v('SELECT commercial_service_visible_ids($1,$2,\'company_openwa_messages\',$3)',[ADMIN,C,[message]])).toEqual([message]);
});
it('outbound queue messages inherit scope; a shared contact is not sufficient access',async()=>{
 const job=id(31),message=id(32);await q('INSERT INTO company_openwa_jobs(id,company_id,contact_id,source_queue_id,status)VALUES($1,$2,$3,$4,\'queued\')',[job,C,CONTACT,QUEUE]);
 await q('INSERT INTO company_openwa_messages(id,company_id,contact_id,request_id,direction,body)VALUES($1,$2,$3,$4,\'outbound\',\'Private text\')',[message,C,CONTACT,job]);
 expect(await v('SELECT commercial_pipeline_id FROM company_openwa_messages WHERE id=$1',[message])).toBe(PIPE);
 expect(await v('SELECT commercial_service_visible_ids($1,$2,\'company_openwa_messages\',$3)',[EXCLUDED,C,[message]])).toEqual([] as any[]);
});
it('stop-on-reply evidence excludes private activity from public enrollments',async()=>{
 const publicQueue=id(33),mail=id(34);await q('INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,\'contact\',$4,\'pending\',\'{"payload":{}}\')',[publicQueue,C,PUBLICFLOW,CONTACT]);
 await q('INSERT INTO email_inbox(id,company_id,matched_contact_id,commercial_pipeline_id,commercial_opportunity_id)VALUES($1,$2,$3,$4,$5)',[mail,C,CONTACT,PIPE,OPP]);
 expect(await v('SELECT commercial_automation_evidence($1,$2,\'email_inbox\',$3)',[C,publicQueue,[mail]])).toEqual([] as any[]);
 expect(await v('SELECT commercial_automation_evidence($1,$2,\'email_inbox\',$3)',[C,QUEUE,[mail]])).toEqual([mail]);
});
it('financial document rows cannot recover a hidden opportunity amount',async()=>{
 await q('INSERT INTO quotes(company_id,opportunity_id,total)VALUES($1,$2,900)',[C,OPP]);await actor(USER);
 expect(await v('SELECT count(*)::int FROM quotes')).toBe(0);
 await actor(ADMIN);expect(await v('SELECT count(*)::int FROM quotes')).toBe(1);
});
it('quote items inherit hidden parent protection through real legacy company policy',async()=>{
 const quote=id(41);await q('INSERT INTO quotes(id,company_id,opportunity_id,total)VALUES($1,$2,$3,900)',[quote,C,OPP]);
 await q('INSERT INTO quote_items(company_id,quote_id,name,unit_price)VALUES($1,$2,\'Private quotation item\',900)',[C,quote]);
 await actor(EXCLUDED);expect(await q('SELECT name,unit_price FROM quote_items')).toEqual([] as any[]);
 await actor(USER);expect(await q('SELECT name,unit_price FROM quote_items')).toEqual([] as any[]);
 await actor(ADMIN);expect((await q('SELECT name,unit_price FROM quote_items'))[0].name).toBe('Private quotation item');
});
it('private activities do not update a shared contact via the real historical statement trigger',async()=>{
 await q('INSERT INTO marketing_contact_activities(company_id,contact_id,commercial_opportunity_id,activity_type,created_by,created_at,description)VALUES($1,$2,$3,\'note_added\',$4,\'2026-12-01Z\',\'Private note\')',[C,CONTACT,OPP,ADMIN]);
 await actor(EXCLUDED);expect(await q('SELECT description FROM marketing_contact_activities')).toEqual([] as any[]);
 expect(new Date(await v('SELECT last_activity_at FROM marketing_contacts WHERE id=$1',[CONTACT])).toISOString()).toBe('2000-01-01T00:00:00.000Z');
});
it('automation record enrichment cannot read another commercial channel',async()=>{
 const other=id(42);await q('INSERT INTO marketing_opportunities(id,company_id,contact_id,pipeline_id,value)VALUES($1,$2,$3,$4,100)',[other,C,CONTACT,LEGACY]);
 expect(await v('SELECT commercial_automation_record($1,$2,\'opportunity\',$3)',[C,QUEUE,other])).toBeNull();
 expect((await v('SELECT commercial_automation_record($1,$2,\'opportunity\',$3)',[C,QUEUE,OPP])).id).toBe(OPP);
 await q('UPDATE automation_flows SET created_by=$1 WHERE id=$2',[USER,FLOW]);
 expect((await v('SELECT commercial_automation_record($1,$2,\'opportunity\',$3)',[C,QUEUE,OPP])).value).toBeNull();
});
it('admin classification validates sender and source, audits once and restarts only a scoped event',async()=>{
 const mail=id(51);await q('INSERT INTO email_inbox(id,company_id,matched_contact_id,from_email,raw_text)VALUES($1,$2,$3,\'shared@example.invalid\',\'Reserved reply\')',[mail,C,CONTACT]);
 await actor(EXCLUDED);await expect(v('SELECT commercial_unresolved_replies($1)',[C])).rejects.toThrow('Administrative');
 await actor(ADMIN);expect((await v('SELECT commercial_unresolved_replies($1)',[C])).some((r:any)=>r.id===mail)).toBe(true);
 const a=await v('SELECT commercial_classify_reply($1,\'email_inbox\',$2,$3)',[C,mail,OPP]);
 expect(a.classified).toBe(true);expect(await v('SELECT commercial_classify_reply($1,\'email_inbox\',$2,$3)',[C,mail,OPP])).toEqual(a);
 await owner();expect((await v('SELECT commercial_event_scope($1,\'contact\',$2,\'{}\',$3)',[C,CONTACT,a.event_id])).scope.opportunity_id).toBe(OPP);
 await actor(EXCLUDED);expect(await q('SELECT raw_text FROM email_inbox WHERE id=$1',[mail])).toEqual([] as any[]);
});
async function bookedForConversion(consent:boolean){
 await owner();await q('INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,\'crm_advanced_attribution\',true)',[C]);
 await q('UPDATE marketing_contacts SET source=\'facebook\',meta_campaign_id=\'old-public-campaign\' WHERE id=$1',[CONTACT]);
 await q(`INSERT INTO marketing_calendars(id,company_id,name,owner_id,created_by,booking_slug,booking_pipeline_id,booking_stage_id,booking_sede_id,booking_settings)VALUES($1,$2,'Reserved booking',$3,$3,'conversion-fixture',$4,$5,$6,$7)`,[CAL,C,ADMIN,PIPE,STAGE,SITE,JSON.stringify({version:1,published:true,external_busy_policy:'internal',attribution_enabled:true,privacy:{required:true,text:'Privacy',version:'1'}})]);
 await q("INSERT INTO marketing_calendar_availability(calendar_id,day_of_week,start_time,end_time) SELECT $1,d,'09:00','18:00' FROM generate_series(0,6)d",[CAL]);
 const date=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 const args=[CAL,'conversion-request-local-1','a'.repeat(64),date,'09:00',JSON.stringify({first_name:'Shared',email:'shared@example.invalid'}),JSON.stringify(consent?{consent:true,utm_source:'facebook',meta_campaign_id:'new-private-campaign',fbc:'new-private-click'}:{}),'c'.repeat(64)];
 const call=()=>v("SELECT commercial_create_booking($1,$2,$3,$4,$5,$6,'{\"accepted\":true,\"version\":\"1\"}','{}',$7,$8,'fixture-encrypted')",args);
 return{call,booking:await call()};
}
it('old public Meta attribution cannot provide consent for a new private booking',async()=>{
 const {booking}=await bookedForConversion(false);
 expect(await v('SELECT count(*)::int FROM meta_crm_conversion_events')).toBe(0); // The historical scheduling trigger cannot persist an unconsented private event.
 expect((await v('SELECT commercial_conversion_context($1,\'appointment\',$2)',[C,booking.id])).allowed).toBe(false);
});
it('private conversion reuses existing queues, preserves its own attribution and a stable browser/server event ID',async()=>{
 const {booking,call}=await bookedForConversion(true);expect((await call()).id).toBe(booking.id);
 const fence=await v('SELECT commercial_conversion_context($1,\'appointment\',$2)',[C,booking.id]);
 expect(fence).toMatchObject({allowed:true,scoped:true,event_id:`commercial-booking:${booking.id}:Schedule`,attribution:{meta_campaign_id:'new-private-campaign'}});
 expect(await v('SELECT count(*)::int FROM meta_crm_conversion_events')).toBe(1);
 expect(await v('SELECT event_id FROM meta_crm_conversion_events')).toBe(fence.event_id);
 expect(await v('SELECT meta_campaign_id FROM marketing_contacts WHERE id=$1',[CONTACT])).toBe('old-public-campaign');
 await actor(EXCLUDED);expect(await q('SELECT event_id FROM meta_crm_conversion_events')).toEqual([] as any[]);
});
it('a private binding hides flow configuration and linked callers even without a separate flow policy',async()=>{
 await q('INSERT INTO automation_nodes(company_id,flow_id,config_json)VALUES($1,$2,$3)',[C,PUBLICFLOW,JSON.stringify({flow_id:FLOW})]);
 await actor(EXCLUDED);expect(await v('SELECT commercial_flow_visible($1,$2)',[C,FLOW])).toBe(false);expect(await v('SELECT commercial_flow_visible($1,$2)',[C,PUBLICFLOW])).toBe(false);
});
