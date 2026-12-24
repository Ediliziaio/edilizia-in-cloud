import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any,nativeFactory:(()=>Promise<any>)|undefined;
const id=(n:number)=>`20000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),ADMIN=id(2),USER=id(3),EXCLUDED=id(4),PIPE=id(5),LEGACY=id(6),CONTACT=id(7),OPP=id(8),_CAL=id(9),FLOW=id(10),PUBLICFLOW=id(11),QUEUE=id(12),_EVENT=id(13),SITE=id(14),STAGE=id(15);
const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-email-scope.sql','src/test/fixtures/commercial-resource-automation-fields.sql','supabase/migrations/20271111000028_automation_assign_round_robin_state.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123600_commercial_automation_data_scope.sql','src/test/fixtures/commercial-workflow-transitions.sql','supabase/migrations/20290801123900_commercial_workflow_transitions.sql','src/test/fixtures/commercial-flow-actor-openwa.sql','supabase/migrations/20290801124100_commercial_flow_execution_actor.sql','supabase/migrations/20290801124200_commercial_email_scope.sql','src/test/fixtures/commercial-protected-contact-deletion.sql','supabase/migrations/20290801125000_commercial_protected_contact_deletion.sql','supabase/migrations/20290802130200_commercial_automation_regression_fixes.sql'];
const q=async(sql:string,args:unknown[]=[])=>{try{return (await db.query(sql,args)).rows;}catch(e){console.error((e as any).where);throw e;}};
const v=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args))[0])[0] as any;
const actor=async(who:string)=>db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${who}',false);SET ROLE authenticated`);
const owner=()=>db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_contact_deletion_'+Date.now()+'_'+Math.floor(Math.random()*100000);await admin.query('CREATE DATABASE '+name);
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





// Due sessioni vere insieme: serve un PostgreSQL vero (il lavoro «commercial» su GitHub lo prepara), PGlite ne ha una sola.
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('independent concurrent private child commit cannot be removed by an earlier shared-contact delete snapshot',async()=>{
 await owner();await q('DELETE FROM marketing_opportunities WHERE id=$1',[OPP]);
 const second=await nativeFactory!();
 try{
 await second.query('BEGIN');await second.query('INSERT INTO marketing_opportunities(id,company_id,contact_id,pipeline_id,value)VALUES($1,$2,$3,$4,900)',[OPP,C,CONTACT,PIPE]);
 await actor(EXCLUDED);await db.exec("SET statement_timeout='5s'");
 const deletion=removeLocal().then(()=>({ok:true,error:''}),e=>({ok:false,error:String(e)}));
 let blocked=false;
 for(let i=0;i<100;i++){const rows=(await second.query("SELECT count(*)::int n FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE 'DELETE FROM marketing_contacts%'")).rows;if(rows[0].n>0){blocked=true;break;}await new Promise(r=>setTimeout(r,10));}
 expect(blocked).toBe(true);await second.query('COMMIT');const result=await deletion;await owner();const remain=await v('select count(*)::int from marketing_opportunities where id=$1',[OPP]);console.log('CONCURRENT_PRIVATE_CHILD',JSON.stringify({result,remain}));expect(result.ok).toBe(false);expect(remain).toBe(1);
 }finally{await second.query('ROLLBACK');await second.end();}
},15000);
const removeLocal=()=>q('DELETE FROM marketing_contacts WHERE id=$1',[CONTACT]);
