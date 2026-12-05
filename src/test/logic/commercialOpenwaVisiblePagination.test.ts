import {afterAll,beforeAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createCompanyOpenWaHandler} from '../../../supabase/functions/_shared/companyOpenWaHandler';
let db:any;
const id=(n:number)=>`93000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),FOREIGN=id(2),ADMIN=id(3),USER=id(4),FOREIGNUSER=id(5),PIPE=id(6),CONTACT=id(7),SESSION=id(8),OTHERSESSION=id(9);
const OLDER=id(20),NEWER=id(21),QUIET=id(22),CHAT='393330000001@c.us';
const q=async(sql:string,args:unknown[]=[])=> (await db.query(sql,args)).rows;
const v=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args))[0])[0] as any;
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const opts={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...opts,database:'postgres'});await admin.connect();const name='eic_visible_openwa_'+Date.now();await admin.query('CREATE DATABASE '+name);
  const client=new pg.Client({...opts,database:name});await client.connect();db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const f of ['src/test/fixtures/commercial-integration-database.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql','supabase/migrations/20290801123100_commercial_resource_access.sql','supabase/migrations/20290801123200_commercial_booking_configuration.sql','supabase/migrations/20290801123300_commercial_workflow_isolation.sql','supabase/migrations/20290801124000_commercial_scope_riga_appena_creata.sql'])await db.exec(readFileSync(f,'utf8'));
 // The base fixture omits transport-only columns. These are native message
 // columns; the authorization functions and policies above are not mocked.
 await db.exec(`ALTER TABLE company_openwa_messages ADD COLUMN IF NOT EXISTS session_id uuid,ADD COLUMN IF NOT EXISTS chat_id text,ADD COLUMN IF NOT EXISTS status text,ADD COLUMN IF NOT EXISTS media_path text,ADD COLUMN IF NOT EXISTS media_type text,ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),ADD COLUMN IF NOT EXISTS context_type text,ADD COLUMN IF NOT EXISTS context_id uuid;CREATE TABLE IF NOT EXISTS company_openwa_sessions(id uuid,company_id uuid);GRANT SELECT ON company_openwa_sessions TO service_role;`);
 await db.exec(`ALTER TABLE company_openwa_jobs ADD COLUMN session_id uuid,ADD COLUMN provider text,ADD COLUMN purpose text,ADD COLUMN attempts integer,ADD COLUMN max_attempts integer,ADD COLUMN available_at timestamptz,ADD COLUMN error text,ADD COLUMN created_at timestamptz DEFAULT now(),ADD COLUMN finished_at timestamptz,ADD COLUMN updated_at timestamptz,ADD COLUMN flow_id uuid;`);
 await db.exec(readFileSync('supabase/migrations/20290802130300_commercial_openwa_visible_pagination.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290802130400_commercial_openwa_remaining_visible_reads.sql','utf8'));
 // This suite predates granular rules and has no rule rows: emulate only the
 // inherited overlay; all commercial visibility below stays the real SQL.
 await db.exec(`CREATE FUNCTION public.authorization_whatsapp_action_check(_company uuid,_actor uuid,_action integer,_read boolean DEFAULT false)RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$SELECT jsonb_build_object('allowed',EXISTS(SELECT 1 FROM profiles WHERE id=_actor AND company_id=_company),'granted',false)$$;GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_action_check(uuid,uuid,integer,boolean)TO service_role;`);
 await q('INSERT INTO companies(id)VALUES($1),($2)',[C,FOREIGN]);
 await q('INSERT INTO profiles(id,company_id)VALUES($1,$4),($2,$4),($3,$5)',[ADMIN,USER,FOREIGNUSER,C,FOREIGN]);
 await q("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin'),($2,'company_staff'),($3,'company_admin')",[ADMIN,USER,FOREIGNUSER]);
 await q('INSERT INTO staff_permissions(user_id,company_id)VALUES($1,$2)',[USER,C]);
 await q("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_access',true)",[C]);
 await q("INSERT INTO marketing_pipelines(id,company_id,name)VALUES($1,$2,'Private')",[PIPE,C]);
 await q("INSERT INTO marketing_contacts(id,company_id,first_name)VALUES($1,$2,'Shared')",[CONTACT,C]);
 await db.exec(`SELECT set_config('request.jwt.claim.sub','${ADMIN}',false);SET ROLE authenticated`);
 await v("SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')",[C,PIPE]);
 await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");
 await q('INSERT INTO company_openwa_sessions(id,company_id)VALUES($1,$3),($2,$4)',[SESSION,OTHERSESSION,C,FOREIGN]);
 for(const [message,date]of [[OLDER,'2026-12-01T10:00:00Z'],[NEWER,'2026-12-01T10:00:00Z']])await q("INSERT INTO company_openwa_messages(id,company_id,contact_id,session_id,chat_id,body,direction,status,created_at)VALUES($1,$2,$3,$4,$5,'Public message','outbound','sent',$6)",[message,C,CONTACT,SESSION,CHAT,date]);
 for(let n=0;n<55;n++)await q("INSERT INTO company_openwa_messages(id,company_id,contact_id,session_id,chat_id,body,direction,status,created_at,commercial_pipeline_id)VALUES($1,$2,$3,$4,$5,'Private message','outbound','sent',$6,$7)",[id(100+n),C,CONTACT,SESSION,CHAT,new Date(Date.parse('2026-12-01T11:00:00Z')+n*1000).toISOString(),PIPE]);
 await q("INSERT INTO company_openwa_messages(id,company_id,session_id,chat_id,body,direction,created_at)VALUES($1,$2,$3,'quiet@c.us','Quiet public chat','outbound','2026-12-01T09:00Z')",[QUIET,C,SESSION]);
 await q("INSERT INTO company_openwa_messages(id,company_id,contact_id,session_id,chat_id,body,direction,created_at,commercial_pipeline_id)VALUES($1,$2,$3,$4,'private-only@c.us','Private only','outbound','2026-12-01T12:00Z',$5)",[id(200),C,CONTACT,SESSION,PIPE]);
 await q("INSERT INTO company_openwa_messages(id,company_id,session_id,chat_id,body,direction,created_at)VALUES($1,$2,$3,$4,'Foreign message','outbound','2026-12-01T13:00Z')",[id(201),FOREIGN,OTHERSESSION,CHAT]);
 await db.exec('SET ROLE service_role');
},60000);
afterAll(async()=>{await db?.close()});
const threads=(actor=USER,limit=50,before:string|null=null,beforeId:string|null=null)=>v('SELECT commercial_openwa_threads($1,$2,$3,$4,$5)',[C,actor,before,beforeId,limit]);
const history=(actor=USER,limit=50,before:string|null=null,beforeId:string|null=null)=>v('SELECT commercial_openwa_history($1,$2,$3,$4,NULL,$5,$6,$7)',[C,actor,SESSION,CHAT,before,beforeId,limit]);
it('selects the latest visible message before DISTINCT even behind 55 recent private messages',async()=>{
 const rows=await threads();expect(rows.map((r:any)=>r.id)).toEqual([NEWER,QUIET]);expect(rows[0].body).toBe('Public message');
 const first=await threads(USER,1);const second=await threads(USER,1,first[0].created_at,first[0].id);expect(second.map((r:any)=>r.id)).toEqual([QUIET]);
 expect((await threads(ADMIN)).map((r:any)=>r.chat_id).sort()).toEqual([CHAT,'private-only@c.us','quiet@c.us'].sort());
});
it('pages visible history across a completely private raw page with stable tied cursors',async()=>{
 const first=await history(USER,1);expect(first.map((r:any)=>r.id)).toEqual([NEWER]);
 const second=await history(USER,1,first[0].created_at,first[0].id);expect(second.map((r:any)=>r.id)).toEqual([OLDER]);
 expect(await history(USER,1,second[0].created_at,second[0].id)).toEqual([]);
});
it('denies foreign actors and sessions without treating a contact as a private-channel grant',async()=>{
 expect(await threads(FOREIGNUSER)).toEqual([]);expect(await history(FOREIGNUSER)).toEqual([]);
 expect(await v('SELECT commercial_openwa_history($1,$2,$3,$4,NULL,NULL,NULL,100)',[C,USER,OTHERSESSION,CHAT])).toEqual([]);
 expect((await v('SELECT commercial_openwa_history($1,$2,NULL,NULL,$3,NULL,NULL,100)',[C,USER,CONTACT])).map((r:any)=>r.id)).toEqual([NEWER,OLDER]);
});
it('rechecks changed resource grants on each visible-page query',async()=>{
 await db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${ADMIN}',false);SET ROLE authenticated`);
 await v("SELECT commercial_save_resource_access($1,'pipeline',$2,$3)",[C,PIPE,JSON.stringify({mode:'users',grants:[{subject_type:'user',subject_id:USER,effect:'allow',actions:['view','view_opportunities']}]})]);
 await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false);SET ROLE service_role");
 expect((await history(USER,100)).length).toBe(57);
 await db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${ADMIN}',false);SET ROLE authenticated`);
 await v("SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')",[C,PIPE]);
 await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false);SET ROLE service_role");
 expect((await history(USER,100)).map((r:any)=>r.id)).toEqual([NEWER,OLDER]);
});
it('keeps actor-selecting RPCs service-only and SECURITY INVOKER',async()=>{
 const rows=await q("SELECT p.prosecdef,has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated,has_function_privilege('service_role',p.oid,'EXECUTE') service FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN('commercial_openwa_threads','commercial_openwa_history','commercial_openwa_visible_messages','commercial_openwa_visible_jobs','commercial_openwa_cancel_job')");
 expect(rows).toHaveLength(5);for(const row of rows)expect(row).toEqual({prosecdef:false,anon:false,authenticated:false,service:true});
});
it('binds HTTP pagination to the authenticated actor and continues to the older permitted message',async()=>{
 const calls:any[]=[];
 const admin={from(table:string){const eqs:Record<string,unknown>={};const query:any={select:()=>query,eq:(key:string,value:unknown)=>{eqs[key]=value;return query;},maybeSingle:()=>query,then:async(resolveReply:any)=>{
  const data=table==='company_openwa_access'?{company_id:C,enabled:true,suspended:false}:table==='companies'?{id:C,status:'active'}:table==='company_openwa_sessions'?(await q('SELECT id FROM company_openwa_sessions WHERE id=$1 AND company_id=$2',[eqs.id,eqs.company_id]))[0]??null:null;
  return resolveReply({data,error:null as null});}};return query;},async rpc(name:string,args:any){calls.push({name,args});const keys=Object.keys(args);try{return {data:await v(`SELECT public.${name}(${keys.map((key,i)=>`${key} => $${i+1}`).join(',')})`,Object.values(args)),error:null as null};}catch(error){return {data:null as null,error};}}};
 const handler=createCompanyOpenWaHandler({authenticate:async()=>({userId:USER,admin}),authorize:async(_db,_actor,company)=>{if(company!==C)throw new Response(null,{status:403});},superAdmin:async()=>{},webhook:async()=>({url:'https://fixture.invalid',secret:'synthetic-only'}),remote:async()=>{throw new Error('No external network in this test')}});
 const call=async(action:string,extra:Record<string,unknown>={})=>{const response=await handler(new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({action,company_id:C,session_id:SESSION,chat_id:CHAT,limit:1,actor_id:ADMIN,p_actor:ADMIN,...extra})}));expect(response.status).toBe(200);return response.json();};
 const first=await call('thread_messages');expect(first.messages.map((r:any)=>r.id)).toEqual([NEWER]);expect(first.next_cursor).toBeTruthy();
 const second=await call('thread_messages',first.next_cursor);expect(second.messages.map((r:any)=>r.id)).toEqual([OLDER]);
 const end=await call('thread_messages',second.next_cursor);expect(end).toEqual({messages:[],next_cursor:null});
 expect((await call('threads')).threads.map((r:any)=>r.id)).toEqual([NEWER]);expect(calls.every(c=>c.name==='authorization_whatsapp_action_check'?c.args._actor===USER:c.args.p_actor===USER)).toBe(true);
});

