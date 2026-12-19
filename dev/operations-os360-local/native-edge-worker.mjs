import {parentPort,workerData} from 'node:worker_threads';
import {pathToFileURL} from 'node:url';
const env=workerData.env,handlers={},background=new Set();let name;
globalThis.Deno={env:{get:key=>env[key]},serve:callback=>{handlers[name]=callback;return{}},connect:()=>{throw new Error('Connessioni esterne disabilitate nel collaudo')},connectTls:()=>{throw new Error('Connessioni esterne disabilitate nel collaudo')}};
globalThis.EdgeRuntime={waitUntil:promise=>{background.add(promise);Promise.resolve(promise).catch(()=>{}).finally(()=>background.delete(promise));}};
const originalFetch=globalThis.fetch;globalThis.fetch=(input,init)=>{const u=new URL(input instanceof Request?input.url:String(input));if(u.origin!==workerData.origin)return Promise.reject(new Error('Collaudo isolato: nessun provider esterno'));return originalFetch(input,init);};
// Supabase applies RLS and native receipts; provider actions are additionally network-blocked.
for(const entry of workerData.entries){name=entry.name;await import(pathToFileURL(entry.path).href);}
parentPort.postMessage({ready:true});
parentPort.on('message',async message=>{try{const handler=handlers[message.name];if(!handler)throw new Error('Handler locale non disponibile');const request=new Request(message.url,{method:message.method,headers:message.headers,body:message.body?Buffer.from(message.body):undefined});const response=await handler(request);parentPort.postMessage({id:message.id,status:response.status,headers:[...response.headers],body:new Uint8Array(await response.arrayBuffer())});}catch{parentPort.postMessage({id:message.id,status:503,headers:[['Content-Type','application/json']],body:new TextEncoder().encode(JSON.stringify({message:'Handler locale non disponibile; nessuna chiamata a provider esterni.'}))});}});
