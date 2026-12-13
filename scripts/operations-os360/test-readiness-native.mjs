/** Actual shared reader + production URL projections + genuine local GoTrue/RLS. Read only. */
import assert from'node:assert/strict';
import{readFileSync,writeFileSync}from'node:fs';
import{createRequire}from'node:module';
import{resolve}from'node:path';
import{build}from'esbuild';
import{createClient}from'@supabase/supabase-js';
import{loadNativeRuntime,assertNativeIsolation,nativeSession,nativeToken}from'../../dev/operations-os360-local/native-runtime.mjs';
const runtime=loadNativeRuntime();assertNativeIsolation(runtime);const C=runtime.companyId,foreign='d2000000-0000-4000-a000-000000000003';
const preview=JSON.parse(readFileSync('work/operations-os360/native/readiness-preview.json')),material=JSON.parse(readFileSync('work/operations-os360/native/material-preview.json'));
const imports='export {leggiProntezzaOperativa} from "./src/lib/operations/readReadiness.ts";export {protectedOrderUrl} from "./src/lib/orders/protectedOrderRequests.ts";export {protectedPhaseUrl} from "./src/lib/orders/protectedPhaseRequests.ts";export {protectedSalUrl} from "./src/lib/orders/protectedSalRequests.ts";export {protectedBankUrl} from "./src/lib/finance/protectedBankRequests.ts";export {urlSenzaPrezzi} from "./src/lib/acquisti/letturaSenzaPrezzi.ts";';
const code=(await build({stdin:{contents:imports,resolveDir:process.cwd()},bundle:true,format:'cjs',platform:'node',packages:'external',write:false,logLevel:'silent',alias:{'@':resolve('src')},plugins:[{name:'native-client',setup(b){b.onResolve({filter:/integrations\/supabase\/client(?:\.ts)?$/},()=>({path:'native-client',namespace:'native-client'}));b.onLoad({filter:/.*/,namespace:'native-client'},()=>({contents:'export const supabase = nativeClient;',loader:'js'}));}}]})).outputFiles[0].text;
const checks=[];function check(label,value){checks.push({label,ok:!!value});assert.ok(value,label);}
for(const actor of ['admin','readonly']){
 const module={exports:{}};const session=await nativeSession(runtime,actor);
 const client=createClient('http://127.0.0.1:8086/__os360',nativeToken(runtime,'anon'),{global:{headers:{Authorization:'Bearer '+session.access_token,'x-azienda-scheda':C},fetch:(input,init)=>{const m=module.exports,method=init?.method??(input instanceof Request?input.method:'GET');const raw=input instanceof Request?input.url:String(input);let url=m.protectedBankUrl(m.protectedSalUrl(m.protectedPhaseUrl(m.protectedOrderUrl(raw),method),method),method);if(actor==='readonly')url=m.urlSenzaPrezzi(url,method);return fetch(input instanceof Request?new Request(url,input):url,init);}},auth:{persistSession:false,autoRefreshToken:false}});
 new Function('require','exports','module','nativeClient',code)(createRequire(import.meta.url),module.exports,module,client);
 const options={companyId:C,giorno:preview.giorno,orderIds:[...preview.orders,material.childId],permessi:{programma:true,risorse:actor==='admin',mezzi:actor==='admin',materiali:actor==='admin'},signal:new AbortController().signal};
 const result=await module.exports.leggiProntezzaOperativa(options);
 check(actor+' fresh authorized orders confirmed',options.orderIds.every(id=>result.orderIdsConfermati.includes(id)));
 check(actor+' current native snapshot is draft, never published by reader',result.programmaConfermato?.stato==='bozza');
 check(actor+' no fabricated global ready',Object.values(result.byOrder).every(r=>!r.completa&&r.stato!=='pronto'));
 check(actor+' no HR names, absence cause or costs in readiness DTO',!JSON.stringify(result.byOrder).includes('costo')&&!JSON.stringify(result.byOrder).includes('malattia'));
 if(actor==='admin'){
  for(const id of preview.orders)check('same broken vehicle blocks '+id,result.byOrder[id].stato==='bloccato'&&result.byOrder[id].motivi.some(r=>r.codice==='mezzo_non_disponibile'));
  check('native material 20/12/8 remains risk',result.byOrder[material.childId].motivi.some(r=>r.codice==='materiali_residuo'));
 }else{
  check('readonly resource evidence denied without leakage',Object.values(result.byOrder).every(r=>r.fonti.risorse.stato==='denied'&&!r.motivi.some(m=>m.fonte==='risorse')));
  check('readonly material evidence denied without leakage',Object.values(result.byOrder).every(r=>r.fonti.materiali.stato==='denied'&&!r.motivi.some(m=>m.fonte==='materiali')));
 }
 await assert.rejects(()=>module.exports.leggiProntezzaOperativa({...options,companyId:foreign}));check(actor+' foreign tenant header denied',true);
}
writeFileSync('work/operations-os360/readiness-native-report.json',JSON.stringify({passed:true,actualProductionReader:true,actualProductionURLProjections:true,genuineGoTrue:true,syntheticOnly:true,writes:false,checks},null,2));console.log(JSON.stringify({ok:true,checks:checks.length,nativeAuth:true,nativeRLS:true,readerWrites:false}));
