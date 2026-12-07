/** Two real PostgREST transactions race one ordered consent; isolated native fixture only. */
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeRequest,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const C='d2000000-0000-4000-a000-000000000002',owner='d2000000-0000-4000-a000-000000000010',second='d2000000-0000-4000-a000-000000001910';
assert.equal(v.companyId,C);
const ids=Object.fromEntries(['flow','node','contact','enrollment','queue'].map(key=>[key,randomUUID()]));
assert.notEqual(ids.flow,'d2000000-0000-4000-b000-000000021001');
const session=await nativeSession(v,'admin');assert.equal(session.user.id,owner);
const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url').toString());
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
const policy={schema_version:1,channel:'whatsapp_meta',mode:'approval',allowed_actions:['crea_task'],approval_ttl_minutes:60,approval_levels:[{label:'Responsabile',approver_id:owner},{label:'Titolare',approver_id:second}]};
const config={operations_policy:policy,commercial_scope:{include_public:true,pipeline_ids:[],calendar_ids:[]}};
const title='Collaudo concorrenza OS19 · '+ids.flow.slice(0,8);
const report={syntheticOnly:true,companyId:C,fixture:ids,providerCalls:false,mainDemoUntouched:true,startedAt:new Date().toISOString()};
let seeded=false,holder,work;
function actorSql(){return `DO $ctx$ BEGIN PERFORM set_config('request.jwt.claims',${quote(JSON.stringify(claims))},true);PERFORM set_config('request.jwt.claim.sub',${quote(owner)},true);PERFORM set_config('request.jwt.claim.role','authenticated',true);PERFORM set_config('request.headers',${quote(JSON.stringify({'x-azienda-scheda':C}))},true);END$ctx$;SET LOCAL ROLE authenticated;`;}
function serviceSql(){return `RESET ROLE;DO $ctx$ BEGIN PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);PERFORM set_config('request.jwt.claim.sub','',true);PERFORM set_config('request.jwt.claim.role','',true);END$ctx$;SET LOCAL ROLE service_role;`;}
function holdReceipt(){
 const child=spawn('docker',['--context','colima','exec','-i',v.databaseContainer,'psql','-X','-U','supabase_admin','-d',v.database,'-Atq','-v','ON_ERROR_STOP=1'],{stdio:['pipe','pipe','pipe']});
 let buffered='',stderr='';child.stderr.on('data',data=>{stderr+=data.toString();});
 const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>code===0?resolve():reject(new Error('Local receipt lock process failed')));});
 const ready=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('Local receipt lock was not ready')),5000);
  child.stdout.on('data',data=>{buffered+=data.toString();let at;while((at=buffered.indexOf('\n'))>=0){const line=buffered.slice(0,at);buffered=buffered.slice(at+1);try{const result=JSON.parse(line);if(result.locked===true){clearTimeout(timer);resolve(result.pid);}}catch{}}});
  child.once('error',error=>{clearTimeout(timer);reject(error);});child.once('close',()=>{clearTimeout(timer);reject(new Error('Local receipt lock ended before ready'));});
 });
 child.stdin.write(`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='5s';DO $$BEGIN PERFORM 1 FROM private.operations_approval_receipts WHERE company_id='${C}' AND queue_id='${ids.queue}' FOR UPDATE;IF NOT FOUND THEN RAISE EXCEPTION 'Synthetic receipt missing';END IF;END$$;SELECT json_build_object('locked',true,'pid',pg_backend_pid());\n`);
 let released=false;
 return {ready,release:async()=>{if(released)return;released=true;child.stdin.end('COMMIT;\n');await exited;}};
}
try{
 const raw=nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';${actorSql()}
 INSERT INTO public.marketing_contacts(id,company_id,first_name,assigned_to)VALUES('${ids.contact}','${C}','Collaudo concorrenza OS19','${owner}');
 INSERT INTO public.automation_flows(id,company_id,name,description,created_by,status,version,allow_reentry,config_json)VALUES('${ids.flow}','${C}','Collaudo concorrenza OS19','Solo verifica locale concorrente. Nessun provider e nessun effetto prima del secondo livello.','${owner}','published',1,false,${quote(JSON.stringify(config))});
 INSERT INTO public.automation_nodes(id,company_id,flow_id,node_type,config_json)VALUES('${ids.node}','${C}','${ids.flow}','action',${quote(JSON.stringify({item_id:'crea_task',titolo:title,assegnato_a:owner}))});
 ${serviceSql()}
 INSERT INTO public.automation_enrollments(id,company_id,flow_id,entity_id,entity_type,flow_version,status)VALUES('${ids.enrollment}','${C}','${ids.flow}','${ids.contact}','contact',1,'active');
 INSERT INTO public.automation_queue(id,company_id,flow_id,enrollment_id,current_node_id,entity_id,entity_type,status,context_json)VALUES('${ids.queue}','${C}','${ids.flow}','${ids.enrollment}','${ids.node}','${ids.contact}','contact','pending','{"payload":{}}');
 SELECT public.operations_approval_prepare('${C}','${ids.queue}');COMMIT;`);
 seeded=true;const proposal=JSON.parse(raw.trim());assert.equal(proposal.state,'pending');assert.equal(proposal.multilevel_schema_version,1);assert.equal(proposal.approval_levels_total,2);
 holder=holdReceipt();const holderPid=await holder.ready;
 const args={p_company:C,p_proposal:proposal.proposal_id,p_hash:proposal.hash,p_decision:'approved'};
 const headers={'Content-Type':'application/json',Authorization:'Bearer '+session.access_token,'x-azienda-scheda':C};
 // The held fixture row forces both independent HTTP requests to overlap in PG.
 work=Promise.allSettled([nativeRequest(v,v.ports.rest,'/rpc/operations_approval_decide','POST',args,headers),nativeRequest(v,v.ports.rest,'/rpc/operations_approval_decide','POST',args,headers)]);
 let waiting=[];
 const until=Date.now()+5000;
 try{
  while(Date.now()<until){
   waiting=JSON.parse(nativeSql(v,`SELECT coalesce(json_agg(pid),'[]'::json) FROM pg_stat_activity WHERE wait_event_type='Lock' AND query LIKE '%operations_approval_decide%' AND pid<>pg_backend_pid();`));
   if(waiting.length>=2)break;
   await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.equal(waiting.length,2,'Both independent decision transactions must overlap behind the fixture lock');
  report.overlap={holderPid,waitingBackendPids:waiting,independentHttpRequests:2,verified:true};
 }finally{await holder.release();}
 const settled=await work;
 assert(settled.every(result=>result.status==='fulfilled'),'Both native requests must finish without transport failure');
 const results=settled.map(result=>{const response=result.value;const body=JSON.parse(response.body.toString());return {status:response.status,changed:body.changed===true,code:body.code??null,state:body.state??null};});
 assert.equal(results.filter(result=>result.status===200&&result.changed).length,1,'Exactly one concurrent vote may be recorded');
 assert(results.some(result=>(result.status===403&&result.code==='42501')||(result.status===200&&!result.changed)),'The other request must be denied or reported unchanged');
 const state=JSON.parse(nativeSql(v,`SELECT json_build_object('state',r.state,'votes',jsonb_array_length(r.approval_steps),'voter',r.approval_steps->0->>'approver_id','proposal_status',p.status,'tasks',(SELECT count(*) FROM public.tasks t WHERE t.company_id=r.company_id AND t.contact_id='${ids.contact}'),'partial_audit',(SELECT count(*) FROM public.action_proposals_audit_log a WHERE a.company_id=r.company_id AND a.proposal_id=r.proposal_id AND a.event_data->>'waiting_for_next'='true')) FROM private.operations_approval_receipts r JOIN public.ai_action_proposals p ON p.id=r.proposal_id WHERE r.company_id='${C}' AND r.queue_id='${ids.queue}';`));
 assert.equal(state.state,'pending');assert.equal(state.votes,1);assert.equal(state.voter,owner);assert.equal(state.proposal_status,'pending');assert.equal(state.tasks,0);assert.equal(state.partial_audit,1);
 report.requests=results;report.state=state;report.pass=true;
}finally{
 if(holder)await holder.release();
 if(work)await work;
 if(seeded){
  nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='10s';${serviceSql()}
   UPDATE public.automation_enrollments SET status='paused' WHERE id='${ids.enrollment}' AND flow_id='${ids.flow}' AND company_id='${C}';
   RESET ROLE;${actorSql()}
   UPDATE public.automation_flows SET status='archived' WHERE id='${ids.flow}' AND company_id='${C}' AND created_by='${owner}' AND name='Collaudo concorrenza OS19';COMMIT;`);
  const cleanup=JSON.parse(nativeSql(v,`SELECT json_build_object('flow_status',f.status,'enrollment_status',e.status,'votes',jsonb_array_length(r.approval_steps),'audit_rows',(SELECT count(*) FROM public.action_proposals_audit_log a WHERE a.company_id=r.company_id AND a.proposal_id=r.proposal_id),'tasks',(SELECT count(*) FROM public.tasks t WHERE t.company_id=r.company_id AND t.contact_id='${ids.contact}')) FROM public.automation_flows f JOIN public.automation_enrollments e ON e.flow_id=f.id JOIN private.operations_approval_receipts r ON r.queue_id='${ids.queue}' AND r.company_id=f.company_id WHERE f.id='${ids.flow}' AND e.id='${ids.enrollment}' AND f.company_id='${C}';`));
  assert.equal(cleanup.flow_status,'archived');assert.equal(cleanup.enrollment_status,'paused');assert.equal(cleanup.tasks,0);report.cleanup=cleanup;
 }
 report.completedAt=new Date().toISOString();writeFileSync('work/operations-os360/increment19-concurrent-native.json',JSON.stringify(report,null,2));
}
console.log(JSON.stringify({pass:report.pass,overlappingTransactions:report.overlap.waitingBackendPids.length,successfulVotes:report.state.votes,tasks:report.state.tasks,flowArchived:report.cleanup.flow_status==='archived',enrollmentPaused:report.cleanup.enrollment_status==='paused',auditPreserved:report.cleanup.audit_rows>=2,providerCalls:false}));
