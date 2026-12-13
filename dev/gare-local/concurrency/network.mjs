import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

// Test-only reverse proxy. It never binds outside loopback or forwards remotely.
export async function faultNetwork() {
 const events=[];let fault=null;let barrier=null;
 const server=createServer(async(req,res)=>{
  try {
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const body=Buffer.concat(chunks);const url=new URL(req.url,'http://127.0.0.1');
   const match={method:req.method,path:url.pathname,query:url.searchParams,body:body.toString('utf8')};
   // The isolated document workers must not interrupt an unrelated AI job at
   // startup. That recovery is outside this upload/save test's write scope.
   if(req.method==='PATCH'&&url.pathname==='/rest/v1/gare_ai_jobs'){
    events.push({at:Date.now(),action:'blocked-unscoped-startup-write'});
    res.writeHead(403,{'Content-Type':'application/json'});res.end('{"message":"Worker QA: modifica globale dei job non consentita"}');return;
   }
   if(req.method==='POST'&&url.pathname.startsWith('/storage/v1/object/gare-private/'))events.push({at:Date.now(),path:decodeURIComponent(url.pathname),action:'storage-upload'});
   const active=fault?.when(match)?fault:null;
   if(active)fault=null;
   if(active?.action==='before-commit'){
    events.push({at:Date.now(),method:req.method,path:url.pathname,action:'before-commit',forwarded:false});
    res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({message:'Interruzione QA prima della registrazione',code:'QA_INTERRUPTED'}));return;
   }
   if(active?.action==='hold-before'){
    events.push({at:Date.now(),method:req.method,path:url.pathname,action:'held-before-forward'});
    active.reached();await active.wait;
    if(res.destroyed){events.push({at:Date.now(),action:'cancelled-before-forward'});return;}
   }
   const headers={...req.headers};for(const name of ['host','connection','content-length','accept-encoding'])delete headers[name];
   const response=await fetch(`http://127.0.0.1:55431${req.url}`,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:body,redirect:'error',signal:AbortSignal.timeout(90_000)});
   const bytes=Buffer.from(await response.arrayBuffer());
   if(barrier?.when(match)) {
    const current=barrier;current.seen++;
    events.push({at:Date.now(),method:req.method,path:url.pathname,action:'barrier',seen:current.seen});
    if(current.seen>=current.count){clearTimeout(current.timer);events.push({at:Date.now(),action:'barrier-released',seen:current.seen});current.release();barrier=null;}
    await current.wait;
   }
   if(active?.action==='after-commit'&&response.ok){events.push({at:Date.now(),method:req.method,path:url.pathname,action:'after-commit',upstreamStatus:response.status,socketDestroyed:true});res.destroy();return;}
   const outgoing={};for(const[key,value]of response.headers)if(!['content-length','content-encoding','transfer-encoding','connection'].includes(key))outgoing[key]=value;
   res.writeHead(response.status,outgoing);res.end(bytes);
  } catch {if(!res.destroyed){res.writeHead(502,{'Content-Type':'application/json'});res.end('{"message":"Collegamento QA interrotto"}');}}
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 return {origin:`http://127.0.0.1:${server.address().port}`,events,
  interrupt(when,action){fault={when,action};},
  barrier(when,count=2){let release;const wait=new Promise(r=>{release=r;});const timer=setTimeout(()=>{events.push({at:Date.now(),action:'barrier-timeout',seen:barrier?.seen||0});release();barrier=null;},8000);barrier={when,count,seen:0,wait,release,timer};events.push({at:Date.now(),action:'barrier-armed',count});},
  holdBefore(when){let reached,release;const held=new Promise(r=>{reached=r;});const wait=new Promise(r=>{release=r;});fault={when,action:'hold-before',reached,wait};return{held,release};},
  clear(){fault=null;if(barrier){clearTimeout(barrier.timer);barrier.release();barrier=null;}},
  async close(){this.clear();server.closeAllConnections();await new Promise(r=>server.close(r));},
 };
}

async function freePort(){const server=createTcpServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));return port;}
export async function isolatedWorker(config,upstream){
 if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(upstream))throw Error('Proxy QA non locale');
 const port=await freePort();let log='';
 const child=spawn(process.execPath,['services/gare-appalti/server.mjs'],{cwd:process.cwd(),env:{...process.env,GARE_LOCAL_ONLY:'1',GARE_SUPABASE_URL:upstream,GARE_SUPABASE_PUBLISHABLE_KEY:config.ANON_KEY,GARE_SUPABASE_SERVICE_KEY:config.SERVICE_ROLE_KEY,GARE_PROXY_SECRET:config.proxySecret,GARE_PORT:String(port),GARE_AI_BACKEND:'ollama',GARE_AI_MODEL:'qwen3.5:4b'},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',b=>{log+=b;});child.stderr.on('data',b=>{log+=b;});
 const origin=`http://127.0.0.1:${port}`;
 for(let i=0;i<100;i++){
  if(child.exitCode!==null)throw Error(`Worker QA terminato: ${log.slice(-600)}`);
  try{const r=await fetch(`${origin}/health`,{headers:{'X-Gare-Proxy-Key':config.proxySecret}});if(r.ok)return{origin,pid:child.pid,async killNow(){const exited=new Promise(r=>child.once('exit',r));child.kill('SIGKILL');await exited;return child.signalCode;},async close(){if(child.exitCode!==null||child.signalCode)return;const exited=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await Promise.race([exited,delay(3000)]);if(child.exitCode===null&&!child.signalCode)child.kill('SIGKILL');}};}catch{}
  await delay(50);
 }
 child.kill('SIGTERM');throw Error('Worker QA non disponibile');
}
