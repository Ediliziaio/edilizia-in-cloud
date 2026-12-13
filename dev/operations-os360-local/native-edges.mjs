import {Worker} from 'node:worker_threads';
import {resolve} from 'node:path';
import {nativeToken} from './native-runtime.mjs';
export async function nativeEdges(runtime,origin,names=['process-automation','whatsapp-send']){
 const pending=new Map();let sequence=0;let worker;
 const ready=new Promise((resolveReady,reject)=>{
  worker=new Worker(new URL('./native-edge-worker.mjs',import.meta.url),{execArgv:process.execArgv.filter(arg=>!arg.startsWith('--input-type')),workerData:{origin,entries:names.map(name=>({name,path:resolve(`work/operations-os360/native/edges/${name}.mjs`)})),env:{SUPABASE_URL:origin+'/__os360',SUPABASE_ANON_KEY:nativeToken(runtime,'anon'),SUPABASE_SERVICE_ROLE_KEY:nativeToken(runtime,'service_role'),INTERNAL_CRON_SECRET:runtime.jwtSecret,ENVIRONMENT:'local',DENO_ENV:'development'}}});
  worker.on('message',m=>{if(m.ready)resolveReady();else if(pending.has(m.id)){const slot=pending.get(m.id);pending.delete(m.id);clearTimeout(slot.timer);slot.resolve(new Response(m.body,{status:m.status,headers:m.headers}));}});
  worker.once('error',reject);worker.on('exit',()=>{for(const slot of pending.values()){clearTimeout(slot.timer);slot.reject(new Error('Worker locale arrestato'));}pending.clear();});
 });await ready;
 const invoke=async(name,req)=>{const id=++sequence,body=['GET','HEAD'].includes(req.method)?undefined:new Uint8Array(await req.arrayBuffer());return new Promise((resolveResponse,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(new Error('Esito Edge locale da verificare; nessun retry automatico della richiesta utente'));},45000);pending.set(id,{resolve:resolveResponse,reject,timer});worker.postMessage({id,name,url:req.url,method:req.method,headers:[...req.headers],body});});};
 invoke.close=()=>worker.terminate();invoke.tick=()=>invoke('process-automation',new Request(origin+'/__os360/functions/v1/process-automation',{method:'POST',headers:{Authorization:'Bearer '+nativeToken(runtime,'service_role'),'Content-Type':'application/json','x-internal-cron-secret':runtime.jwtSecret},body:JSON.stringify({action:'process_queue'})}));return invoke;
}
