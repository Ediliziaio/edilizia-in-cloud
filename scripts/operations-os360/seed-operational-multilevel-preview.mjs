/** Native source event -> existing worker -> ordered proposal. Synthetic data only. */
import assert from 'node:assert/strict';
import {writeFileSync,chmodSync} from 'node:fs';
import {createOperationsPreset} from '../../src/lib/automations/operationsCatalog.ts';
import {PRIVATE,loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql,nativeToken} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const C='d2000000-0000-4000-a000-000000000002';assert.equal(v.companyId,C);
const id=n=>`d2000000-0000-4000-b000-${String(n).padStart(12,'0')}`,F=id(21001),ORDER=id(21020),PHASE_OFF=id(21030),PHASE_ON=id(21031),CUSTOMER=id(21008),NODE=id(21003),TRIGGER=id(21002);
if(Number(nativeSql(v,`select count(*) from automation_flows where id='${F}';`).trim())){console.log('Fixture già presente: nessuna definizione o decisione modificata');process.exit(0);}
const session=await nativeSession(v,'admin'),claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url').toString());
const preset=createOperationsPreset('phase-completed',session.user.id),quote=s=>"'"+String(s).replaceAll("'","''")+"'",json=v=>quote(JSON.stringify(v));
const cfg={...preset.initialConfig,commercial_scope:{include_public:true,pipeline_ids:[],calendar_ids:[]}};
const auth=`SELECT set_config('request.jwt.claims',${json(claims)},true),set_config('request.jwt.claim.sub',${quote(session.user.id)},true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.headers',${json({'x-azienda-scheda':C})},true);SET LOCAL ROLE authenticated;SELECT public.os360_request_guard();`;
const nodes=preset.template.nodes.map((n,i)=>`('${i===0?TRIGGER:NODE}','${C}','${F}',${quote(n.nodeType)},${n.posX},${n.posY},${quote(n.label)},${json(n.configJson)})`).join(',');
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';${auth}
INSERT INTO profiles(id,company_id,first_name,last_name,email,is_business,business_name,portal_disabled,is_blocked)VALUES('${CUSTOMER}','${C}','Cliente','OS19','os19-order@example.invalid',true,'Cliente sintetico OS19',true,true);
INSERT INTO orders(id,company_id,customer_id,description,order_code,assigned_to,workflow_kind)VALUES('${ORDER}','${C}','${CUSTOMER}','Demo OS19 · Passaggio di fase e approvazioni','OS19-FASE','${session.user.id}','commessa');
INSERT INTO order_work_phases(id,company_id,order_id,name,status)VALUES('${PHASE_OFF}','${C}','${ORDER}','Demo · Verifica modalità disattivata','da_iniziare'),('${PHASE_ON}','${C}','${ORDER}','Demo · Fase da approvare in due passaggi','da_iniziare');
INSERT INTO automation_flows(id,company_id,name,description,created_by,status,version,allow_reentry,config_json)VALUES('${F}','${C}','Dopo una fase · prima ufficio, poi conferma finale','Solo collaudo locale sintetico: crea un’attività interna dopo due conferme, nessun invio.','${session.user.id}','draft',1,true,${json(cfg)});
INSERT INTO automation_nodes(id,company_id,flow_id,node_type,position_x,position_y,label,config_json)VALUES ${nodes};
INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id)VALUES('${C}','${F}','${TRIGGER}','${NODE}');
UPDATE automation_flows SET status='published' WHERE id='${F}';
UPDATE order_work_phases SET status='completata' WHERE id='${PHASE_OFF}';COMMIT;`);
async function tick(){const r=await fetch('http://127.0.0.1:8086/__os360/functions/v1/process-automation',{method:'POST',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),'Content-Type':'application/json','x-internal-cron-secret':v.jwtSecret},body:JSON.stringify({action:'process_queue'})});assert(r.ok,'Worker locale non disponibile');await r.text();}
await tick();
const off=JSON.parse(nativeSql(v,`select jsonb_build_object('events',(select count(*) from automation_trigger_events where company_id='${C}' and trigger_event='site_phase_completed' and payload->>'phase_id'='${PHASE_OFF}'),'processed',(select bool_and(processed) from automation_trigger_events where company_id='${C}' and payload->>'phase_id'='${PHASE_OFF}'),'enrollments',(select count(*) from automation_enrollments where flow_id='${F}'));`));assert.equal(off.events,1);assert.equal(off.processed,true);assert.equal(off.enrollments,0);
const levels=[{label:'Controllo ufficio',approver_id:session.user.id},{label:'Conferma finale',approver_id:'d2000000-0000-4000-a000-000000001910'}];cfg.operations_policy={...cfg.operations_policy,mode:'approval',approval_ttl_minutes:1440,approval_levels:levels};
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';${auth}UPDATE automation_flows SET config_json=${json(cfg)},version=2 WHERE id='${F}' AND company_id='${C}' AND version=1;UPDATE order_work_phases SET status='completata' WHERE id='${PHASE_ON}';COMMIT;`);
await tick();await tick();
const on=JSON.parse(nativeSql(v,`select jsonb_build_object('events',(select count(*) from automation_trigger_events where company_id='${C}' and trigger_event='site_phase_completed' and payload->>'phase_id'='${PHASE_ON}'),'enrollments',(select count(*) from automation_enrollments where flow_id='${F}'),'receipts',(select count(*) from private.operations_approval_receipts where snapshot->>'flow_id'='${F}' and state='pending'),'tasks',(select count(*) from tasks where company_id='${C}' and order_id='${ORDER}'),'receiptPhase',(select snapshot->'context'->'payload'->>'phase_id' from private.operations_approval_receipts where snapshot->>'flow_id'='${F}'));`));assert.equal(on.events,1);assert.equal(on.enrollments,1);assert.equal(on.receipts,1);assert.equal(on.tasks,0);assert.equal(on.receiptPhase,PHASE_ON);
const report={syntheticOnly:true,companyId:C,flowId:F,orderId:ORDER,phaseId:PHASE_ON,levels,off,on,templateId:preset.template.id,workerOriginal:true,providerCalls:false};writeFileSync('work/operations-os360/native/multilevel-preview.json',JSON.stringify(report,null,2));
v.flowId=F;for(const actor of v.actors)if(['approver2','approver3'].includes(actor.key))actor.route='/azienda/marketing/automazioni/'+F;writeFileSync(PRIVATE,JSON.stringify(v,null,2),{mode:0o600});chmodSync(PRIVATE,0o600);console.log(JSON.stringify(report));