it('keeps context, contact and inbox history visible behind more than 200 private messages',async()=>{
 await db.exec('RESET ROLE');
 await q('UPDATE company_openwa_messages SET context_type=$1,context_id=$2 WHERE company_id=$3',['customer',USER,C]);
 for(let n=0;n<155;n++)await q("INSERT INTO company_openwa_messages(id,company_id,contact_id,session_id,chat_id,body,direction,status,created_at,commercial_pipeline_id,context_type,context_id)VALUES($1,$2,$3,$4,$5,'Private message','outbound','sent',$6,$7,'customer',$8)",[id(1000+n),C,CONTACT,SESSION,CHAT,new Date(Date.parse('2026-12-01T14:00:00Z')+n*1000).toISOString(),PIPE,USER]);
 const native=readFileSync('supabase/migrations/20261201172932_company_openwa_operations.sql','utf8');
 await db.exec(native.slice(native.indexOf('CREATE FUNCTION public.company_openwa_context_history('),native.indexOf('CREATE FUNCTION public.company_openwa_redact_finished_jobs(')));
 await db.exec('SET ROLE service_role');
 const calls:any[]=[];
 const admin={from(table:string){const eqs:Record<string,unknown>={};let fields='*',sort='',count='',patch:Record<string,unknown>|null=null;const query:any={update:(value:Record<string,unknown>)=>{patch=value;return query;},select:(value:string)=>{fields=value;return query;},eq:(key:string,value:unknown)=>{eqs[key]=value;return query;},order:(key:string)=>{sort=' ORDER BY '+key+' DESC';return query;},limit:(value:number)=>{count=' LIMIT '+value;return query;},maybeSingle:()=>{query.single=true;return query;},then:async(resolveReply:any)=>{
  let data:any;
  if(table==='company_openwa_access')data={company_id:C,enabled:true,suspended:false};
  else if(table==='companies')data={id:C,status:'active'};
  else if(patch){const entries=Object.entries(patch),keys=Object.keys(eqs);data=await q('UPDATE '+table+' SET '+entries.map(([key],i)=>key+'=$'+(i+1)).join(',')+' WHERE '+keys.map((key,i)=>key+'=$'+(i+1+entries.length)).join(' AND ')+' RETURNING '+fields,[...entries.map(([,value])=>value),...Object.values(eqs)]);}
  else {const keys=Object.keys(eqs);const rows=await q('SELECT '+fields+' FROM '+table+' WHERE '+keys.map((key,i)=>key+'=$'+(i+1)).join(' AND ')+sort+count,Object.values(eqs));data=query.single?rows[0]??null:rows;}
  return resolveReply({data,error:null as null});}};return query;},async rpc(name:string,args:any){calls.push({name,args});if(name==='has_permission_for_company')return {data:true,error:null as null};const keys=Object.keys(args);try{return {data:await v(`SELECT public.${name}(${keys.map((key,i)=>`${key} => $${i+1}`).join(',')})`,Object.values(args)),error:null as null};}catch(error){return {data:null as null,error};}}};
 const handler=createCompanyOpenWaHandler({authenticate:async()=>({userId:USER,admin}),authorize:async()=>{},superAdmin:async()=>{},webhook:async()=>({url:'https://fixture.invalid',secret:'synthetic-only'}),remote:async()=>{throw new Error('No external network in this test')}});
 try{
  for(const action of ['context_messages','messages','inbox']){
   const response=await handler(new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({action,company_id:C,contact_id:CONTACT,context:{type:'customer',id:USER},limit:1,actor_id:ADMIN,p_actor:ADMIN})}));
   expect(response.status).toBe(200);const payload=await response.json();
   expect(payload.messages.map((r:any)=>r.id),action).toContain(NEWER);
   expect(payload.messages.some((r:any)=>r.body==='Private message'),action).toBe(false);
   if(action==='context_messages'){
    expect(payload.messages.map((r:any)=>r.id)).toEqual([NEWER]);expect(payload.next_cursor).toBeTruthy();
    const next=await handler(new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({action,company_id:C,context:{type:'customer',id:USER},limit:1,...payload.next_cursor})}));
    expect(next.status).toBe(200);expect((await next.json()).messages.map((r:any)=>r.id)).toEqual([OLDER]);
   }
  }
  await db.exec('RESET ROLE');
  await q("INSERT INTO company_openwa_jobs(id,company_id,contact_id,status,commercial_pipeline_id)VALUES($1,$2,$3,'queued',$4)",[id(3000),C,CONTACT,PIPE]);
  await db.exec('SET ROLE service_role');
  const list=await handler(new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({action:'list_queue',company_id:C})}));
  expect(list.status).toBe(200);expect.soft((await list.json()).jobs).toEqual([]);
  const cancelled=await handler(new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({action:'cancel_queue',company_id:C,job_id:id(3000)})}));
  expect.soft(cancelled.status).toBe(200);expect.soft(await cancelled.json()).toEqual({ok:false});
  expect.soft(await v('SELECT status FROM company_openwa_jobs WHERE id=$1',[id(3000)])).toBe('queued');
  const visibleCalls=calls.filter(c=>c.name==='commercial_openwa_visible_messages');expect(visibleCalls).toHaveLength(4);expect(visibleCalls.every(c=>c.args.p_actor===USER)).toBe(true);
  for(const actor of [null,FOREIGNUSER])expect(await v('SELECT commercial_openwa_visible_messages($1,$2,NULL,NULL,NULL,NULL,NULL,200)',[C,actor])).toEqual([]);
  expect(await v('SELECT commercial_openwa_visible_messages($1,$2,$3,NULL,NULL,NULL,NULL,200)',[FOREIGN,USER,CONTACT])).toEqual([]);
  expect(await v('SELECT commercial_openwa_visible_messages($1,$2,NULL,NULL,$3,NULL,NULL,200)',[C,USER,USER])).toEqual([]);
 }finally{await db.exec('RESET ROLE');await q('DELETE FROM company_openwa_jobs WHERE id=$1',[id(3000)]);await q('DELETE FROM company_openwa_messages WHERE id=ANY($1::uuid[])',[Array.from({length:155},(_,n)=>id(1000+n))]);await db.exec('SET ROLE service_role');}
});

