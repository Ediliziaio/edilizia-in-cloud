/** Snapshot/guarded restore of a single synthetic browser check. No publication. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeRequest} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const C='d2000000-0000-4000-a000-000000000002',giorno='2026-12-04';assert.equal(v.companyId,C);
const s=await nativeSession(v,'admin'),headers={Authorization:'Bearer '+s.access_token,'Content-Type':'application/json','x-azienda-scheda':C};
async function rpc(name,body){const r=await nativeRequest(v,v.ports.rest,'/rpc/'+name,'POST',body,headers);assert.equal(r.status,200,'Native '+name+' refused');return JSON.parse(r.body);}
const file='work/operations-os360/native/increment08-browser-before.json';
const current=await rpc('programmazione_leggi',{p_company_id:C,p_giorno:giorno});assert.equal(current.stato,'bozza');
const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);
if(process.argv.includes('--restore')){
 const before=JSON.parse(readFileSync(file,'utf8'));assert.equal(before.companyId,C);assert.equal(before.giorno,giorno);assert.equal(current.interventi.length,before.snapshot.interventi.length+1);
 for(const row of before.snapshot.interventi)assert.equal(canonical(current.interventi.find(i=>i.id===row.id)),canonical(row),'An original intervention changed: do not overwrite');
 const extra=current.interventi.filter(i=>!before.snapshot.interventi.some(old=>old.id===i.id));assert.equal(extra.length,1);assert.equal(extra[0].orderId,'d2000000-0000-4000-b000-000000009101');assert.deepEqual(extra[0].persone,['d2000000-0000-4000-a000-000000000213']);
 await rpc('programmazione_salva',{p_company_id:C,p_giorno:giorno,p_interventi:before.snapshot.interventi,p_versione:current.versione,p_completa:true});
 const after=await rpc('programmazione_leggi',{p_company_id:C,p_giorno:giorno});assert.equal(canonical(after.interventi),canonical(before.snapshot.interventi));assert.equal(after.stato,'bozza');
 writeFileSync('work/operations-os360/increment08-browser-native-report.json',JSON.stringify({native:true,syntheticOnly:true,addedOrderId:extra[0].orderId,resourceAssigned:extra[0].persone[0],persistedBeforeRestore:true,originalInterventionsUnchanged:true,restored:true,stato:after.stato,versione:after.versione,publication:false},null,2));
 console.log(JSON.stringify({restored:true,publication:false,interventi:after.interventi.length,versione:after.versione}));
}else{
 assert.equal(current.interventi.length,2);writeFileSync(file,JSON.stringify({companyId:C,giorno,snapshot:current},null,2));console.log(JSON.stringify({snapshot:true,giorno,interventi:current.interventi.length,versione:current.versione,publication:false}));
}
