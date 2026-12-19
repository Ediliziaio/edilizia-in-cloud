/** Increment 22: the two periodic catalog presets (site-overdue, task-overdue) end to end.
 * Real periodic producer (check-scheduled-triggers) + real worker (process-automation) + two native
 * approvals with GoTrue sessions. Synthetic data, committed (the edge functions use their own
 * connections), clearly labelled; at the end the test flows are archived (bin). No providers. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {createOperationsPreset} from '../../src/lib/automations/operationsCatalog.ts';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql,nativeToken} from '../../dev/operations-os360-local/native-runtime.mjs';
import {nativeEdges} from '../../dev/operations-os360-local/native-edges.mjs';

const v=loadNativeRuntime();assertNativeIsolation(v);const C='d2000000-0000-4000-a000-000000000002';assert.equal(v.companyId,C);
const ORIGIN='http://127.0.0.1:8086';
const stamp=Date.now().toString(16).slice(-8);
const id=n=>`e22${stamp.slice(0,5)}-${stamp.slice(5,8)}0-4000-a000-${String(n).padStart(12,'0')}`;
const ORDER=id(1),TASK=id(2),F_SITE=id(10),F_TASK=id(20),CUSTOMER=id(3);
const quote=s=>"'"+String(s).replaceAll("'","''")+"'",json=x=>quote(JSON.stringify(x));
const admin=await nativeSession(v,'admin');const ADMIN=admin.user.id;
const claims=a=>JSON.parse(Buffer.from(a.access_token.split('.')[1],'base64url').toString());
const as=(a,sql)=>`SELECT set_config('request.jwt.claims',${json(claims(a))},true),set_config('request.jwt.claim.sub',${quote(a.user.id)},true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.headers',${json({'x-azienda-scheda':C})},true);SET LOCAL ROLE authenticated;${sql}RESET ROLE;`;
const levels=[{label:'Controllo ufficio',approver_id:'d2000000-0000-4000-a000-000000001910'},{label:'Conferma finale',approver_id:'d2000000-0000-4000-a000-000000001911'}];
const q=sql=>nativeSql(v,sql).trim();
const one=sql=>JSON.parse(q(sql));

// 1. Fixture: late job, overdue task, two flows from the catalog presets, with two approvals.
function flowSql(flowId,presetId,name,TRIG,NODE){
 const preset=createOperationsPreset(presetId,ADMIN);
 const cfg={...preset.initialConfig,commercial_scope:{include_public:true,pipeline_ids:[],calendar_ids:[]},operations_policy:{...preset.initialConfig.operations_policy,mode:'approval',approval_ttl_minutes:1440,approval_levels:levels}};
 const nodes=preset.template.nodes.map((n,i)=>`('${i===0?TRIG:NODE}','${C}','${flowId}',${quote(n.nodeType)},${n.posX},${n.posY},${quote(n.label)},${json(n.configJson)})`).join(',');
 return {taskTitle:preset.template.nodes[1].configJson.titolo,sql:`INSERT INTO automation_flows(id,company_id,name,description,created_by,status,version,allow_reentry,config_json)VALUES('${flowId}','${C}',${quote(name)},'Collaudo locale OS22: catalogo periodico, nessun invio.','${ADMIN}','draft',1,false,${json(cfg)});
INSERT INTO automation_nodes(id,company_id,flow_id,node_type,position_x,position_y,label,config_json)VALUES ${nodes};
INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id)VALUES('${C}','${flowId}','${TRIG}','${NODE}');
UPDATE automation_flows SET status='published' WHERE id='${flowId}';`};
}
const titoli=()=>one(`select jsonb_build_object('site',(select count(*) from tasks where company_id='${C}' and title=${quote(site.taskTitle)}),'task',(select count(*) from tasks where company_id='${C}' and title=${quote(task.taskTitle)}),'withDue',(select count(*) from tasks where company_id='${C}' and title in (${quote(site.taskTitle)},${quote(task.taskTitle)}) and due_date is not null));`);
const site=flowSql(F_SITE,'site-overdue','Collaudo OS22 · Cantiere oltre la fine',id(11),id(12)),task=flowSql(F_TASK,'task-overdue','Collaudo OS22 · Attività scaduta',id(21),id(22));
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='20s';${as(admin,`SELECT public.os360_request_guard();
INSERT INTO profiles(id,company_id,first_name,last_name,email,is_business,business_name,portal_disabled,is_blocked)VALUES('${CUSTOMER}','${C}','Cliente','OS22','os22-${stamp}@example.invalid',true,'Cliente sintetico OS22',true,true);
INSERT INTO orders(id,company_id,customer_id,description,order_code,assigned_to,workflow_kind,work_start_date,work_end_date)VALUES('${ORDER}','${C}','${CUSTOMER}','Collaudo OS22 · cantiere oltre la fine','OS22-${stamp}','${ADMIN}','commessa',(now() AT TIME ZONE 'Europe/Rome')::date-10,(now() AT TIME ZONE 'Europe/Rome')::date-1);
INSERT INTO tasks(id,company_id,title,status,due_date,assigned_to,created_by)VALUES('${TASK}','${C}','Collaudo OS22 · attività scaduta','da_fare',(now() AT TIME ZONE 'Europe/Rome')::date-1,'${ADMIN}','${ADMIN}');
${site.sql}${task.sql}`)}COMMIT;`);
// Publishing stamps the activation; here we simulate it happened yesterday (Rome time).
const stamp0=one(`select jsonb_build_object('site',(select config_json ? 'operations_attivo_dal' from automation_flows where id='${F_SITE}'),'task',(select config_json ? 'operations_attivo_dal' from automation_flows where id='${F_TASK}'));`);
assert.deepEqual(stamp0,{site:true,task:true},'la pubblicazione registra la data di attivazione');
// The date can't be edited by users (trigger): here the lab changes it with triggers paused for this statement only.
nativeSql(v,`BEGIN;SET LOCAL session_replication_role=replica;UPDATE automation_flows SET config_json=jsonb_set(config_json,'{operations_attivo_dal}',to_jsonb((((now() AT TIME ZONE 'Europe/Rome')::date-1)::timestamp+interval '12 hours') AT TIME ZONE 'Europe/Rome')) WHERE id in ('${F_SITE}','${F_TASK}');COMMIT;`);
// Counter-check: a normal edit of the date is reverted by the database.
nativeSql(v,`UPDATE automation_flows SET config_json=jsonb_set(config_json,'{operations_attivo_dal}','"2020-01-01T00:00:00Z"') WHERE id='${F_TASK}';`);
assert.notEqual(q(`select config_json->>'operations_attivo_dal' from automation_flows where id='${F_TASK}';`),'2020-01-01T00:00:00Z','la data di attivazione non si modifica a mano');

const base=titoli();
// 2. Real periodic producer, twice: one event per entity.
const edges=await nativeEdges(v,ORIGIN,['check-scheduled-triggers']);
async function producer(){const r=await edges('check-scheduled-triggers',new Request(ORIGIN+'/__os360/functions/v1/check-scheduled-triggers',{method:'POST',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),'Content-Type':'application/json','x-internal-cron-secret':v.jwtSecret},body:'{}'}));const text=await r.text();assert.equal(r.status,200,'Produttore periodico: '+text.slice(0,200));return JSON.parse(text);}
// The lab's worker also runs on its own every minute: if it's busy, wait and retry.
async function tick(){let last='';for(let i=0;i<8;i++){const r=await fetch(ORIGIN+'/__os360/functions/v1/process-automation',{method:'POST',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),'Content-Type':'application/json','x-internal-cron-secret':v.jwtSecret},body:JSON.stringify({action:'process_queue'})});last=r.status+' '+(await r.text()).slice(0,120);if(r.ok)return;await new Promise(ok=>setTimeout(ok,2000));}assert.fail('Worker locale non disponibile: '+last);}
const events=()=>one(`select jsonb_build_object('site',(select count(*) from automation_trigger_events where company_id='${C}' and trigger_event='site_overdue' and entity_id='${ORDER}'),'task',(select count(*) from automation_trigger_events where company_id='${C}' and trigger_event='task_overdue' and entity_id='${TASK}'));`);
try{
 await producer();await producer();
 const ev=events();assert.equal(ev.site,1,'site_overdue: un solo evento');assert.equal(ev.task,1,'task_overdue: un solo evento');

 // 3. Worker: one request per flow, the first approver is up.
 await tick();await tick();
 const receipts=()=>one(`select coalesce(jsonb_agg(jsonb_build_object('flow',q.flow_id,'state',r.state,'pid',r.proposal_id,'hash',r.snapshot_hash,'entity',q.entity_id) order by q.flow_id),'[]') from private.operations_approval_receipts r join automation_queue q on q.id=r.queue_id where q.flow_id in ('${F_SITE}','${F_TASK}') and q.entity_id in ('${ORDER}','${TASK}');`);
 // No backlog: only delays that started from activation (yesterday) onwards.
 const backlog=one(`select jsonb_build_object('vecchi',(select count(*) from automation_queue q where q.flow_id in ('${F_SITE}','${F_TASK}') and (q.entity_id::text in (select id::text from tasks where company_id='${C}' and due_date<(now() AT TIME ZONE 'Europe/Rome')::date-1) or q.entity_id::text in (select id::text from orders where company_id='${C}' and work_end_date<(now() AT TIME ZONE 'Europe/Rome')::date-1))),'totale',(select count(*) from private.operations_approval_receipts r join automation_queue q on q.id=r.queue_id where q.flow_id in ('${F_SITE}','${F_TASK}')),'arretrato',(select count(*) from tasks where company_id='${C}' and due_date<(now() AT TIME ZONE 'Europe/Rome')::date-1 and status not in ('completata','completato','completed','done','fatto','annullata')));`);
 assert.equal(backlog.vecchi,0,'nessuna richiesta per l’arretrato già scaduto');assert(backlog.arretrato>0,'la prova ha senso solo con arretrato presente');
 let rs=receipts();assert.equal(rs.length,2,'una richiesta per il cantiere e una per l’attività di prova: '+JSON.stringify({rs,ev,backlog}));assert(rs.every(r=>r.state==='pending'));
 const turns=Number(q(`select count(*) from notifications where type='operations_approval_turn' and user_id='d2000000-0000-4000-a000-000000001910' and entity_id in (${rs.map(r=>quote(r.pid)).join(',')});`));assert.equal(turns,2,'avviso al primo approvatore per entrambe');
 assert.deepEqual(titoli(),base,'nessuna attività prima delle conferme');

 // 4. Two approvals for each request, real sessions.
 for(const key of ['approver2','approver3']){const s=await nativeSession(v,key);
  for(const r of rs)nativeSql(v,`BEGIN;${as(s,`SELECT public.operations_approval_decide('${C}','${r.pid}',${quote(r.hash)},'approved');`)}COMMIT;`);}
 rs=receipts();assert(rs.every(r=>r.state==='approved'),'entrambe approvate');

 // 5. Worker: one task per request.
 await tick();await tick();
 const now=titoli();const created={site:now.site-base.site,task:now.task-base.task,withDue:now.withDue-base.withDue};
 assert.equal(created.site,1,'una attività per il cantiere');assert.equal(created.task,1,'una attività per l’attività scaduta');
 assert.equal(created.withDue,0,'le attività create non hanno scadenza: non possono scadere a loro volta');

 // 6. No loops: producer and worker again, nothing new.
 await producer();await tick();await tick();
 const after=events();assert.deepEqual(after,ev,'nessun nuovo evento sulle stesse entità');
 const newTaskEvents=Number(q(`select count(*) from automation_trigger_events where company_id='${C}' and trigger_event='task_overdue' and entity_id in (select id::text from tasks where company_id='${C}' and title in (${quote(site.taskTitle)},${quote(task.taskTitle)}));`));
 assert.equal(newTaskEvents,0,'le attività create non generano altri eventi');
 assert.equal(receipts().length,2,'nessuna nuova richiesta');
 assert.equal(Number(q(`select count(*) from private.operations_approval_receipts r join automation_queue q on q.id=r.queue_id where q.flow_id in ('${F_SITE}','${F_TASK}');`)),backlog.totale,'nessuna richiesta in più al secondo giro');
 const report={pass:true,syntheticOnly:true,providerCalls:false,stamp,orderId:ORDER,taskId:TASK,flows:[F_SITE,F_TASK],events:ev,created,backlog,cases:['activation date cannot be edited by hand','publish stamps activation; backlog from before activation left out','producer emits once per entity (two runs)','worker opens one request per flow, first approver notified','no task before approvals','two real approvals per request','one task per request, without due date','second producer run and worker: no new events, requests or tasks']};
 writeFileSync('work/operations-os360/increment22-catalog-periodic.json',JSON.stringify(report,null,2));
 console.log('PASS increment22 catalog periodic presets end to end');
}finally{
 // Test flows to the bin (archived) and any requests still open voided without alerts: the demo stays clean.
 nativeSql(v,`BEGIN;SET LOCAL session_replication_role=replica;
CREATE TEMP TABLE os22 ON COMMIT DROP AS SELECT r.proposal_id,r.queue_id FROM private.operations_approval_receipts r JOIN automation_queue q ON q.id=r.queue_id WHERE q.flow_id in ('${F_SITE}','${F_TASK}') AND r.state='pending';
DELETE FROM notifications WHERE entity_id IN (SELECT proposal_id FROM os22) AND type LIKE 'operations_approval_%';
UPDATE private.operations_approval_receipts SET state='invalid' WHERE proposal_id IN (SELECT proposal_id FROM os22);
UPDATE ai_action_proposals SET status='expired' WHERE id IN (SELECT proposal_id FROM os22) AND status='pending';
UPDATE automation_queue SET status='cancelled' WHERE flow_id in ('${F_SITE}','${F_TASK}') AND status='pending';
UPDATE automation_flows SET status='archived',deleted_at=now() WHERE id in ('${F_SITE}','${F_TASK}');
-- La commessa di prova al cestino: non deve comparire fra i cantieri della demo.
UPDATE orders SET deleted_at=now() WHERE id='${ORDER}';
-- L'attività scaduta di prova e quelle nate dai flussi: non devono restare tra le priorità della demo.
DELETE FROM tasks WHERE company_id='${C}' AND (id='${TASK}' OR created_at>now()-interval '15 minutes' AND title ILIKE '%Collaudo OS22%');COMMIT;`);
 edges.close();
}
