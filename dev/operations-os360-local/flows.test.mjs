import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {setupFlows,readFlows,writeFlowSettings,FLOW_ID} from './flows.mjs';
import {COMPANY,ACTOR} from './fixture.mjs';
const {default:pg}=await import(new URL('../../work/commercial-access/postgres-tool/node_modules/pg/lib/index.js',import.meta.url));
pg.types.setTypeParser(1184,v=>v);
const db=new pg.Client({host:'127.0.0.1',port:6547,user:'postgres',password:'isolated-os360-only',database:'os360_demo_local'});await db.connect();after(()=>db.end());
test('native flow settings fixture stays isolated and draft-only',async t=>{
 await db.query('BEGIN');try{
  await setupFlows(db);await db.query('SET LOCAL ROLE authenticated');
  const context=async(user=ACTOR,company=COMPANY)=>db.query("SELECT set_config('test.user',$1,true),set_config('test.company',$2,true)",[user,company]);await context();
  const params=flow=>new URLSearchParams({id:'eq.'+flow.id,company_id:'eq.'+COMPANY,updated_at:'eq.'+flow.updated_at});
  const [original]=await readFlows(db,'automation_flows',new URLSearchParams({id:'eq.'+FLOW_ID}));
  await t.test('reads persisted Meta draft graph under authenticated RLS',async()=>{assert.equal(original.status,'draft');assert.equal(original.config_json.operations_policy.channel,'whatsapp_meta');assert.equal((await readFlows(db,'automation_nodes',new URLSearchParams({flow_id:'eq.'+FLOW_ID}))).length,2);assert.equal((await readFlows(db,'automation_connections',new URLSearchParams({flow_id:'eq.'+FLOW_ID}))).length,1);});
  await t.test('updates a policy with real CAS and bumps its native version',async()=>{const config={...original.config_json,operations_policy:{...original.config_json.operations_policy,mode:'simulation'}};const [updated]=await writeFlowSettings(db,params(original),{config_json:config,version:original.version+1});assert.equal(updated.version,original.version+1);assert.equal(updated.config_json.operations_policy.mode,'simulation');assert.notEqual(updated.updated_at,original.updated_at);});
  await t.test('rejects stale CAS and incorrect next version without overwriting',async()=>{assert.deepEqual(await writeFlowSettings(db,params(original),{timezone:'UTC',version:original.version+1}),[]);const [current]=await readFlows(db,'automation_flows',new URLSearchParams());assert.deepEqual(await writeFlowSettings(db,params(current),{timezone:'UTC',version:current.version+2}),[]);assert.equal((await readFlows(db,'automation_flows',new URLSearchParams()))[0].timezone,'Europe/Rome');});
  await t.test('rejects a foreign tenant and foreign actor through native RLS',async()=>{await context(ACTOR,crypto.randomUUID());assert.deepEqual(await readFlows(db,'automation_flows',new URLSearchParams()),[]);assert.deepEqual(await writeFlowSettings(db,params(original),{timezone:'UTC',version:original.version+1}),[]);await context(crypto.randomUUID(),COMPANY);assert.deepEqual(await readFlows(db,'automation_flows',new URLSearchParams()),[]);await context();await assert.rejects(writeFlowSettings(db,new URLSearchParams({...Object.fromEntries(params(original)),company_id:'eq.'+crypto.randomUUID()}),{version:2}),/azienda/);});
  await t.test('rejects publish at both transport adapter and PostgreSQL grants',async()=>{await assert.rejects(writeFlowSettings(db,params(original),{status:'published',version:2}),/pubblicazione/);await db.query('SAVEPOINT denied_publish');await assert.rejects(db.query("UPDATE public.automation_flows SET status='published' WHERE id=$1",[FLOW_ID]),/permission denied/);await db.query('ROLLBACK TO SAVEPOINT denied_publish');assert.equal((await readFlows(db,'automation_flows',new URLSearchParams()))[0].status,'draft');});
  await t.test('cannot insert nodes or bypass read resource whitelist',async()=>{await assert.rejects(readFlows(db,'automation_enrollments',new URLSearchParams()),/Risorsa/);await db.query('SAVEPOINT denied_node');await assert.rejects(db.query("INSERT INTO public.automation_nodes(id,flow_id,company_id,node_type)VALUES($1,$2,$3,'action')",[crypto.randomUUID(),FLOW_ID,COMPANY]),/permission denied/);await db.query('ROLLBACK TO SAVEPOINT denied_node');});
 }finally{await db.query('ROLLBACK');}
});
