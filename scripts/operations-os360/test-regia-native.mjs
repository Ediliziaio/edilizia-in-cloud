/** Actual production agenda reader + real native Auth/RLS. No hosted/project mocks. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {createClient} from '@supabase/supabase-js';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeToken} from '../../dev/operations-os360-local/native-runtime.mjs';
const runtime=loadNativeRuntime();assertNativeIsolation(runtime);const C=runtime.companyId,foreign='d2000000-0000-4000-a000-000000000003';
const start=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome'}).format(new Date());const end=new Date(start+'T12:00:00Z');end.setUTCDate(end.getUTCDate()+13);const finish=end.toISOString().slice(0,10);
const code=(await build({stdin:{contents:'export {leggiFonteAgenda} from "./src/lib/regia/agendaOperativa.ts";export {protectedOrderUrl} from "./src/lib/orders/protectedOrderRequests.ts";export {protectedPhaseUrl} from "./src/lib/orders/protectedPhaseRequests.ts";export {protectedSalUrl} from "./src/lib/orders/protectedSalRequests.ts";export {protectedBankUrl} from "./src/lib/finance/protectedBankRequests.ts";export {urlSenzaPrezzi} from "./src/lib/acquisti/letturaSenzaPrezzi.ts";',resolveDir:process.cwd()},bundle:true,format:'cjs',platform:'node',packages:'external',write:false,logLevel:'silent',alias:{'@':resolve('src')},plugins:[{name:'native-client',setup(b){b.onResolve({filter:/integrations\/supabase\/client(?:\.ts)?$/},()=>({path:'native-client',namespace:'native-client'}));b.onLoad({filter:/.*/,namespace:'native-client'},()=>({contents:'export const supabase = nativeClient;',loader:'js'}));}}]})).outputFiles[0].text;
const reports=[];
for(const actor of ['admin','readonly']){
 const module={exports:{}};const s=await nativeSession(runtime,actor),client=createClient('http://127.0.0.1:8086/__os360',nativeToken(runtime,'anon'),{global:{headers:{Authorization:'Bearer '+s.access_token,'x-azienda-scheda':C},fetch:(input,init)=>{const m=module.exports,method=init?.method??(input instanceof Request?input.method:'GET');const raw=input instanceof Request?input.url:String(input);let url=m.protectedBankUrl(m.protectedSalUrl(m.protectedPhaseUrl(m.protectedOrderUrl(raw),method),method),method);if(actor==='readonly')url=m.urlSenzaPrezzi(url,method);return fetch(input instanceof Request?new Request(url,input):url,init);}},auth:{persistSession:false,autoRefreshToken:false}});
 new Function('require','exports','module','nativeClient',code)(createRequire(import.meta.url),module.exports,module,client);
 for(const source of ['lavoro','merce','appuntamento']){
  const result=await module.exports.leggiFonteAgenda(C,start,finish,source,true);
  assert.equal(result.truncated,false);assert.ok(result.eventi.every(e=>e.tipo===source&&e.giorno>=start&&e.giorno<=finish));
  assert.ok(result.eventi.every(e=>e.orderId!=='d2000000-0000-4000-a000-000000000021'));
  if(source==='lavoro')assert.ok(result.eventi.some(e=>e.riferimento==='DEMO-OS-COPERTURA'));
  if(source==='merce'&&actor==='admin')assert.ok(result.eventi.some(e=>e.dettaglio?.includes('12 pz Pannelli dimostrativi')));
  if(source==='merce'&&actor==='readonly')assert.equal(result.eventi.length,0,'Native purchasing RLS remains denied to this restricted fixture');
  reports.push({actor,source,rows:result.eventi.length,ok:true});
 }
 await assert.rejects(()=>module.exports.leggiFonteAgenda(foreign,start,finish,'lavoro',true));reports.push({actor,wrongTenantDenied:true});
}
console.log(JSON.stringify({nativeAuth:true,actualProductionReader:true,actualProductionURLProjections:true,syntheticOnly:true,checks:reports}));
