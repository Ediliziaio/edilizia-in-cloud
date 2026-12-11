import {createServer} from 'node:http';
import {createServer as tcpServer} from 'node:net';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';

// QA only: real PostgREST with faults restricted to new synthetic tenders.
export async function network(participations) {
 const events=[];let barrier=null, fault=null;
 const server=createServer(async(req,res)=>{try{
  const chunks=[];for await(const b of req)chunks.push(b);const body=Buffer.concat(chunks);
  const url=new URL(req.url,'http://127.0.0.1');const match={method:req.method,path:url.pathname,query:url.searchParams,body:body.toString()};
  if(req.method==='PATCH'&&['/rest/v1/gare_ai_jobs','/rest/v1/gare_preparation_runs','/rest/v1/gare_asset_extractions'].includes(url.pathname)&&!url.searchParams.has('id')){
   if(url.pathname.endsWith('gare_asset_extractions')||!participations.length){res.writeHead(200,{'content-type':'application/json'}).end('[]');return;}
   url.searchParams.append('participation_id',`in.(${participations.join(',')})`);events.push({action:'scoped-startup-reset',table:url.pathname});
  }
  const triggered=fault?.when(match)?fault:null;if(triggered)fault=null;
  if(triggered?.action==='before-commit'){events.push({action:'before-commit',path:match.path});res.writeHead(503,{'content-type':'application/json'}).end('{"message":"Interruzione QA prima del commit"}');return;}
  if(triggered?.action==='hold-before'){triggered.reached();await triggered.wait;if(res.destroyed)return;}
  const headers={...req.headers};for(const k of ['host','connection','content-length','accept-encoding'])delete headers[k];
  const response=await fetch(`http://127.0.0.1:55431${url.pathname}${url.search}`,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:body,signal:AbortSignal.timeout(90000)});
  const bytes=Buffer.from(await response.arrayBuffer());
  if(match.path==='/rest/v1/rpc/gare_write_asset_extraction'&&match.body.includes('"reading"'))events.push({action:'asset-reading-write',status:response.status,accepted:bytes.toString()==='true'});
  if(barrier?.when(match)){const b=barrier;b.seen++;events.push({action:'barrier',seen:b.seen,path:match.path});if(b.seen>=b.count){clearTimeout(b.timer);events.push({action:'barrier-released',seen:b.seen});barrier=null;b.release();}await b.wait;}
  if(triggered?.action==='after-commit'&&response.ok){events.push({action:'after-commit',path:match.path,status:response.status,socketDestroyed:true});res.destroy();return;}
  const out={};for(const[k,v]of response.headers)if(!['content-length','content-encoding','transfer-encoding','connection'].includes(k))out[k]=v;
  res.writeHead(response.status,out).end(bytes);
 }catch{if(!res.destroyed)res.writeHead(502,{'content-type':'application/json'}).end('{"message":"Interruzione QA"}');}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return{origin:`http://127.0.0.1:${server.address().port}`,events,
  barrier(when,count=2){let release;const wait=new Promise(r=>release=r);const b={when,count,seen:0,release,wait};b.timer=setTimeout(()=>{events.push({action:'barrier-timeout',seen:b.seen});release();barrier=null;},6000);barrier=b;},
  interrupt(when,action){fault={when,action};},
  holdBefore(when){let reached,release;const held=new Promise(r=>reached=r),wait=new Promise(r=>release=r);fault={when,action:'hold-before',reached,wait};return{held,release};},
  clear(){fault=null;if(barrier){clearTimeout(barrier.timer);barrier.release();barrier=null;}},
  async close(){this.clear();server.closeAllConnections();await new Promise(r=>server.close(r));}
 };
}

function answer(schema){const keys=schema.properties||{};
 if(keys.answer)return{answer:'Risposta sintetica di collaudo, da revisionare.',citations:[],uncertainties:[],next_actions:[]};
 if(keys.sections)return{title:'Bozza sintetica QA',sections:[{heading:'Prova locale',text:'Dati dimostrativi per il collaudo dei job.',citations:[]}],missing_fields:[],commitments:[]};
 if(keys.summary&&keys.requirements)return{summary:'Sintesi sintetica QA',requirements:[],required_documents:[],deadlines:[],technical_criteria:[],risks:[],...(keys.criteria?{criteria:[],missing_documents:[]}:{})};
 if(keys.matches)return{matches:[]};if(keys.findings)return{findings:[]};if(keys.proposals)return{proposals:[],warnings:[]};
 if(keys.q)return{q:null,territory:null,min_amount:null,max_amount:null,deadline_before:null,kind:null,notes:[]};
 throw Error('Schema modello QA non gestito');
}
export async function modelServer(){
 const events=[],held=[];let holds=0,all=false;
 const server=createServer(async(req,res)=>{try{
  if(req.url==='/api/tags'){res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({models:[{name:'qwen3.5:4b'}]}));return;}
  if(req.url!=='/api/chat'){res.writeHead(404).end();return;}
  let raw='';for await(const b of req)raw+=b;const body=JSON.parse(raw);events.push({action:'inference-start',at:Date.now(),schema:Object.keys(body.format.properties||{})});
  if(all||holds>0){holds=Math.max(0,holds-1);await new Promise(resolve=>{const item={resolve,res};held.push(item);res.once('close',()=>{const i=held.indexOf(item);if(i>=0){held.splice(i,1);events.push({action:'inference-aborted',at:Date.now()});}resolve();});});}
  if(res.destroyed)return;const content=JSON.stringify(answer(body.format));res.writeHead(200,{'content-type':'application/x-ndjson'}).end(JSON.stringify({model:'qwen3.5:4b',message:{content},done:false})+'\n'+JSON.stringify({model:'qwen3.5:4b',done:true,prompt_eval_count:10,eval_count:10,total_duration:1000000})+'\n');events.push({action:'inference-done',at:Date.now()});
 }catch(e){if(!res.destroyed)res.writeHead(500).end(JSON.stringify({error:e.message}));}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return{origin:`http://127.0.0.1:${server.address().port}`,events,hold(){all=true;},holdNext(count=1){holds=count;},releaseOne(){held.shift()?.resolve();},release(){all=false;holds=0;for(const x of held.splice(0))x.resolve();},async wait(count=1,timeout=12000){const until=Date.now()+timeout;while(held.length<count&&Date.now()<until)await delay(40);if(held.length<count)throw Error('Il modello QA non ha ricevuto le richieste attese');},async close(){this.release();server.closeAllConnections();await new Promise(r=>server.close(r));}};
}
async function freePort(){const s=tcpServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
export async function worker(config,upstream,model,output){
 const port=await freePort();let log='';
 const child=spawn(process.execPath,['--import',`${output}/model-bootstrap.mjs`,'services/gare-appalti/server.mjs'],{cwd:process.cwd(),env:{...process.env,GARE_LOCAL_ONLY:'1',GARE_SUPABASE_URL:upstream,GARE_SUPABASE_PUBLISHABLE_KEY:config.ANON_KEY,GARE_SUPABASE_SERVICE_KEY:config.SERVICE_ROLE_KEY,GARE_PROXY_SECRET:config.proxySecret,GARE_PORT:String(port),GARE_AI_BACKEND:'ollama',GARE_AI_MODEL:'qwen3.5:4b',GARE_QA_MODEL_ORIGIN:model},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',b=>log+=b);child.stderr.on('data',b=>log+=b);
 const origin=`http://127.0.0.1:${port}`;
 for(let i=0;i<150;i++){if(child.exitCode!==null)throw Error(`Worker QA terminato: ${log.slice(-700)}`);try{const r=await fetch(`${origin}/health`,{headers:{'X-Gare-Proxy-Key':config.proxySecret}});if(r.ok)return{origin,pid:child.pid,logs:()=>log,signal:s=>child.kill(s),async stop(signal='SIGTERM'){if(child.exitCode!==null||child.signalCode)return;const exited=new Promise(r=>child.once('exit',r));child.kill(signal);await Promise.race([exited,delay(4000)]);if(child.exitCode===null&&!child.signalCode)child.kill('SIGKILL');}};}catch{}await delay(40);}
 child.kill('SIGKILL');throw Error('Worker QA non pronto');
}
