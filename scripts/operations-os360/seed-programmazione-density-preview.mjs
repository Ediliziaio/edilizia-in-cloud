/** Four synthetic draft interventions, only if the day does not already exist. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeRequest} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const companyId='d2000000-0000-4000-a000-000000000002',giorno='2026-12-02';assert.equal(v.companyId,companyId);
const s=await nativeSession(v,'admin'),headers={Authorization:'Bearer '+s.access_token,'Content-Type':'application/json','x-azienda-scheda':companyId};
async function rpc(name,body){const r=await nativeRequest(v,v.ports.rest,'/rpc/'+name,'POST',body,headers);assert.equal(r.status,200,'Native '+name+' refused');return JSON.parse(r.body);}
const before=await rpc('programmazione_leggi',{p_company_id:companyId,p_giorno:giorno});let report={companyId,giorno,syntheticOnly:true,publication:false,notifications:false};
if(before.esiste){report={...report,preserved:true,interventions:before.interventi.length};}
else{
 const persone=['d2000000-0000-4000-a000-000000000212','d2000000-0000-4000-a000-000000000213'];
 const examples=[['Verifica del supporto','08:00','09:00','Controllare le superfici prima della posa. Esempio locale.'],['Preparazione delle superfici','09:15','10:15','Proteggere le zone di passaggio. Esempio locale.'],['Protezioni e accessi','10:30','11:30','Predisporre protezioni e percorsi di accesso. Esempio locale.'],['Controllo finale del cantiere','13:00','14:00','Verificare pulizia e protezioni prima di chiudere. Esempio locale.']];
 const interventi=examples.map(([nome,inizio,fine,note],n)=>{const a=n<2;return{id:`d2000000-0000-4000-b000-${String(13000+n).padStart(12,'0')}`,tipo:'commessa',orderId:a?'d2000000-0000-4000-a000-000000000020':'d2000000-0000-4000-b000-000000008020',codice:a?'OS360-LOCAL-A':'DEMO-OS-COPERTURA',titolo:'Demo · '+nome,indirizzo:a?'Luogo dimostrativo Milano':'Luogo dimostrativo Monza',faseId:a?'d2000000-0000-4000-b000-000000011101':'d2000000-0000-4000-b000-000000011102',inizio,fine,persone,capoId:persone[0],mezzi:['d2000000-0000-4000-b000-000000010010'],servono:2,richiede:[],esterni:[],note};});
 await rpc('programmazione_salva',{p_company_id:companyId,p_giorno:giorno,p_interventi:interventi,p_versione:before.versione,p_completa:true});const after=await rpc('programmazione_leggi',{p_company_id:companyId,p_giorno:giorno});assert.equal(after.stato,'bozza');assert.equal(after.interventi.length,4);assert.deepEqual(after.interventi.map(i=>i.id),interventi.map(i=>i.id));report={...report,created:true,interventions:4,version:after.versione};
}
writeFileSync('work/operations-os360/native/density-preview.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