it('filters queue metadata before LIMIT and distinguishes view-only from edit permission',async()=>{
 await db.exec('RESET ROLE');
 await q("INSERT INTO company_openwa_jobs(id,company_id,contact_id,status,created_at)VALUES($1,$2,$3,'queued','2026-12-01T10:00Z')",[id(4000),C,CONTACT]);
 for(let n=0;n<55;n++)await q("INSERT INTO company_openwa_jobs(id,company_id,contact_id,status,created_at,commercial_pipeline_id)VALUES($1,$2,$3,'queued',$4,$5)",[id(4100+n),C,CONTACT,new Date(Date.parse('2026-12-01T11:00:00Z')+n*1000).toISOString(),PIPE]);
 await db.exec('SET ROLE service_role');
 try{
  expect((await v('SELECT commercial_openwa_visible_jobs($1,$2,1)',[C,USER])).map((r:any)=>r.id)).toEqual([id(4000)]);
  for(const [company,actor]of [[C,USER],[C,FOREIGNUSER],[FOREIGN,ADMIN],[C,null]]){
   expect(await v('SELECT commercial_openwa_cancel_job($1,$2,$3)',[company,actor,id(4100)])).toBe(false);
  }
  await db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${ADMIN}',false);SET ROLE authenticated`);
  await v("SELECT commercial_save_resource_access($1,'pipeline',$2,$3)",[C,PIPE,JSON.stringify({mode:'users',grants:[{subject_type:'user',subject_id:USER,effect:'allow',actions:['view','view_opportunities']}]})]);
  await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false);SET ROLE service_role");
  expect((await v('SELECT commercial_openwa_visible_jobs($1,$2,100)',[C,USER]))).toHaveLength(56);
  expect(await v('SELECT commercial_openwa_cancel_job($1,$2,$3)',[C,USER,id(4100)])).toBe(false);
  expect(await v('SELECT commercial_openwa_cancel_job($1,$2,$3)',[C,ADMIN,id(4100)])).toBe(true);
  expect(await v('SELECT status FROM company_openwa_jobs WHERE id=$1',[id(4100)])).toBe('cancelled');
  expect(await v('SELECT commercial_openwa_cancel_job($1,$2,$3)',[C,USER,id(4000)])).toBe(true);
 }finally{
  await db.exec(`RESET ROLE;SELECT set_config('request.jwt.claim.sub','${ADMIN}',false);SET ROLE authenticated`);
  await v("SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')",[C,PIPE]);
  await db.exec("RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)");
  await q('DELETE FROM company_openwa_jobs WHERE id=ANY($1::uuid[])',[[id(4000),...Array.from({length:55},(_,n)=>id(4100+n))]]);
  await db.exec('SET ROLE service_role');
 }
});
