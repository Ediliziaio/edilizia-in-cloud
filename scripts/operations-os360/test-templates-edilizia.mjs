/** Construction templates T47–T50 end to end: real producer → real worker → task with filled variables.
 * - T47 installation date: DB trigger fire_order_automation (order with expected_date).
 * - T49 expense due: real periodic producer (check-scheduled-triggers, cost_due).
 * - T50 weekly round: real periodic producer (cron_weekly, only on Mondays).
 * - T48 staff document: the producer is hr-check-scadenze (not available in the lab): the event is
 *   written with the same shape the function sends (entity employee, payload documento.*). Declared.
 * Synthetic data labelled OS23; at the end flows archived and test tasks removed. No providers. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {FLOW_TEMPLATES} from '../../src/lib/flow-templates.ts';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql,nativeToken} from '../../dev/operations-os360-local/native-runtime.mjs';
import {nativeEdges} from '../../dev/operations-os360-local/native-edges.mjs';

const v=loadNativeRuntime();assertNativeIsolation(v);const C='d2000000-0000-4000-a000-000000000002';const ORIGIN='http://127.0.0.1:8086';
const stamp=Date.now().toString(16).slice(-8);
const id=n=>`e23${stamp.slice(0,5)}-${stamp.slice(5,8)}0-4000-a000-${String(n).padStart(12,'0')}`;
const quote=s=>"'"+String(s).replaceAll("'","''")+"'",json=x=>quote(JSON.stringify(x));
const q=sql=>nativeSql(v,sql).trim();
const admin=await nativeSession(v,'admin');const ADMIN=admin.user.id;
const claims=JSON.parse(Buffer.from(admin.access_token.split('.')[1],'base64url').toString());
const as=sql=>`SELECT set_config('request.jwt.claims',${json(claims)},true),set_config('request.jwt.claim.sub',${quote(ADMIN)},true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.headers',${json({'x-azienda-scheda':C})},true);SET LOCAL ROLE authenticated;SELECT public.os360_request_guard();${sql}RESET ROLE;`;
const T=Object.fromEntries(['t47-data-posa-preparazione','t48-documento-personale-scadenza','t49-spesa-in-scadenza','t50-giro-settimanale-cantieri'].map(k=>[k,FLOW_TEMPLATES.find(t=>t.id===k)]));
for(const [k,t] of Object.entries(T))assert(t,'template mancante '+k);

// Flows from the templates, assigned to the administrator, published (normal engine, no approvals).
const flows={};let n=10;const sql=[];
for(const [key,t] of Object.entries(T)){
 const F=id(n++);flows[key]=F;const ids={};for(const node of t.nodes)ids[node.id]=id(n++);
 sql.push(`INSERT INTO automation_flows(id,company_id,name,description,created_by,status,version,allow_reentry,category,config_json)VALUES('${F}','${C}',${quote('Collaudo OS23 · '+t.nome)},'Collaudo locale modelli edilizia.','${ADMIN}','draft',1,false,${quote(t.categoria)},${json({template_id:t.id,commercial_scope:{include_public:true,pipeline_ids:[],calendar_ids:[]}})});`);
 sql.push(`INSERT INTO automation_nodes(id,company_id,flow_id,node_type,position_x,position_y,label,config_json)VALUES ${t.nodes.map(node=>`('${ids[node.id]}','${C}','${F}',${quote(node.nodeType)},${node.posX},${node.posY},${quote(node.label)},${json(node.nodeType==='action'?{...node.configJson,assegnato_a:ADMIN}:node.configJson)})`).join(',')};`);
 sql.push(`INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id)VALUES ${t.connections.map(c=>`('${C}','${F}','${ids[c.fromId]}','${ids[c.toId]}')`).join(',')};`);
 sql.push(`UPDATE automation_flows SET status='published' WHERE id='${F}';`);
}
const ORDER=id(1),COST=id(2),CUSTOMER=id(3),EMPLOYEE=id(4);
const startTasks=Number(q(`select count(*) from tasks where company_id='${C}';`));
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='20s';${as(sql.join('\n'))}COMMIT;`);
const edges=await nativeEdges(v,ORIGIN,['check-scheduled-triggers']);
async function producer(){const r=await edges('check-scheduled-triggers',new Request(ORIGIN+'/__os360/functions/v1/check-scheduled-triggers',{method:'POST',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),'Content-Type':'application/json','x-internal-cron-secret':v.jwtSecret},body:'{}'}));const t=await r.text();assert.equal(r.status,200,t.slice(0,200));}
async function tick(){let last='';for(let i=0;i<8;i++){const r=await fetch(ORIGIN+'/__os360/functions/v1/process-automation',{method:'POST',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),'Content-Type':'application/json','x-internal-cron-secret':v.jwtSecret},body:JSON.stringify({action:'process_queue'})});last=r.status+' '+(await r.text()).slice(0,100);if(r.ok)return;await new Promise(ok=>setTimeout(ok,2000));}assert.fail('Worker: '+last);}
let report={};
try{
 // T47: real producer (order trigger with installation date).
 nativeSql(v,`BEGIN;${as(`INSERT INTO profiles(id,company_id,first_name,last_name,email,is_business,business_name,portal_disabled,is_blocked)VALUES('${CUSTOMER}','${C}','Cliente','OS23','os23-${stamp}@example.invalid',true,'Cliente sintetico OS23',true,true);
INSERT INTO orders(id,company_id,customer_id,description,order_code,assigned_to,workflow_kind,expected_date)VALUES('${ORDER}','${C}','${CUSTOMER}','Collaudo OS23 · posa','OS23-${stamp}','${ADMIN}','commessa',(now() AT TIME ZONE 'Europe/Rome')::date+5);
INSERT INTO company_costs(id,company_id,name,amount,due_date,is_paid)VALUES('${COST}','${C}','Collaudo OS23 · fornitore ponteggi',1250,(now() AT TIME ZONE 'Europe/Rome')::date+3,false);`)}COMMIT;`);
 // T48: event written in the shape of hr-check-scadenze (declared simulated producer).
 nativeSql(v,`INSERT INTO automation_trigger_events(company_id,trigger_event,entity_id,entity_type,payload)VALUES('${C}','hr_document_expiring','${EMPLOYEE}','employee',${json({'documento.titolo':'Formazione lavori in quota','documento.scadenza':'2026-12-20','documento.giorni_rimanenti':13,'documento.categoria':'formazione','dipendente.nome':'Mario Collaudo'})});`);
 // T49/T50: real periodic producer.
 await producer();
 for(let i=0;i<4;i++)await tick();
 const tasks=q(`select coalesce(jsonb_agg(title order by title),'[]') from tasks where company_id='${C}' and created_at>now()-interval '10 minutes' and title like any(array['%OS23-${stamp}%','%Mario Collaudo%','%fornitore ponteggi%','Giro settimanale:%']);`);
 const list=JSON.parse(tasks);
 const posa=list.filter(t=>t.includes(`OS23-${stamp}`));
 assert.equal(posa.length,2,'T47: due attività per la posa: '+JSON.stringify(list));
 assert(posa.every(t=>/\d{4}-\d{2}-\d{2}/.test(t)),'T47: data della posa riempita');
 assert(list.some(t=>t.includes('Formazione lavori in quota di Mario Collaudo (scade il 2026-12-20)')),'T48: variabili del documento riempite');
 assert(list.some(t=>t.includes('Collaudo OS23 · fornitore ponteggi · 1250')),'T49: nome e importo riempiti');
 const giro=list.filter(t=>t.startsWith('Giro settimanale:'));assert(giro.length>=1,'T50: attività del lunedì');
 assert(list.every(t=>!t.includes('{{')),'nessuna variabile lasciata vuota tra graffe');
 // Second run of producer and worker: nothing doubled.
 await producer();for(let i=0;i<2;i++)await tick();
 const again=JSON.parse(q(`select coalesce(jsonb_agg(title order by title),'[]') from tasks where company_id='${C}' and created_at>now()-interval '10 minutes' and title like any(array['%OS23-${stamp}%','%Mario Collaudo%','%fornitore ponteggi%','Giro settimanale:%']);`));
 assert.equal(again.length,list.length,'il secondo giro non raddoppia');
 report={pass:true,stamp,producers:{T47:'trigger DB reale',T48:'evento con la forma di hr-check-scadenze (simulato, dichiarato)',T49:'check-scheduled-triggers reale',T50:'check-scheduled-triggers reale (lunedì)'},tasks:list};
 writeFileSync('work/operations-os360/increment23-templates-edilizia.json',JSON.stringify(report,null,2));
 console.log('PASS increment23 construction templates end to end');console.log(list.join('\n'));
}finally{
 // Test flows to the bin; test tasks and data removed, so the demo stays clean.
 nativeSql(v,`BEGIN;SET LOCAL session_replication_role=replica;
DELETE FROM tasks WHERE company_id='${C}' AND created_at>now()-interval '15 minutes' AND title LIKE ANY(ARRAY['%OS23-${stamp}%','%Mario Collaudo%','%fornitore ponteggi%','Giro settimanale:%']);
DELETE FROM company_costs WHERE id='${COST}';
UPDATE orders SET deleted_at=now() WHERE id='${ORDER}';
UPDATE automation_flows SET status='archived',deleted_at=now() WHERE id IN (${Object.values(flows).map(quote).join(',')});COMMIT;`);
 edges.close();
}
