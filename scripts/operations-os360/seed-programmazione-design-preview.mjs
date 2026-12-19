/** Additional clearly synthetic drafts. Never overwrites an existing day. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeRequest} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const C='d2000000-0000-4000-a000-000000000002';assert.equal(v.companyId,C);
const s=await nativeSession(v,'admin'),headers={Authorization:'Bearer '+s.access_token,'Content-Type':'application/json','x-azienda-scheda':C};
async function rpc(name,body){const r=await nativeRequest(v,v.ports.rest,'/rpc/'+name,'POST',body,headers);assert.equal(r.status,200,'Native '+name+' refused');return JSON.parse(r.body);}
const orderA='d2000000-0000-4000-a000-000000000020',orderB='d2000000-0000-4000-b000-000000008020';
const people=['d2000000-0000-4000-a000-000000000212','d2000000-0000-4000-a000-000000000213'];
const days=[['2026-12-01',orderA,'Demo · Rilievo e preparazione del cantiere','08:00','11:30'],['2026-12-03',orderB,'Demo · Organizzazione delle lavorazioni in copertura','09:00','12:00']];
const result=[];
for(const [index,[giorno,orderId,titolo,inizio,fine]] of days.entries()){
 const before=await rpc('programmazione_leggi',{p_company_id:C,p_giorno:giorno});
 if(before.esiste){result.push({giorno,preserved:true});continue;}
 const intervento={id:`d2000000-0000-4000-b000-${String(12000+index).padStart(12,'0')}`,tipo:'commessa',orderId,codice:orderId===orderA?'OS360-LOCAL-A':'DEMO-OS-COPERTURA',titolo,indirizzo:orderId===orderA?'Luogo dimostrativo Milano':'Luogo dimostrativo Monza',faseId:null,inizio,fine,persone:people,capoId:people[0],mezzi:[],servono:2,richiede:[],esterni:[],note:'Esempio locale dimostrativo · programma in bozza, nessuna presenza rilevata'};
 await rpc('programmazione_salva',{p_company_id:C,p_giorno:giorno,p_interventi:[intervento],p_versione:before.versione,p_completa:true});
 const after=await rpc('programmazione_leggi',{p_company_id:C,p_giorno:giorno});assert.equal(after.stato,'bozza');assert.equal(after.interventi.length,1);assert.equal(after.interventi[0].id,intervento.id);
 result.push({giorno,created:true,stato:after.stato,versione:after.versione});
}
writeFileSync('work/operations-os360/native/design-preview.json',JSON.stringify({companyId:C,syntheticOnly:true,publication:false,notifications:false,days:result},null,2));
console.log(JSON.stringify({native:true,syntheticOnly:true,publication:false,days:result}));
