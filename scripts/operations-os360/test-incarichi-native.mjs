/** Existing production reader, real GoTrue/RLS. Read-only synthetic local test. */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {writeFileSync} from 'node:fs';
import {build} from 'esbuild';
import {createClient} from '@supabase/supabase-js';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeToken} from '../../dev/operations-os360-local/native-runtime.mjs';
const runtime=loadNativeRuntime();assertNativeIsolation(runtime);
const C=runtime.companyId,foreign='d2000000-0000-4000-a000-000000000003';
const code=(await build({stdin:{contents:'export {leggiCantieri} from "./src/hooks/useAssegnazioniCantieri.ts";',resolveDir:process.cwd()},bundle:true,format:'cjs',platform:'node',packages:'external',write:false,logLevel:'silent',alias:{'@':resolve('src')},plugins:[{name:'native-client-and-unused-ui-hooks',setup(b){
 b.onResolve({filter:/integrations\/supabase\/client(?:\.ts)?$/},()=>({path:'client',namespace:'native'}));
 b.onLoad({filter:/.*/,namespace:'native'},()=>({contents:'export const supabase = nativeClient;',loader:'js'}));
 b.onResolve({filter:/(?:contexts\/AuthContext|hooks\/(?:usePermissions|useEffectiveCompanyId|useOperai))(?:\.tsx?)?$/},()=>({path:'unused-hooks',namespace:'unused'}));
 b.onLoad({filter:/.*/,namespace:'unused'},()=>({contents:'export const useAuth=()=>{};export const usePermissions=()=>{};export const useEffectiveCompanyId=()=>{};export const chiaviOperai={tutti:[]};',loader:'js'}));
 }}]})).outputFiles[0].text;
const filters={ricerca:'',stato:'aperte',solo:'',persona_id:''},checks=[];
function check(label,pass){assert.ok(pass,label);checks.push({label,ok:true});}
for(const actor of ['admin','readonly']){
 const s=await nativeSession(runtime,actor),client=createClient('http://127.0.0.1:8086/__os360',nativeToken(runtime,'anon'),{global:{headers:{Authorization:'Bearer '+s.access_token}},auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
 const module={exports:{}};new Function('nativeClient','module','exports','require',code)(client,module,module.exports,createRequire(import.meta.url));
 const controller=new AbortController();const data=await module.exports.leggiCantieri(C,filters,0,controller.signal);
 check(actor+': current authorized rows from real RPC',data.cantieri.length>0&&data.totale>=data.cantieri.length);
 check(actor+': no other-tenant order',data.cantieri.every(c=>c.id!=='d2000000-0000-4000-a000-000000000021'));
 check(actor+': no economic or medical columns',data.cantieri.every(c=>!Object.keys(c).some(k=>/salary|cost|prezzo|medic|patolog/i.test(k))));
 const page=await module.exports.leggiCantieri(C,filters,50,new AbortController().signal);
 check(actor+': actual empty page retains server total',page.cantieri.length===0&&page.totale===data.totale);
 let denied=false;try{await module.exports.leggiCantieri(foreign,filters,0,new AbortController().signal);}catch(e){denied=e.code==='42501'||e.code==='P0001'||/azienda|consentit|permission|access/i.test(e.message??'');}
 check(actor+': foreign company denied',denied);
 const aborted=new AbortController();aborted.abort();await assert.rejects(module.exports.leggiCantieri(C,filters,0,aborted.signal),e=>e.name==='AbortError');check(actor+': aborted read cannot return a DTO',true);
}
writeFileSync('work/operations-os360/increment07-incarichi-native-report.json',JSON.stringify({passed:true,actualProductionReader:true,genuineGoTrue:true,nativeRLS:true,syntheticOnly:true,businessWrites:false,checks},null,2));
console.log(JSON.stringify({ok:true,checks:checks.length,actualProductionReader:true,genuineGoTrue:true,businessWrites:false}));
