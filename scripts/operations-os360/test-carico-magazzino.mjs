/** Increment 24: «Merce ricevuta» from the real load in the warehouse to the task.
 * A real stock movement (insert into warehouse_movements as administrator) → DB producer
 * fire_stock_movement_automation → enrollment (stock_movement type, now accepted) → real worker →
 * task with product, quantity and destination. Counter-checks: return from a job and unload produce nothing.
 * Synthetic data; at the end movements, test tasks and flow removed/archived. No providers. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {FLOW_TEMPLATES} from '../../src/lib/flow-templates.ts';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql,nativeToken} from '../../dev/operations-os360-local/native-runtime.mjs';

const v=loadNativeRuntime();assertNativeIsolation(v);const C='d2000000-0000-4000-a000-000000000002';const ORIGIN='http://127.0.0.1:8086';
const ITEM='d2000000-0000-4000-b000-000000009103',ORDER='d2000000-0000-4000-b000-000000008020';
const stamp=Date.now().toString(16).slice(-8);
const id=n=>`e24${stamp.slice(0,5)}-${stamp.slice(5,8)}0-4000-a000-${String(n).padStart(12,'0')}`;
const quote=s=>"'"+String(s).replaceAll("'","''")+"'",json=x=>quote(JSON.stringify(x));
const q=sql=>nativeSql(v,sql).trim();
const admin=await nativeSession(v,'admin');const ADMIN=admin.user.id;
const claims=JSON.parse(Buffer.from(admin.access_token.split('.')[1],'base64url').toString());
const as=sql=>`SELECT set_config('request.jwt.claims',${json(claims)},true),set_config('request.jwt.claim.sub',${quote(ADMIN)},true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.headers',${json({'x-azienda-scheda':C})},true);SET LOCAL ROLE authenticated;SELECT public.os360_request_guard();${sql}RESET ROLE;`;
const t=FLOW_TEMPLATES.find(x=>x.id==='t51-merce-arrivata');assert(t,'template T51');
const F=id(10),TRIG=id(11),ACT=id(12),M_OK=id(20),M_RIENTRO=id(21),M_SCARICO=id(22);
const qty0=Number(q(`select quantity from warehouse_stock where id='${ITEM}';`));
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';${as(`
INSERT INTO automation_flows(id,company_id,name,description,created_by,status,version,allow_reentry,category,config_json)VALUES('${F}','${C}','Collaudo OS24 · Merce arrivata','Collaudo locale.','${ADMIN}','draft',1,true,'magazzino',${json({template_id:t.id,commercial_scope:{include_public:true,pipeline_ids:[],calendar_ids:[]}})});
INSERT INTO automation_nodes(id,company_id,flow_id,node_type,position_x,position_y,label,config_json)VALUES('${TRIG}','${C}','${F}','trigger',250,50,'Merce caricata',${json(t.nodes[0].configJson)}),('${ACT}','${C}','${F}','action',250,220,'Controllo merce',${json({...t.nodes[1].configJson,assegnato_a:ADMIN})});
INSERT INTO automation_connections(company_id,flow_id,from_node_id,to_node_id)VALUES('${C}','${F}','${TRIG}','${ACT}');
UPDATE automation_flows SET status='published' WHERE id='${F}';`)}COMMIT;`);
async function tick(){let last='';for(let i=0;i<8;i++){const r=await fetch(ORIGIN+'/__os360/functions/v1/process-automation',{method:'POST',headers:{Authorization:'Bearer '+nativeToken(v,'service_role'),'Content-Type':'application/json','x-internal-cron-secret':v.jwtSecret},body:JSON.stringify({action:'process_queue'})});last=r.status+' '+(await r.text()).slice(0,100);if(r.ok)return;await new Promise(ok=>setTimeout(ok,2000));}assert.fail('Worker: '+last);}
const tasks=()=>JSON.parse(q(`select coalesce(jsonb_agg(title order by title),'[]') from tasks where company_id='${C}' and created_at>now()-interval '10 minutes' and title like 'Merce arrivata:%Piastrelle di prova%';`));
const before=tasks().length;
try{
 // Real load for the job, return from site, unload: as the warehouse does them (performed by the administrator).
 nativeSql(v,`INSERT INTO warehouse_movements(id,company_id,stock_item_id,movement_type,quantity,performed_by,order_id,notes,rientro_commessa,da_prelievo,valorizza_medio,costo_provvisorio)VALUES
('${M_OK}','${C}','${ITEM}','carico',12,'${ADMIN}','${ORDER}','Collaudo OS24 carico',false,false,false,false),
('${M_RIENTRO}','${C}','${ITEM}','carico',3,'${ADMIN}','${ORDER}','Collaudo OS24 rientro',true,false,false,false),
('${M_SCARICO}','${C}','${ITEM}','scarico',2,'${ADMIN}','${ORDER}','Collaudo OS24 scarico',false,false,false,false);`);
 const ev=JSON.parse(q(`select jsonb_build_object('carico',(select count(*) from automation_trigger_events where trigger_event='stock_received' and entity_id='${M_OK}'),'rientro',(select count(*) from automation_trigger_events where trigger_event='stock_received' and entity_id='${M_RIENTRO}'),'scarico',(select count(*) from automation_trigger_events where trigger_event='stock_received' and entity_id='${M_SCARICO}'),'payload',(select payload from automation_trigger_events where trigger_event='stock_received' and entity_id='${M_OK}'));`));
 assert.equal(ev.carico,1,'un evento per il carico');assert.equal(ev.rientro,0,'il rientro dal cantiere non è merce arrivata');assert.equal(ev.scarico,0,'lo scarico non è merce arrivata');
 assert.equal(ev.payload.destinazione,'commessa DEMO-OS-COPERTURA');assert.equal(ev.payload.prodotto,'Demo · Piastrelle di prova');
 for(let i=0;i<4;i++)await tick();
 const enroll=Number(q(`select count(*) from automation_enrollments where flow_id='${F}' and entity_type='stock_movement' and entity_id='${M_OK}';`));
 assert.equal(enroll,1,'il carico avvia il flusso (tipo stock_movement accettato)');
 const after=tasks();assert.equal(after.length-before,1,'una attività: '+JSON.stringify(after));
 const title=after.find(x=>x.includes('12 pz'));assert(title,'quantità e unità nel titolo: '+JSON.stringify(after));
 assert.equal(title,'Merce arrivata: 12 pz di Demo · Piastrelle di prova per commessa DEMO-OS-COPERTURA · controllare e sistemare');
 for(let i=0;i<2;i++)await tick();assert.equal(tasks().length-before,1,'nessun doppione al secondo giro');
 const report={pass:true,stamp,event:ev.payload,title,cases:['real load → one event with product/unit/destination','return from job: no event','unload: no event','stock_movement enrollment accepted','one task with filled title','second worker run: no duplicates']};
 writeFileSync('work/operations-os360/increment24-carico-magazzino.json',JSON.stringify(report,null,2));
 console.log('PASS increment24 goods received end to end');console.log(title);
}finally{
 // Clean demo: test movements removed and stock restored, task removed, flow to the bin.
 nativeSql(v,`BEGIN;SET LOCAL session_replication_role=replica;
DELETE FROM warehouse_movements WHERE id IN ('${M_OK}','${M_RIENTRO}','${M_SCARICO}');
UPDATE warehouse_stock SET quantity=${qty0} WHERE id='${ITEM}';
DELETE FROM tasks WHERE company_id='${C}' AND created_at>now()-interval '15 minutes' AND title LIKE 'Merce arrivata:%Piastrelle di prova%';
UPDATE automation_flows SET status='archived',deleted_at=now() WHERE id='${F}';COMMIT;`);
}
