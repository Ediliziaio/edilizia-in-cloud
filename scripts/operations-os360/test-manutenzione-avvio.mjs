/** Increment 24b: the two maintenance events now start the flows. Events written exactly as
 * check-scheduled-triggers writes them (entity manutenzione / contratto_manutenzione), real worker,
 * flow with an internal task (no sending to the customer: in the lab it would be blocked anyway).
 * At the end tasks removed and flows archived. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql,nativeToken} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const C='d2000000-0000-4000-a000-000000000002';const ORIGIN='http://127.0.0.1:8086';
const stamp=Date.now().toString(16).slice(-8);const id=n=>`e25${stamp.slice(0,5)}-${stamp.slice(5,8)}0-4000-a000-${String(n).padStart(12,'0')}`;
const quote=s=>"'"+String(s).replaceAll("'","''")+"'",json=x=>quote(JSON.stringify(x));const q=s=>nativeSql(v,s).trim();
const admin=await nativeSession(v,'admin');const ADMIN=admin.user.id;
const claims=JSON.parse(Buffer.from(admin.access_token.split('.')[1],'base64url').toString());
const as=sql=>`SELECT set_config('request.jwt.claims',${json(claims)},true),set_config('request.jwt.claim.sub',${quote(ADMIN)},true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.headers',${json({'x-azienda-scheda':C})},true);SET LOCAL ROLE authenticated;SELECT public.os360_request_guard();${sql}RESET ROLE;`;
const casi=[{key:'manutenzione',trigger:'manutenzione_in_scadenza',event:'manutenzione_scheduled',type:'manutenzione',payload:{piano_id:id(31),titolo:'Collaudo OS25 caldaia',prossima_scadenza:'2026-12-20',giorni_alla_scadenza:13},titolo:'Prenotare manutenzione: {{titolo}} entro il {{prossima_scadenza}}'},
 {key:'contratto',trigger:'contratto_manutenzione_in_scadenza',event:'contratto_manut_expiring',type:'contratto_manutenzione',payload:{contratto_id:id(32),nome:'Collaudo OS25 contratto annuale',canone:480},titolo:'Proporre il rinnovo: {{nome}} ({{canone}} €)'}];
const sql=[];let n=10;for(const c of casi){c.F=id(n++);c.T=id(n++);c.A=id(n++);c.E=id(n++);
 sql.push(`INSERT INTO automation_flows(id,company_id,name,description,created_by,status,version,allow_reentry,config_json)VALUES('${c.F}','${C}','Collaudo OS25 · ${c.key}','Collaudo locale.','${ADMIN}','draft',1,true,${json({commercial_scope:{include_public:true,pipeline_ids:[],calendar_ids:[]}})});
INSERT INTO automation_nodes(id,company_id,flow_id,node_type,position_x,position_y,label,config_json)VALUES('${c.T}','${C}','${c.F}','trigger',250,50,'Evento',${json({trigger_type:c.trigger,item_id:c.trigger})}),('${c.A}','${C}','${c.F}','action',250,220,'Attività',${json({action_type:'crea_task',item_id:'crea_task',titolo:c.titolo,assegnato_a:ADMIN,priorita:'media',scadenza_giorni:3})});
INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id)VALUES('${C}','${c.F}','${c.T}','${c.A}');
UPDATE automation_flows SET status='published' WHERE id='${c.F}';`);}
nativeSql(v,`BEGIN;${as(sql.join('\n'))}COMMIT;`);
async function tick(){let last='';for(let i=0;i<8;i++){const r=await fetch(ORIGIN+'/__os360/functions/v1/process-automation',{method:'POST',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),'Content-Type':'application/json','x-internal-cron-secret':v.jwtSecret},body:JSON.stringify({action:'process_queue'})});last=r.status;if(r.ok)return;await new Promise(ok=>setTimeout(ok,2000));}assert.fail('Worker: '+last);}
try{
 for(const c of casi)nativeSql(v,`INSERT INTO automation_trigger_events(company_id,trigger_event,entity_id,entity_type,payload)VALUES('${C}','${c.event}','${c.E}','${c.type}',${json(c.payload)});`);
 for(let i=0;i<4;i++)await tick();
 const res={};
 for(const c of casi){
  res[c.key]={iscrizioni:Number(q(`select count(*) from automation_enrollments where flow_id='${c.F}' and entity_type='${c.type}';`)),
   compiti:JSON.parse(q(`select coalesce(jsonb_agg(title),'[]') from tasks where company_id='${C}' and created_at>now()-interval '10 minutes' and title like '%Collaudo OS25%';`))};
  assert.equal(res[c.key].iscrizioni,1,`${c.key}: il flusso si avvia (tipo ${c.type} accettato)`);
 }
 const titoli=res.contratto.compiti;
 assert(titoli.includes('Prenotare manutenzione: Collaudo OS25 caldaia entro il 2026-12-20'),'compito manutenzione: '+JSON.stringify(titoli));
 assert(titoli.includes('Proporre il rinnovo: Collaudo OS25 contratto annuale (480 €)'),'compito contratto: '+JSON.stringify(titoli));
 writeFileSync('work/operations-os360/increment24b-manutenzione.json',JSON.stringify({pass:true,stamp,res,producer:'eventi con la forma esatta di check-scheduled-triggers (dichiarato)'},null,2));
 console.log('PASS increment24b maintenance events start flows');console.log(titoli.join('\n'));
}finally{
 nativeSql(v,`BEGIN;SET LOCAL session_replication_role=replica;DELETE FROM tasks WHERE company_id='${C}' AND created_at>now()-interval '15 minutes' AND title LIKE '%Collaudo OS25%';UPDATE automation_flows SET status='archived',deleted_at=now() WHERE id IN (${casi.map(c=>quote(c.F)).join(',')});COMMIT;`);
}
