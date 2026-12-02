import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any;
const files=['src/test/fixtures/commercial-integration-database.sql','src/test/fixtures/commercial-email-scope.sql','src/test/fixtures/commercial-resource-automation-fields.sql','src/test/fixtures/commercial-resource-storage.sql','src/test/fixtures/commercial-workflow-transitions.sql','src/test/fixtures/commercial-opportunity-read-models.sql','supabase/migrations/20271111000028_automation_assign_round_robin_state.sql','supabase/migrations/20290311160000_team_calendars_atomic_booking.sql',...readdirSync('supabase/migrations').filter(x=>/^2029080112(3[1-9]|4[0-4])00_/.test(x)).sort().map(x=>'supabase/migrations/'+x)];
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const options={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'};
  const admin=new pg.Client({...options,database:'postgres'});await admin.connect();const name='eic_independent_workflow_'+Date.now();await admin.query('CREATE DATABASE '+name);
  const client=new pg.Client({...options,database:name});await client.connect();db={exec:(s:string)=>client.query(s),query:(s:string,a?:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 for(const f of files){await db.exec(readFileSync(f,'utf8'));if(f==='src/test/fixtures/commercial-integration-database.sql')await db.exec("ALTER TABLE automation_flows ADD COLUMN sender_email text,ADD COLUMN stop_on_won_pipeline_id uuid;CREATE TABLE tickets(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,order_id uuid REFERENCES orders(id) ON DELETE SET NULL,subject text);ALTER TABLE tickets ENABLE ROW LEVEL SECURITY;CREATE POLICY legacy_company ON tickets TO authenticated USING(company_id=get_user_company_id(auth.uid())) WITH CHECK(company_id=get_user_company_id(auth.uid()));GRANT ALL ON tickets TO authenticated,service_role;CREATE TABLE commercial_review_quote_children(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,quote_id uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,description text);ALTER TABLE commercial_review_quote_children ENABLE ROW LEVEL SECURITY;CREATE POLICY legacy_company ON commercial_review_quote_children TO authenticated USING(company_id=get_user_company_id(auth.uid())) WITH CHECK(company_id=get_user_company_id(auth.uid()));GRANT ALL ON commercial_review_quote_children TO authenticated,service_role");}
},60000);
afterAll(async()=>db?.close());

const id=(n:number)=>`72000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const C=id(1),ADMIN=id(2),USER=id(3),PIPE=id(4),PUBLIC=id(5),FLOW=id(6),PUBLICFLOW=id(7),CONTACT=id(8),OPP=id(9),NODE=id(10),QUEUE=id(11);
const q=async(sql:string,args:unknown[]=[])=> (await db.query(sql,args)).rows;
const v=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args))[0])[0] as any;
const actor=async(who:string)=>{await db.exec('RESET ROLE');await q("select set_config('request.jwt.claim.sub',$1,false)",[who]);await db.exec('SET ROLE authenticated')};
const owner=async()=>{await db.exec('RESET ROLE');await db.exec("select set_config('request.jwt.claim.sub','',false)");};
const policy=async(actions:string[])=>{await actor(ADMIN);await v("select commercial_save_resource_access($1,'pipeline',$2,$3)",[C,PIPE,JSON.stringify({mode:'users',grants:[{subject_type:'user',subject_id:USER,effect:'allow',actions}]})]);await owner()};
beforeEach(async()=>{
 await owner();await db.exec('TRUNCATE commercial_review_quote_children,tickets,quotes,orders,companies,marketing_pipelines,marketing_pipeline_stages,marketing_contacts,marketing_opportunities,marketing_calendars,marketing_calendar_availability,appointments,sedi CASCADE;TRUNCATE automation_flows,automation_nodes,automation_connections,automation_queue,profiles,user_roles,staff_permissions,company_feature_overrides CASCADE');
 await q('INSERT INTO companies(id)VALUES($1)',[C]);await q('INSERT INTO profiles(id,company_id)VALUES($1,$3),($2,$3)',[ADMIN,USER,C]);await q("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin'),($2,'company_staff')",[ADMIN,USER]);await q('INSERT INTO staff_permissions(user_id,company_id)VALUES($1,$2)',[USER,C]);
 await q("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_access',true)",[C]);await q("INSERT INTO marketing_pipelines(id,company_id,name)VALUES($1,$3,'Private'),($2,$3,'Public')",[PIPE,PUBLIC,C]);
 await q("INSERT INTO marketing_contacts(id,company_id,first_name,assigned_to)VALUES($1,$2,'Shared',$3)",[CONTACT,C,USER]);await q('INSERT INTO marketing_opportunities(id,company_id,contact_id,pipeline_id,value,assigned_to)VALUES($1,$2,$3,$4,900,$5)',[OPP,C,CONTACT,PIPE,USER]);
 await q("INSERT INTO automation_flows(id,company_id,name,created_by,config_json)VALUES($1,$3,'Private flow',$4,$5),($2,$3,'Legacy public flow',$4,'{}')",[FLOW,PUBLICFLOW,C,ADMIN,JSON.stringify({commercial_scope:{pipeline_ids:[PIPE],include_public:false}})]);
 await q("INSERT INTO automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES($1,$2,$3,'action','{\"body\":\"PRIVATE TEXT 900\"}')",[NODE,C,FLOW]);
 await policy(['view','view_opportunities']);
});
it('forbids reparenting a private node into a public flow when source management is denied',async()=>{
 await actor(USER);expect(await v("select commercial_flow_visible($1,$2,'view')",[C,FLOW])).toBe(true);expect(await v("select commercial_flow_visible($1,$2,'manage_automations')",[C,FLOW])).toBe(false);expect(await v("select commercial_flow_visible($1,$2,'manage_automations')",[C,PUBLICFLOW])).toBe(true);
 await expect(q('UPDATE automation_nodes SET flow_id=$1 WHERE id=$2 RETURNING flow_id',[PUBLICFLOW,NODE])).rejects.toThrow();
 await owner();expect(await v('select flow_id from automation_nodes where id=$1',[NODE])).toBe(FLOW);
});
it('retains a verified legacy public principal after an unrelated private pipeline is activated',async()=>{
 await q("INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,'contact',$4,'pending','{}')",[QUEUE,C,PUBLICFLOW,CONTACT]);
 await db.exec('SET ROLE service_role');expect((await v('select commercial_automation_queue_guard($1,$2)',[C,QUEUE])).allowed).toBe(true);expect((await v('select commercial_automation_database_mode($1,$2)',[C,QUEUE])).restricted).toBe(true);expect(await v('select private.commercial_flow_actor($1,$2)',[C,PUBLICFLOW])).toBe(ADMIN);
});
it('never executes an old private flow under the unreviewed creator after activation',async()=>{
 await q("INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,'contact',$4,'pending',$5)",[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
 await db.exec('SET ROLE service_role');expect(await v('select private.commercial_flow_actor($1,$2)',[C,FLOW])).toBeNull();expect((await v('select commercial_automation_queue_guard($1,$2)',[C,QUEUE])).allowed).toBe(false);
});
it('uses the verified semantic editor in both private queries and the legacy-compatible flow DTO',async()=>{
 await policy(['view','view_opportunities','create','edit','move','assign','manage_automations']);await actor(ADMIN);await q('UPDATE automation_flows SET version=coalesce(version,1)+1 WHERE id=$1',[FLOW]);
 await actor(USER);await q("UPDATE automation_nodes SET config_json='{\"action_type\":\"send_email\",\"body\":\"{{opportunity.value}}\"}' WHERE id=$1",[NODE]);await owner();
 await q("INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,'contact',$4,'pending',$5)",[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP,value:900},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
 await db.exec('SET ROLE service_role');expect(await v('select private.commercial_flow_actor($1,$2)',[C,FLOW])).toBe(USER);
 const row=await v("select commercial_automation_database($1,$2,'marketing_opportunities','select',$3,'[]')",[C,QUEUE,JSON.stringify({select:'*',filters:[{field:'id',op:'eq',value:OPP}]})]);expect(row.data[0].value).toBeNull();
 const flow=await v("select commercial_automation_database($1,$2,'automation_flows','select',$3,'[]')",[C,QUEUE,JSON.stringify({select:'*',filters:[{field:'id',op:'eq',value:FLOW}]})]);expect(flow.data[0].created_by).toBe(USER);
});

it('never drops a private scope when a dynamic descendant table lacks persisted commercial columns',async()=>{
 await policy(['view','view_opportunities','create','edit','manage_automations']);await actor(ADMIN);await q('UPDATE automation_flows SET version=coalesce(version,1)+1 WHERE id=$1',[FLOW]);await owner();
 await q("INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,'contact',$4,'pending',$5)",[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
 await db.exec('SET ROLE service_role');await expect(v("select commercial_automation_database($1,$2,'tickets','insert','{}',$3)",[C,QUEUE,JSON.stringify([{subject:'PRIVATE TEXT 900'}])])).rejects.toThrow();
 await owner();expect(Number(await v('select count(*) from tickets'))).toBe(0);
});

it('denies a nullable parent whose later deletion could strip private provenance',async()=>{
 await policy(['view','view_opportunities','create','edit','manage_automations']);await actor(ADMIN);await q('UPDATE automation_flows SET version=coalesce(version,1)+1 WHERE id=$1',[FLOW]);await owner();
 const order=id(30);await q('INSERT INTO orders(id,company_id,opportunity_id)VALUES($1,$2,$3)',[order,C,OPP]);
 await q("INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,'contact',$4,'pending',$5)",[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
 await db.exec('SET ROLE service_role');await expect(v("select commercial_automation_database($1,$2,'tickets','insert','{}',$3)",[C,QUEUE,JSON.stringify([{order_id:order,subject:'PRIVATE TEXT 900'}])])).rejects.toThrow(/Persistent commercial provenance/);
 await owner();expect(Number(await v('select count(*) from tickets'))).toBe(0);
});
it('retains the positive path through a real non-null rigid private parent and cascades its removal',async()=>{
 await policy(['view','view_opportunities','create','edit','manage_automations']);await actor(ADMIN);await q('UPDATE automation_flows SET version=coalesce(version,1)+1 WHERE id=$1',[FLOW]);await owner();
 const quote=id(31);await q('INSERT INTO quotes(id,company_id,opportunity_id,total)VALUES($1,$2,$3,900)',[quote,C,OPP]);
 await q("INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,'contact',$4,'pending',$5)",[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
 await db.exec('SET ROLE service_role');const result=await v("select commercial_automation_database($1,$2,'commercial_review_quote_children','insert','{}',$3)",[C,QUEUE,JSON.stringify([{quote_id:quote,description:'PRIVATE TEXT 900'}])]);expect(result.error).toBeNull();
 await owner();expect(Number(await v('select count(*) from commercial_review_quote_children'))).toBe(1);await q('DELETE FROM quotes WHERE id=$1',[quote]);expect(Number(await v('select count(*) from commercial_review_quote_children'))).toBe(0);
});

it('treats a sender change outside config_json as a semantic edit and changes the render proof',async()=>{
 await policy(['view','view_opportunities','create','edit','manage_automations']);await actor(ADMIN);await q('UPDATE automation_flows SET version=coalesce(version,1)+1 WHERE id=$1',[FLOW]);await owner();
 await q("INSERT INTO automation_queue(id,company_id,flow_id,entity_type,entity_id,status,context_json)VALUES($1,$2,$3,'contact',$4,'pending',$5)",[QUEUE,C,FLOW,CONTACT,JSON.stringify({payload:{opportunity_id:OPP},_commercial_scope:{pipeline_id:PIPE,calendar_id:null,opportunity_id:OPP}})]);
 const before=await v('select commercial_automation_render_fence($1,$2)',[C,QUEUE]);await actor(USER);await q("UPDATE automation_flows SET sender_email='new-sender@example.invalid' WHERE id=$1",[FLOW]);await owner();expect(await v('select private.commercial_flow_actor($1,$2)',[C,FLOW])).toBe(USER);expect(await v('select commercial_automation_render_fence($1,$2)',[C,QUEUE])).not.toEqual(before);
});
