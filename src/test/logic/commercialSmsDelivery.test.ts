import vm from 'node:vm';
import ts from 'typescript';
import {webcrypto} from 'node:crypto';
import {assertSmsSend,assertSmsStatus,SmsActionDenied,SmsAuthorizationUnavailable} from '../../../supabase/functions/_shared/authorizationSms';
import {runCommercialSmsOperation,commercialSmsBodyHash,CommercialSmsProviderRejected} from '../../../supabase/functions/_shared/commercialSmsDelivery';
import {assertCommercialMessageSend,commercialMessageColumns,commercialManualMessageColumns,CommercialMessageDenied} from '../../../supabase/functions/_shared/commercialMessaging';
import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any,nativeFactory:(()=>Promise<any>)|undefined;
const id=(n:number)=>`20000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),ADMIN=id(2),USER=id(3),EXCLUDED=id(4),PIPE=id(5),LEGACY=id(6),CONTACT=id(7),OPP=id(8),_CAL=id(9),FLOW=id(10),PUBLICFLOW=id(11),QUEUE=id(12),_EVENT=id(13),SITE=id(14),STAGE=id(15);
const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-email-scope.sql','src/test/fixtures/commercial-resource-automation-fields.sql','supabase/migrations/20271111000028_automation_assign_round_robin_state.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123600_commercial_automation_data_scope.sql','src/test/fixtures/commercial-workflow-transitions.sql','supabase/migrations/20290801123900_commercial_workflow_transitions.sql','supabase/migrations/20290801124100_commercial_flow_execution_actor.sql','supabase/migrations/20290801124200_commercial_email_scope.sql','src/test/fixtures/commercial-email-delivery.sql','supabase/migrations/20290801124500_commercial_email_delivery_idempotency.sql','supabase/migrations/20290801124700_commercial_sms_delivery_idempotency.sql','supabase/migrations/20290802130200_commercial_automation_regression_fixes.sql'];
const q=async(sql:string,args:unknown[]=[])=>{try{return (await db.query(sql,args)).rows;}catch(e){console.error((e as any).where);throw e;}};
const v=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args))[0])[0] as any;
const actor=async(who:string)=>db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${who}',false);SET ROLE authenticated`);
const owner=()=>db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_email_delivery_'+Date.now()+'_'+Math.floor(Math.random()*100000);await admin.query('CREATE DATABASE '+name);
  nativeFactory=async()=>{const c=new pg.Client({...options,database:name});await c.connect();return c};const client=await nativeFactory();
  db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const f of files)await db.exec(readFileSync(f,'utf8'));await db.exec("CREATE TABLE ai_agent_phone_numbers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,provider text,phone_number text);GRANT ALL ON ai_agent_phone_numbers TO service_role;ALTER TABLE sms_logs ADD COLUMN automation_id uuid");
},60000);
afterAll(async()=>{await db?.close()});
beforeEach(async()=>{
 await owner();await db.exec('TRUNCATE private.commercial_sms_operations,private.commercial_sms_reconciliation_audit,ai_agent_phone_numbers');await db.exec(`TRUNCATE companies,marketing_pipelines,marketing_pipeline_stages,marketing_contacts,marketing_opportunities,marketing_calendars,marketing_calendar_availability,appointments,sedi CASCADE;TRUNCATE sms_logs,sms_messages,automation_flows,automation_nodes,automation_connections,automation_enrollments,automation_queue,automation_trigger_events,email_inbox,email_delivery_log,whatsapp_messages,company_openwa_jobs,company_openwa_messages,quotes,orders,tasks,invoices,profiles,user_roles,staff_permissions,company_feature_overrides CASCADE;
 INSERT INTO companies(id)VALUES('${C}');INSERT INTO profiles(id,company_id)VALUES('${ADMIN}','${C}'),('${USER}','${C}'),('${EXCLUDED}','${C}');INSERT INTO user_roles(user_id,role)VALUES('${ADMIN}','company_admin'),('${USER}','company_staff'),('${EXCLUDED}','company_staff');INSERT INTO staff_permissions(user_id,company_id)VALUES('${USER}','${C}'),('${EXCLUDED}','${C}');
 INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES('${C}','crm_advanced_access',true),('${C}','crm_self_booking',true),('${C}','crm_public_calendars',true);
 INSERT INTO marketing_pipelines(id,company_id,name)VALUES('${PIPE}','${C}','Reserved'),('${LEGACY}','${C}','Public');INSERT INTO marketing_pipeline_stages(id,company_id,pipeline_id,name)VALUES('${STAGE}','${C}','${PIPE}','New');
 INSERT INTO marketing_contacts(id,company_id,assigned_to,first_name,email,last_activity_at)VALUES('${CONTACT}','${C}','${EXCLUDED}','Shared','shared@example.invalid','2000-01-01Z');
 INSERT INTO marketing_opportunities(id,company_id,contact_id,pipeline_id,value,assigned_to)VALUES('${OPP}','${C}','${CONTACT}','${PIPE}',900,'${USER}');
 INSERT INTO sedi(id,company_id)VALUES('${SITE}','${C}');
 INSERT INTO automation_flows(id,company_id,name,created_by,config_json)VALUES('${FLOW}','${C}','Reserved flow','${ADMIN}','{"commercial_scope":{"pipeline_ids":["${PIPE}"],"include_public":false}}'),('${PUBLICFLOW}','${C}','Public flow','${EXCLUDED}','{}');
 `);
 await actor(ADMIN);await v("SELECT commercial_save_resource_access($1,'pipeline',$2,$3)",[C,PIPE,JSON.stringify({mode:'users',grants:[{subject_type:'user',subject_id:USER,effect:'allow',actions:['view','view_opportunities','create','edit','move','assign','manage_automations']} ]})]);
 await actor(ADMIN);await q('UPDATE automation_flows SET commercial_actor_id=$1 WHERE id=$2',[ADMIN,FLOW]);await actor(EXCLUDED);await q('UPDATE automation_flows SET commercial_actor_id=$1 WHERE id=$2',[EXCLUDED,PUBLICFLOW]); await owner();await db.exec('TRUNCATE email_outbox,email_threads,email_oauth_connections,email_logs CASCADE');await q("UPDATE marketing_contacts SET phone='393331234567',telefono_normalized='393331234567' WHERE id=$1",[CONTACT]);
 await q('INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,\'contact\',$4,\'pending\',$5)',[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
});




const PHONE='393331234567',FROM='+390212345678';
async function inspect(sql:string,args:unknown[]=[]){const role=await v("select current_setting('role')");await db.exec('RESET ROLE');try{return await q(sql,args)}finally{if(role!=='none')await db.exec('SET ROLE '+role)}}
const inspectValue=async(sql:string,args:unknown[]=[])=>Object.values((await inspect(sql,args))[0])[0] as unknown;

const proof=()=>v('select commercial_automation_render_fence($1,$2)',[C,QUEUE]);
const claim=(f:unknown,hash='a'.repeat(64),to=PHONE)=>v('select commercial_sms_claim($1,$2,$3,$4,$5)',[C,QUEUE,JSON.stringify(f),to,hash]);
function sdk(afterRpc?:(name:string)=>Promise<void>){
 return {
  rpc:async(name:string,args:Record<string,unknown>={})=>{
   const mapping:Record<string,string[]>={commercial_automation_render_fence:['p_company_id','p_queue_id'],commercial_message_send_context:['p_company_id','p_channel','p_queue_id','p_reply_to_id','p_contact_id','p_to','p_actor_id'],commercial_sms_claim:['p_company_id','p_queue_id','p_render_fence','p_to','p_body_hash'],commercial_sms_prepare_log:['p_company_id','p_operation_id','p_token','p_provider_body'],commercial_sms_preflight:['p_company_id','p_operation_id','p_token','p_render_fence','p_to','p_body_hash'],commercial_sms_finish:['p_company_id','p_operation_id','p_token','p_outcome','p_provider_id','p_error']};const fields=mapping[name];if(!fields)throw new Error('Unreviewed SMS RPC: '+name);
   try{const data=await v(`select ${name}(${fields.map((_,i)=>'$'+(i+1)).join(',')})`,fields.map(k=>args[k]??null));await afterRpc?.(name);return{data,error:null as unknown}}catch(e){return{data:null,error:{message:(e as Error).message,code:(e as {code?:string}).code}}}
  },
  from:(table:string)=>{
   if(!['telnyx_settings','ai_agent_phone_numbers','sms_logs'].includes(table))throw new Error('Unreviewed SMS table: '+table);
   const filters:Array<[string,unknown]>=[];let inserted:Record<string,unknown>|null=null;
   const run=async()=>{if(table==='telnyx_settings')return{data:null,error:null as unknown};const args:unknown[]=[];let sql='select * from '+table;
    if(inserted){const entries=Object.entries(inserted);sql='insert into '+table+'('+entries.map(([key])=>key).join(',')+')values('+entries.map(([,value])=>{args.push(value);return'$'+args.length}).join(',')+') returning *'}
    else if(filters.length)sql+=' where '+filters.map(([key,value])=>{args.push(value);return key+'=$'+args.length}).join(' and ');
    try{return{data:(await q(sql,args))[0]??null,error:null as unknown}}catch(e){return{data:null,error:{message:(e as Error).message}}}
   };const builder={select:(_fields?:string)=>builder,eq:(key:string,value:unknown)=>{filters.push([key,value]);return builder},limit:(_n:number)=>builder,maybeSingle:run,insert:(value:Record<string,unknown>)=>{inserted=value;return builder},then:(resolve:(value:unknown)=>unknown,reject:(error:unknown)=>unknown)=>run().then(resolve,reject)};return builder;
  },
 };
}
function handler(raw:ReturnType<typeof sdk>,send:(url:string,options:RequestInit)=>Promise<Response>){
 const source=readFileSync('supabase/functions/telnyx-proxy/index.ts','utf8'),ast=ts.createSourceFile('edge.ts',source,ts.ScriptTarget.Latest,true),filtered=ts.factory.updateSourceFile(ast,ast.statements.filter(n=>!ts.isImportDeclaration(n)));const code=ts.transpileModule(ts.createPrinter().printFile(filtered),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;let fn:(req:Request)=>Promise<Response>;
 const env:Record<string,string>={SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fake-service-key',INTERNAL_CRON_SECRET:'fake-cron-key',TELNYX_API_KEY:'fake-provider-key'};
 vm.runInNewContext(code,{AbortController,setTimeout,clearTimeout,Request,Response,Error,TextEncoder,TextDecoder,crypto:webcrypto,JSON,String,Number,Boolean,Math,URLSearchParams,console:{error(){}},Deno:{env:{get:(key:string)=>env[key]}},createClient:()=>raw,getCorsHeaders:()=>({}),getEncryptionKey:()=>new Uint8Array(32),getCompanyBillingConfig:async()=>({isEnabled:true}),assertSmsSend,assertSmsStatus,SmsActionDenied,SmsAuthorizationUnavailable,assertCommercialMessageSend,commercialMessageColumns,commercialManualMessageColumns,CommercialMessageDenied,runCommercialSmsOperation,commercialSmsBodyHash,CommercialSmsProviderRejected,serveConMetriche:(_name:string,h:(req:Request)=>Promise<Response>)=>{fn=h},fetch:send});return fn!;
}
async function invoke(fn:(req:Request)=>Promise<Response>,override:Record<string,unknown>={}){
 const body={action:'send_sms',company_id:C,commercialQueueId:QUEUE,commercialRenderFence:await proof(),payload:{to:PHONE,from:FROM,body:'Private source message',contact_id:CONTACT},...override};return fn(new Request('https://fixture.invalid/functions/v1/telnyx-proxy',{method:'POST',headers:{'x-cron-secret':'fake-cron-key'},body:JSON.stringify(body)}));
}
async function sender(){await q("INSERT INTO ai_agent_phone_numbers(company_id,provider,phone_number)VALUES($1,'telnyx',$2)",[C,FROM]);await db.exec('SET ROLE service_role')}
it('actual Telnyx handler makes one POST and one CRM log for two retries of an accepted advanced source',async()=>{
 await sender();let posts=0;const fn=handler(sdk(),async(url)=>{expect(url).toBe('https://api.telnyx.com/v2/messages');posts++;return new Response('{"data":{"id":"provider-one"}}',{status:200})});const first=await invoke(fn);expect(first.status).toBe(200);expect(await first.json()).toMatchObject({success:true,message_id:'provider-one'});const duplicate=await invoke(fn);expect(await duplicate.json()).toMatchObject({already_sent:true,message_id:'provider-one'});expect(posts).toBe(1);expect(await v('select count(*)::int from sms_logs')).toBe(1);expect(await inspectValue('select count(*)::int from private.commercial_sms_operations')).toBe(1);expect(JSON.stringify(await inspect('select * from private.commercial_sms_operations'))).not.toContain('Private source message');
});
it('an ambiguous accepted Telnyx POST is held without a second POST and requires audited reconciliation',async()=>{
 await sender();let posts=0;const fn=handler(sdk(),async()=>{posts++;throw new Error('network response lost after provider acceptance')});expect((await (await invoke(fn)).json()).commercial_delivery_unknown).toBe(true);expect((await (await invoke(fn)).json()).commercial_delivery_unknown).toBe(true);expect(posts).toBe(1);const row=(await inspect('select * from private.commercial_sms_operations'))[0];await actor(USER);await expect(v('select commercial_reconcile_sms($1,$2,$3,$4)',[C,row.id,'sent','Verified provider outcome manually'])).rejects.toThrow(/administrator/);await expect(q("UPDATE private.commercial_sms_operations SET status='failed' WHERE id=$1",[row.id])).rejects.toThrow();await actor(ADMIN);expect((await v('select commercial_reconcile_sms($1,$2,$3,$4)',[C,row.id,'sent','Verified provider accepted this exact message'])).status).toBe('sent');await owner();expect(await v('select count(*)::int from private.commercial_sms_reconciliation_audit')).toBe(1);await db.exec('SET ROLE service_role');expect((await (await invoke(fn)).json()).already_sent).toBe(true);expect(posts).toBe(1);
});
it.each([400,409,425,503])('HTTP %s uses the same operation and retries only a definite Telnyx rejection',async(status)=>{
 await sender();let posts=0;const fn=handler(sdk(),async()=>{posts++;return new Response('{"errors":[{"detail":"invalid_token"}]}',{status})});expect((await (await invoke(fn)).json()).commercial_delivery_unknown).toBe(status!==400);await invoke(fn);expect(posts).toBe(status===400?2:1);expect(await inspectValue('select count(*)::int from private.commercial_sms_operations')).toBe(1);
});
it('binds every explicit sender number to the actual company before claiming or calling Telnyx',async()=>{
 await sender();await q("INSERT INTO ai_agent_phone_numbers(company_id,provider,phone_number)VALUES($1,'telnyx','+390299999999')",[id(999)]);let posts=0;const fn=handler(sdk(),async()=>{posts++;return new Response('{}')});const response=await invoke(fn,{payload:{to:PHONE,from:'+390299999999',body:'Wrong tenant',contact_id:CONTACT}});expect(response.status).toBe(403);expect(posts).toBe(0);expect(await inspectValue('select count(*)::int from private.commercial_sms_operations')).toBe(0);
});
it('revocation after claim is checked again before the provider, while a later source-bound receipt can still finish',async()=>{
 await sender();let posts=0,revoked=false;const fn=handler(sdk(async(name)=>{if(name==='commercial_sms_claim'&&!revoked){revoked=true;await q('UPDATE profiles SET is_blocked=true WHERE id=$1',[ADMIN])}}),async()=>{posts++;return new Response('{"data":{"id":"never"}}')});expect((await invoke(fn)).status).not.toBe(200);expect(posts).toBe(0);expect((await inspect('select status from private.commercial_sms_operations'))[0].status).toBe('failed');
});
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1')('two concurrent native claims give exactly one sending token',async()=>{
 const captured=await proof(),clients=await Promise.all([nativeFactory!(),nativeFactory!()]);try{for(const c of clients)await c.query('SET ROLE service_role');const results=await Promise.all(clients.map(c=>c.query('select commercial_sms_claim($1,$2,$3,$4,$5)receipt',[C,QUEUE,JSON.stringify(captured),PHONE,'a'.repeat(64)])));expect(results.map(r=>r.rows[0].receipt.claim_token).filter(Boolean)).toHaveLength(1);expect(await inspectValue('select count(*)::int from private.commercial_sms_operations')).toBe(1);}finally{for(const c of clients)await c.end();}
});
it('uncertain or crashed processing is visible to an actual admin; reconciliation never resumes its enrollment or bypasses a revoked proof',async()=>{
 const f=await proof(),claimed=await claim(f),enrollment=id(330);await q("INSERT INTO automation_enrollments(id,company_id,flow_id,entity_type,entity_id,status)VALUES($1,$2,$3,'contact',$4,'active')",[enrollment,C,FLOW,CONTACT]);await q('UPDATE automation_queue SET enrollment_id=$1 WHERE id=$2',[enrollment,QUEUE]);await v("select commercial_sms_finish($1,$2,$3,'unknown',NULL,'timeout')",[C,claimed.operation_id,claimed.claim_token]);expect(await v('select status from automation_enrollments where id=$1',[enrollment])).toBe('paused');await actor(ADMIN);expect((await v('select commercial_sms_uncertain($1)',[C]))[0].id).toBe(claimed.operation_id);await v('select commercial_reconcile_sms($1,$2,$3,$4)',[C,claimed.operation_id,'not_sent','Verified absent from provider delivery records']);await owner();expect(await v('select status from automation_enrollments where id=$1',[enrollment])).toBe('paused');await expect(claim(f)).rejects.toThrow(/enrollment is paused/);await q('UPDATE profiles SET is_blocked=true WHERE id=$1',[ADMIN]);await expect(claim(f)).rejects.toThrow();
});
it('a late callback is token-bound, tenant-bound and records only delivery after source access is revoked',async()=>{
 const f=await proof(),providerBody={from:FROM,to:PHONE,text:'Fixture SMS',type:'SMS'},hash=await commercialSmsBodyHash(providerBody),op=await claim(f,hash);await v('select commercial_sms_prepare_log($1,$2,$3,$4)',[C,op.operation_id,op.claim_token,JSON.stringify(providerBody)]);await q('UPDATE profiles SET is_blocked=true WHERE id=$1',[ADMIN]);await expect(v("select commercial_sms_finish($1,$2,$3,'sent','provider-one')",[id(999),op.operation_id,op.claim_token])).rejects.toThrow();await expect(v("select commercial_sms_finish($1,$2,$3,'sent','provider-one')",[C,op.operation_id,id(999)])).rejects.toThrow();const done=await v("select commercial_sms_finish($1,$2,$3,'sent','provider-one')",[C,op.operation_id,op.claim_token]);expect(done.status).toBe('sent');await expect(v("select commercial_sms_finish($1,$2,$3,'sent','provider-one')",[C,op.operation_id,id(999)])).rejects.toThrow();expect((await q('select body_hash,recipient from private.commercial_sms_operations'))[0]).toEqual({body_hash:hash,recipient:PHONE});
});
it('stale processing appears for review but can never be automatically reclaimed',async()=>{
 const f=await proof(),op=await claim(f);await q("UPDATE private.commercial_sms_operations SET updated_at=now()-interval '16 minutes' WHERE id=$1",[op.operation_id]);const retry=await claim(f);expect(retry.claim_token).toBeNull();await actor(ADMIN);expect((await v('select commercial_sms_uncertain($1)',[C]))[0].id).toBe(op.operation_id);
});
it('keeps unconfigured automation sends on the old path and adopts a prior known receipt when access becomes advanced',async()=>{
 await sender();await q('DELETE FROM commercial_resource_policies WHERE company_id=$1',[C]);await q("UPDATE automation_flows SET config_json='{}' WHERE id=$1",[FLOW]);await q("UPDATE automation_queue SET context_json='{}' WHERE id=$1",[QUEUE]);let posts=0;const fn=handler(sdk(),async()=>{posts++;return new Response('{"data":{"id":"legacy-provider"}}')});expect((await invoke(fn)).status).toBe(200);expect(await inspectValue('select count(*)::int from private.commercial_sms_operations')).toBe(0);await actor(ADMIN);await v("select commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\",\"grants\":[]}')",[C,PIPE]);await owner();await db.exec('SET ROLE service_role');expect((await (await invoke(fn)).json()).already_sent).toBe(true);expect(posts).toBe(1);expect(await v('select count(*)::int from sms_logs')).toBe(1);expect((await inspect('select adopted_legacy from private.commercial_sms_operations'))[0].adopted_legacy).toBe(true);
});

it('rechecks sender ownership after a claim and before the Telnyx POST',async()=>{
 await sender();let posts=0;const fn=handler(sdk(async(name)=>{if(name==='commercial_sms_claim')await q('UPDATE ai_agent_phone_numbers SET company_id=$1 WHERE company_id=$2',[id(999),C])}),async()=>{posts++;return new Response('{"data":{"id":"never"}}')});expect((await invoke(fn)).status).toBe(403);expect(posts).toBe(0);expect((await inspect('select status from private.commercial_sms_operations'))[0].status).toBe('failed');
});
it('two overlapping actual HTTP handler requests produce one provider POST while its response is pending',async()=>{
 await sender();let posts=0,release!:()=>void,entered!:()=>void;const pending=new Promise<void>(resolve=>{release=resolve}),started=new Promise<void>(resolve=>{entered=resolve});const fn=handler(sdk(),async()=>{posts++;entered();await pending;return new Response('{"data":{"id":"concurrent-provider"}}')});const first=invoke(fn);await started;const competing=await invoke(fn);expect((await competing.json()).commercial_delivery_unknown).toBe(true);expect(posts).toBe(1);release();expect((await first).status).toBe(200);expect(await v('select count(*)::int from sms_logs')).toBe(1);
});

// Regression: conversation persistence is a precondition for an actual POST.
it('never posts when the original conversation cannot be persisted',async()=>{
 await sender();await owner();await db.exec("CREATE FUNCTION public.fixture_reject_sms_log() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'fixture log unavailable';END$$;CREATE TRIGGER fixture_reject_sms_log BEFORE INSERT ON sms_logs FOR EACH ROW EXECUTE FUNCTION public.fixture_reject_sms_log()");
 await db.exec('SET ROLE service_role');let posts=0;try{const fn=handler(sdk(),async()=>{posts++;return new Response('{"data":{"id":"never"}}')});expect((await invoke(fn)).status).not.toBe(200);expect(posts).toBe(0);expect(await inspectValue('select count(*)::int from sms_logs')).toBe(0);expect((await inspect('select status from private.commercial_sms_operations'))[0].status).toBe('failed');}finally{await owner();await db.exec('DROP TRIGGER fixture_reject_sms_log ON sms_logs;DROP FUNCTION public.fixture_reject_sms_log()')}
});
it('persists original bytes before POST and finalizes that conversation after provider acceptance and actor revocation',async()=>{
 await sender();let posts=0;const fn=handler(sdk(),async()=>{posts++;const log=(await inspect('select body,status,telnyx_message_id from sms_logs'))[0];expect(log).toEqual({body:'Private source message',status:'queued',telnyx_message_id:null});await q('UPDATE profiles SET is_blocked=true WHERE id=$1',[ADMIN]);return new Response('{"data":{"id":"accepted-after-revocation"}}')});expect((await invoke(fn)).status).toBe(200);expect(posts).toBe(1);expect((await inspect('select body,status,telnyx_message_id from sms_logs'))[0]).toEqual({body:'Private source message',status:'sent',telnyx_message_id:'accepted-after-revocation'});
});
it('an accepted replay with a different rendered body cannot rewrite the original conversation',async()=>{
 await sender();let posts=0;const fn=handler(sdk(),async()=>{posts++;return new Response('{"data":{"id":"accepted-original"}}')});expect((await invoke(fn)).status).toBe(200);const again=await invoke(fn,{payload:{to:PHONE,from:FROM,body:'Rerender must not replace original',contact_id:CONTACT}});expect((await again.json()).already_sent).toBe(true);expect(posts).toBe(1);expect((await inspect('select body,status,telnyx_message_id from sms_logs'))).toEqual([{body:'Private source message',status:'sent',telnyx_message_id:'accepted-original'}]);
});
it('a failed completion transaction keeps the original conversation and holds the operation without resending',async()=>{
 await sender();let posts=0;const fn=handler(sdk(),async()=>{posts++;await owner();await db.exec("CREATE FUNCTION public.fixture_reject_sms_receipt() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.status='sent' THEN RAISE EXCEPTION 'fixture receipt unavailable';END IF;RETURN NEW;END$$;CREATE TRIGGER fixture_reject_sms_receipt BEFORE UPDATE ON sms_logs FOR EACH ROW EXECUTE FUNCTION public.fixture_reject_sms_receipt()");await db.exec('SET ROLE service_role');return new Response('{"data":{"id":"accepted-before-db-failure"}}')});
 try{expect((await (await invoke(fn)).json()).commercial_delivery_unknown).toBe(true);expect((await inspect('select status from private.commercial_sms_operations'))[0].status).toBe('unknown');expect((await inspect('select body,status,telnyx_message_id from sms_logs'))[0]).toEqual({body:'Private source message',status:'unknown',telnyx_message_id:null});expect((await (await invoke(fn)).json()).commercial_delivery_unknown).toBe(true);expect(posts).toBe(1);}finally{await owner();await db.exec('DROP TRIGGER fixture_reject_sms_receipt ON sms_logs;DROP FUNCTION public.fixture_reject_sms_receipt()')}
});

it('requires the exact claim, original provider bytes, and source-bound log before a sending preflight',async()=>{
 const f=await proof(),payload={from:FROM,to:PHONE,text:'Original digest',type:'SMS'},hash=await commercialSmsBodyHash(payload),op=await claim(f,hash);
 expect(await v('select commercial_sms_preflight($1,$2,$3,$4,$5,$6)',[C,op.operation_id,op.claim_token,JSON.stringify(f),PHONE,hash])).toBe(false);
 for(const args of [[id(999),op.operation_id,op.claim_token,JSON.stringify(payload)],[C,op.operation_id,id(999),JSON.stringify(payload)],[C,op.operation_id,op.claim_token,JSON.stringify({...payload,text:'Altered bytes'})]])await expect(v('select commercial_sms_prepare_log($1,$2,$3,$4)',args)).rejects.toThrow();
 expect(await inspectValue('select count(*)::int from sms_logs')).toBe(0);
 expect(await v('select commercial_sms_prepare_log($1,$2,$3,$4)',[C,op.operation_id,op.claim_token,JSON.stringify(payload)])).toBe(true);
 expect(await v('select commercial_sms_preflight($1,$2,$3,$4,$5,$6)',[C,op.operation_id,op.claim_token,JSON.stringify(f),PHONE,hash])).toBe(true);
 await v('select commercial_sms_prepare_log($1,$2,$3,$4)',[C,op.operation_id,op.claim_token,JSON.stringify(payload)]);expect(await inspectValue('select count(*)::int from sms_logs')).toBe(1);
});
