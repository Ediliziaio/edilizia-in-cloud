import vm from 'node:vm';
import ts from 'typescript';
import {webcrypto} from 'node:crypto';
import {createCommercialScopedDatabase,commercialDatabaseMode} from '../../../supabase/functions/_shared/commercialScopedDatabase';
import {commercialRenderFence} from '../../../supabase/functions/_shared/commercialAutomation';
import {assertCommercialEmailContext,commercialEmailCopyColumns,CommercialEmailDenied} from '../../../supabase/functions/_shared/commercialEmailContext';
import {CommercialEmailRejected,commercialEmailDeliveryUnknown} from '../../../supabase/functions/_shared/commercialEmailDelivery';
import {assertEmailDelivery,EmailActionDenied,EmailAuthorizationUnavailable} from '../../../supabase/functions/_shared/authorizationEmail';
import {conFirma} from '../../../supabase/functions/_shared/firmaEmail';
import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any,nativeFactory:(()=>Promise<any>)|undefined;
const id=(n:number)=>`20000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),ADMIN=id(2),USER=id(3),EXCLUDED=id(4),PIPE=id(5),LEGACY=id(6),CONTACT=id(7),OPP=id(8),_CAL=id(9),FLOW=id(10),PUBLICFLOW=id(11),QUEUE=id(12),_EVENT=id(13),SITE=id(14),STAGE=id(15);
const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-email-scope.sql','src/test/fixtures/commercial-resource-automation-fields.sql','supabase/migrations/20271111000028_automation_assign_round_robin_state.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801123400_commercial_reporting_integrity.sql','supabase/migrations/20290801123500_commercial_messaging_scope.sql','supabase/migrations/20290801123600_commercial_automation_data_scope.sql','src/test/fixtures/commercial-workflow-transitions.sql','supabase/migrations/20290801123900_commercial_workflow_transitions.sql','supabase/migrations/20290801124100_commercial_flow_execution_actor.sql','supabase/migrations/20290801124200_commercial_email_scope.sql','src/test/fixtures/commercial-email-delivery.sql','supabase/migrations/20290801124500_commercial_email_delivery_idempotency.sql','supabase/migrations/20290802130200_commercial_automation_regression_fixes.sql'];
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
 for(const f of files)await db.exec(readFileSync(f,'utf8'));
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
 await actor(ADMIN);await q('UPDATE automation_flows SET commercial_actor_id=$1 WHERE id=$2',[ADMIN,FLOW]);await actor(EXCLUDED);await q('UPDATE automation_flows SET commercial_actor_id=$1 WHERE id=$2',[EXCLUDED,PUBLICFLOW]); await owner();await db.exec('TRUNCATE email_outbox,email_threads,email_oauth_connections,email_logs CASCADE');await q("UPDATE marketing_contacts SET phone='393331234567',telefono_normalized='393331234567' WHERE id=$1",[CONTACT]);
 await q('INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,\'contact\',$4,\'pending\',$5)',[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
});




const CONN=id(300);
function sdk(){
 const api={
  rpc:async(name:string,args:Record<string,unknown>={})=>{
   // This commercial-only fixture has inherited action permissions. Keep a
   // scoped persisted-row decision; the canonical permission chain separately
   // executes the real override resolver, revocation and mailbox policies.
   if(name==='authorization_email_delivery_check')return {data:await v('SELECT EXISTS(SELECT 1 FROM public.email_outbox WHERE company_id=$1 AND id=$2)',[args._company,args._outbox]),error:null as unknown};
   if(name==='email_oauth_get_decrypted_tokens')return {data:[{access_token:'fake-fixture-only',refresh_token:'fake-fixture-only',expires_at:new Date(Date.now()+86400000).toISOString(),provider:'gmail',email_address:'owner@example.invalid',company_id:C,scopes:[]}],error:null as unknown};
   if(name==='email_imap_get_credentials')return {data:[{smtp_host:'fixture.invalid',smtp_port:465,smtp_secure:true,imap_host:'fixture.invalid',imap_port:993,imap_secure:true,imap_username:'owner@example.invalid',email_address:'owner@example.invalid',password:'fake-fixture-only'}],error:null as unknown};
   const mapping:Record<string,string[]>={commercial_automation_database:['p_company_id','p_queue_id','p_table','p_operation','p_query','p_rows'],commercial_automation_database_mode:['p_company_id','p_queue_id'],commercial_automation_render_fence:['p_company_id','p_queue_id'],commercial_automation_email_outbox:['p_company_id','p_queue_id','p_input'],commercial_email_send_context:['p_company_id','p_outbox_id','p_actor_id'],commercial_email_claim:['p_company_id','p_outbox_id','p_actor_id'],commercial_mark_email_unknown:['p_company_id','p_outbox_id']};
   const keys=mapping[name];if(!keys)throw new Error('Unreviewed RPC in fixture: '+name);
   try{return{data:await v(`SELECT public.${name}(${keys.map((_,i)=>'$'+(i+1)).join(',')})`,keys.map(k=>k==='p_rows'?JSON.stringify(args[k]??[]):args[k]??null)),error:null as unknown}}catch(e){return{data:null,error:{message:(e as Error).message,code:(e as {code?:string}).code}}}
  },
  from:(table:string)=>{
   if(!['email_outbox','email_oauth_connections','profiles','email_inbox'].includes(table))throw new Error('Unreviewed table in fixture: '+table);
   const filters:Array<[string,unknown]>=[];let patch:Record<string,unknown>|null=null;
   const run=async()=>{
    const values:unknown[]=[];let sql='SELECT * FROM '+table;
    if(patch){const assignments=Object.entries(patch).map(([field,value])=>{if(!/^[a-z_]+$/.test(field))throw new Error('Invalid field');values.push(value);return `${field}=$${values.length}`});sql='UPDATE '+table+' SET '+assignments.join(',')}
    if(filters.length)sql+=' WHERE '+filters.map(([field,value])=>{if(!/^[a-z_]+$/.test(field))throw new Error('Invalid field');values.push(value);return `${field}=$${values.length}`}).join(' AND ');
    if(patch)sql+=' RETURNING *';
    try{return{data:(await q(sql,values))[0]??null,error:null as unknown}}catch(e){return{data:null,error:{message:(e as Error).message}}}
   };
   const builder={select:(_columns?:string)=>builder,eq:(key:string,value:unknown)=>{filters.push([key,value]);return builder},update:(value:Record<string,unknown>)=>{patch=value;return builder},maybeSingle:run,then:(resolve:(value:unknown)=>unknown,reject:(reason:unknown)=>unknown)=>run().then(resolve,reject)};return builder;
  },
 };
 return api;
}
function edgeHandler(raw:ReturnType<typeof sdk>,send:()=>Promise<{messageId:string}>,httpSend?:(url:string)=>Promise<Response>){
 const source=readFileSync('supabase/functions/email-send/index.ts','utf8');const ast=ts.createSourceFile('edge.ts',source,ts.ScriptTarget.Latest,true);const filtered=ts.factory.updateSourceFile(ast,ast.statements.filter(n=>!ts.isImportDeclaration(n)));const printed=ts.createPrinter().printFile(filtered);const code=ts.transpileModule(printed,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 let handler:(req:Request)=>Promise<Response>;
 const context={TextEncoder,TextDecoder,btoa:(value:string)=>Buffer.from(value,'binary').toString('base64'),Request,Response,Blob,Error,Date,JSON,String,Number,Boolean,Math,crypto:webcrypto,console:{warn(){},error(){}},Deno:{env:{get:(key:string)=>key==='SUPABASE_URL'?'https://native.fixture':key==='SUPABASE_SERVICE_ROLE_KEY'?'fixture-service-key':undefined}},createClient:()=>raw,serveConMetriche:(_name:string,fn:(req:Request)=>Promise<Response>)=>{handler=fn},assertCommercialEmailContext,commercialEmailCopyColumns,CommercialEmailDenied,CommercialEmailRejected,commercialEmailDeliveryUnknown,smtpSend:send,buildRFC822:()=>'%fixture%',imapAppend:async()=>({ok:true}),fetch:httpSend??(async()=>{throw new Error('Unexpected real network boundary')})};
 vm.runInNewContext(code+';insertSentCopy=async()=>{};',{...context,conFirma,assertEmailDelivery,EmailActionDenied,EmailAuthorizationUnavailable});return handler!;
}
function worker(edge:(request:Request)=>Promise<Response>,calls:string[]){
 const source=readFileSync('supabase/functions/process-automation/index.ts','utf8');const ast=ts.createSourceFile('worker.ts',source,ts.ScriptTarget.Latest,true);const declaration=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='inviaDaCasellaAzienda')!;
 const compiled=ts.transpileModule(declaration.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 return vm.runInNewContext(compiled+';inviaDaCasellaAzienda',{commercialDatabaseMode,logEmailDelivery:async()=>{},Deno:{env:{get:(key:string)=>key==='SUPABASE_URL'?'https://native.fixture':'fixture-service-key'}},fetch:async(url:string,options:RequestInit)=>{expect(url).toBe('https://native.fixture/functions/v1/email-send');calls.push(JSON.parse(String(options.body)).outbox_id);return edge(new Request(url,options));},Error,JSON,String});
}
async function fixture(send:()=>Promise<{messageId:string}>){
 await q("INSERT INTO email_oauth_connections(id,company_id,user_id,email_address,provider)VALUES($1,$2,$3,'owner@example.invalid','imap')",[CONN,C,ADMIN]);await db.exec('SET ROLE service_role');const raw=sdk();const scoped=await createCommercialScopedDatabase(raw,{companyId:C,queueId:QUEUE});const requests:string[]=[];const edge=edgeHandler(raw,send);const invoke=worker(edge,requests);const proof=await commercialRenderFence(raw,C,QUEUE);
 const args={companyId:C,casellaId:CONN,toAddress:'shared@example.invalid',cc:[] as string[],subject:'Private 900',html:'<p>900</p>',fattura:null as null,orderId:null as null,commercialQueueId:QUEUE,commercialRenderFence:proof};return {raw,scoped,requests,invoke,args};
}
it('actual worker and email-send reuse one native outbox and never repeat an SMTP attempt after an ambiguous acceptance',async()=>{
 let attempts=0;const f=await fixture(async()=>{attempts++;throw new Error('smtp_connection_closed after DATA acceptance')});
 const first=await f.invoke(f.scoped,f.args);expect(first.success).toBe(false);expect(attempts).toBe(1);const row=(await q('SELECT * FROM email_outbox'))[0];expect(row.commercial_delivery_unknown).toBe(true);expect(row.status).toBe('sending');
 const second=await f.invoke(f.scoped,f.args);expect(second.success).toBe(false);expect(second.output.held).toBe(true);expect(attempts).toBe(1);expect(f.requests).toEqual([row.id]);expect(await v('select count(*)::int from email_outbox')).toBe(1);
});
it('actual worker retries the same native outbox only after a definite SMTP rejection and treats a confirmed send as durable',async()=>{
 let attempts=0;const f=await fixture(async()=>{attempts++;if(attempts===1)throw new Error('smtp_rcpt_rejected: 550 No such recipient');return {messageId:'<fixture-sent@example.invalid>'}});
 expect((await f.invoke(f.scoped,f.args)).success).toBe(false);const first=(await q('SELECT * FROM email_outbox'))[0];expect(first.commercial_delivery_unknown).toBe(false);expect(first.status).toBe('failed');
 expect((await f.invoke(f.scoped,f.args)).success).toBe(true);expect(attempts).toBe(2);expect(f.requests).toEqual([first.id,first.id]);expect(await v('select count(*)::int from email_outbox')).toBe(1);expect((await f.invoke(f.scoped,f.args)).success).toBe(true);expect(attempts).toBe(2);expect(f.requests).toHaveLength(2);
});
it('actual email-send blocks a stale private render proof before any provider attempt',async()=>{
 let attempts=0;const f=await fixture(async()=>{attempts++;return{messageId:'never'}});const created=await f.raw.rpc('commercial_automation_email_outbox',{p_company_id:C,p_queue_id:QUEUE,p_input:{oauth_connection_id:CONN,to_emails:['shared@example.invalid'],subject:'Private900',body_html:'900',commercial_render_fence:f.args.commercialRenderFence}});expect(created.error).toBeNull();
 await actor(USER);await q('UPDATE automation_flows SET version=version+1 WHERE id=$1',[FLOW]);await owner();await db.exec('SET ROLE service_role');const response=await edgeHandler(f.raw,async()=>{attempts++;return{messageId:'never'}})(new Request('https://native.fixture/functions/v1/email-send',{method:'POST',headers:{Authorization:'Bearer fixture-service-key'},body:JSON.stringify({outbox_id:created.data.id})}));expect(response.status).toBe(403);expect(attempts).toBe(0);
});
it('requires audited administrator reconciliation rather than a raw REST flag clear, then reuses the known sent result',async()=>{
 let attempts=0;const f=await fixture(async()=>{attempts++;throw new Error('smtp_timeout after acceptance')});await f.invoke(f.scoped,f.args);const row=(await q('SELECT * FROM email_outbox'))[0];
 await actor(ADMIN);await expect(q('UPDATE email_outbox SET commercial_delivery_unknown=false WHERE id=$1',[row.id])).rejects.toThrow(/operator reconciliation/);
 await actor(USER);await expect(v('select commercial_reconcile_email($1,$2,$3,$4)',[C,row.id,'sent','Verified matching provider delivery manually'])).rejects.toThrow(/administrator/);
 await actor(ADMIN);await expect(v('select commercial_reconcile_email($1,$2,$3,$4)',[C,row.id,'sent','short'])).rejects.toThrow(/note/);expect((await v('select commercial_reconcile_email($1,$2,$3,$4)',[C,row.id,'sent','Verified matching provider delivery manually'])).status).toBe('sent');
 await owner();expect(await v('select count(*)::int from private.commercial_email_reconciliation_audit where outbox_id=$1',[row.id])).toBe(1);await db.exec('SET ROLE service_role');expect((await f.invoke(f.scoped,f.args)).success).toBe(true);expect(attempts).toBe(1);expect(await v('select count(*)::int from email_outbox')).toBe(1);
});
async function legacyFixture(send:()=>Promise<{messageId:string}>){
 await owner();const company=id(310),admin=id(311),contact=id(312),flow=id(313),queue=id(314),connection=id(315);
 await q('INSERT INTO companies(id)VALUES($1)',[company]);await q('INSERT INTO profiles(id,company_id)VALUES($1,$2)',[admin,company]);await q("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin')",[admin]);await q("INSERT INTO marketing_contacts(id,company_id,first_name,email)VALUES($1,$2,'Legacy','legacy@example.invalid')",[contact,company]);await q("INSERT INTO automation_flows(id,company_id,name,created_by,config_json)VALUES($1,$2,'Legacy',$3,'{}')",[flow,company,admin]);await q("INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,'contact',$4,'pending','{}')",[queue,company,flow,contact]);await q("INSERT INTO email_oauth_connections(id,company_id,user_id,email_address,provider)VALUES($1,$2,$3,'owner@example.invalid','imap')",[connection,company,admin]);
 await db.exec('SET ROLE service_role');const raw=sdk(),scoped=await createCommercialScopedDatabase(raw,{companyId:company,queueId:queue}),requests:string[]=[];const invoke=worker(edgeHandler(raw,send),requests);const args={companyId:company,casellaId:connection,toAddress:'legacy@example.invalid',cc:[] as string[],subject:'Legacy',html:'Legacy',fattura:null as null,orderId:null as null,commercialQueueId:queue,commercialRenderFence:await commercialRenderFence(raw,company,queue)};return{company,admin,queue,raw,scoped,requests,invoke,args};
}
it('preserves the unconfigured legacy company path',async()=>{
 let attempts=0;const f=await legacyFixture(async()=>{attempts++;return{messageId:'<legacy@example.invalid>'}});expect((await f.invoke(f.scoped,f.args)).success).toBe(true);expect((await q('select commercial_queue_dedup from email_outbox where company_id=$1',[f.company]))[0].commercial_queue_dedup).toBe(false);expect(attempts).toBe(1);
});
it('does not send a second copy of an already accepted source queue when advanced access is activated before its retry',async()=>{
 let attempts=0;const f=await legacyFixture(async()=>{attempts++;return{messageId:'<accepted-before-activation@example.invalid>'}});expect((await f.invoke(f.scoped,f.args)).success).toBe(true);expect(attempts).toBe(1);
 await owner();const pipeline=id(316);await q("INSERT INTO marketing_pipelines(id,company_id,name)VALUES($1,$2,'Unrelated private pipeline')",[pipeline,f.company]);await q("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_access',true)",[f.company]);await actor(f.admin);await v("select commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\",\"grants\":[]}')",[f.company,pipeline]);await owner();await db.exec('SET ROLE service_role');f.args.commercialRenderFence=await commercialRenderFence(f.raw,f.company,f.queue);f.scoped=await createCommercialScopedDatabase(f.raw,{companyId:f.company,queueId:f.queue});
 const retried=await f.invoke(f.scoped,f.args);expect(retried.error).toBeUndefined();expect(retried.success).toBe(true);expect(attempts).toBe(1);expect(await v('select count(*)::int from email_outbox where company_id=$1',[f.company])).toBe(1);
});

it.each([400,503])('actual Gmail HTTP %s response is classified by certain rejection rather than credential strings in the body',async(status)=>{
 const f=await fixture(async()=>{throw new Error('SMTP must not be used')});await q("UPDATE email_oauth_connections SET provider='gmail' WHERE id=$1",[CONN]);let providerCalls=0;
 const edge=edgeHandler(f.raw,async()=>{throw new Error('SMTP must not be used')},async(url)=>{expect(url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');providerCalls++;return new Response('{"error":"invalid_token"}',{status})});const invoke=worker(edge,f.requests);
 expect((await invoke(f.scoped,f.args)).success).toBe(false);const row=(await q('SELECT * FROM email_outbox'))[0];expect(row.last_error).toContain('gmail_send_'+status);expect(row.commercial_delivery_unknown).toBe(status===503);expect(row.status).toBe(status===503?'sending':'failed');
 expect((await invoke(f.scoped,f.args)).success).toBe(false);expect(providerCalls).toBe(status===503?1:2);expect(await v('select count(*)::int from email_outbox')).toBe(1);
});

it('holds ordinary mailbox automation as well when the SMTP confirmation is lost', async () => {
  let attempts = 0;
  const f = await legacyFixture(async () => { attempts++; throw new Error('smtp_acceptance_unknown'); });
  expect(await f.invoke(f.scoped, f.args)).toMatchObject({ success: false, manualReviewRequired: true });
  expect(attempts).toBe(1);
  const rows = await q('SELECT status, commercial_delivery_unknown FROM email_outbox WHERE company_id=$1', [f.company]);
  expect(rows).toEqual([{ status: 'sending', commercial_delivery_unknown: true }]);
});
