/** Native isolated synthetic demonstration. Never resets receipts or existing definitions. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const company='d2000000-0000-4000-a000-000000000002',actor='d2000000-0000-4000-a000-000000000010';assert.equal(v.companyId,company);await nativeSession(v,'admin');
const base=readFileSync('dev/operations-os360-local/seed-approval-preview.sql','utf8');
assert(base.includes('000000007101'));assert(base.includes('"approval_ttl_minutes":1440'));
const cases=[{prefix:'018',title:'Demo OS18 · Verificare materiali prima del lavoro',notes:'Proposta sintetica da confermare singolarmente. Non crea acquisti e non invia messaggi.'},{prefix:'0181',title:'Demo OS18 · Ricontattare il fornitore',notes:'Seconda proposta indipendente: puoi rifiutarla lasciando confermata la prima.'}];
const generation=process.argv.includes('--new-demo')?'019':'018';
const ids=[],heads=[],tails=[];
const flowId=`d2000000-0000-4000-b000-000000${generation}301`;
const existing=JSON.parse(nativeSql(v,`select jsonb_build_object('flows',(select count(*) from automation_flows where id='${flowId}'),'receipts',(select count(*) from private.operations_approval_receipts where snapshot->>'flow_id'='${flowId}'))`));
if(existing.flows){assert.equal(existing.receipts,2,'Fixture parziale: non modificare definizioni in corso');console.log('Fixture sintetica già presente, nessuna modifica');process.exit(0);}
for(let i=0;i<cases.length;i++){
 const item=cases[i];
 // Keep the existing canonical native seed shape and guards; only substitute synthetic IDs/content.
 const map=i===0?{'007101':'018301','007102':'018302','007103':'018303','007108':'018308','007111':'018311','007112':'018312'}:{'007101':'018301','007102':'018402','007103':'018403','007108':'018408','007111':'018411','007112':'018412'};
 let sql=base.replace(/000000(007101|007102|007103|007108|007111|007112)/g,(_,n)=>'000000'+map[n]);
 sql=sql.replaceAll('OS 360 · Conferma attività','OS 360 · Approvazioni selettive Meta').replaceAll('Verificare richiesta cliente · prova conferme OS',item.title).replaceAll('Azione sintetica locale: controllare i dettagli prima di assegnare il lavoro.',item.notes).replaceAll('393330000000',i===0?'393330018000':'393330018100').replace('"approval_ttl_minutes":1440','"approval_ttl_minutes":1440,"approver_ids":["'+actor+'"]');
 sql=sql.replaceAll('000000018','000000'+generation).replaceAll('OS 360 · Approvazioni selettive Meta','Richieste operative · approvazioni Meta');
 sql=sql.replace('BEGIN;','').replace('COMMIT;','');const split=sql.indexOf('RESET ROLE;');assert(split>0);heads.push('RESET ROLE;'+sql.slice(0,split));tails.push(sql.slice(split));ids.push({queue:(`d2000000-0000-4000-b000-000000${map['007112']}`).replace('000000018','000000'+generation),title:item.title});
}
nativeSql(v,'BEGIN;'+heads.join('\n')+tails.join('\n')+'COMMIT;');
const report={syntheticOnly:true,companyId:company,flowId,approvers:[actor],cases:ids,channel:'whatsapp_meta',actions:['crea_task'],noMetaSenderConfigured:true,externalCalls:false};writeFileSync('work/operations-os360/native/selective-approvals-preview.json',JSON.stringify(report,null,2));console.log(JSON.stringify({syntheticOnly:true,proposals:2,flowId:report.flowId,externalCalls:false}));
