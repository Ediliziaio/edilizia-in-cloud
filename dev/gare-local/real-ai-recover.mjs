// Resume the exact local test copy created by real-ai-trial.mjs.
import{createClient}from'@supabase/supabase-js';
import{readFile,writeFile,mkdir,appendFile}from'node:fs/promises';
import{randomUUID}from'node:crypto';
import{spawn}from'node:child_process';
import{createServer}from'node:net';
import{setTimeout as delay}from'node:timers/promises';
import{network}from'./ai-concurrency/network.mjs';
if(process.env.GARE_REAL_LOCAL_AI!=='1')throw Error('Opt-in AI reale locale richiesto');
const runtime=process.env.GARE_TRIAL_RUNTIME,base='/tmp/eic-gare-ai-real-20261128',mode=process.argv[2]||'probe';if(!runtime||!['probe','finish','finish-new'].includes(mode))throw Error('Usare probe o finish e runtime privato');
const cfg=JSON.parse(await readFile(`${runtime}/client.json`,'utf8')),wc=JSON.parse(await readFile(`${runtime}/worker.json`,'utf8')),originalReport=JSON.parse(await readFile(`${base}/report.json`,'utf8'));
if(cfg.url!=='http://127.0.0.1:55431'||wc.API_URL!==cfg.url||originalReport.modelOrigin!=='http://127.0.0.1:11434'||!originalReport.fixture?.participationId)throw Error('Solo copia AI reale del laboratorio');
const out=`${base}/${mode}-${Date.now()}`;await mkdir(out,{recursive:true,mode:0o700});
const client=createClient(cfg.url,cfg.anonKey,{auth:{persistSession:false,autoRefreshToken:false}});async function ok(q){const{data,error}=await q;if(error)throw Error(error.message);return data;}
const auth=await ok(client.auth.signInWithPassword({email:cfg.email,password:cfg.password})),pid=originalReport.fixture.participationId;let runId=originalReport.runId;
const p=await ok(client.from('gare_participations').select('tender_id').eq('id',pid).single()),t=await ok(client.from('gare_tenders').select('title').eq('id',p.tender_id).single());if(!t.title.startsWith('COPIA TEST AI REALE'))throw Error('Il fascicolo non è una copia QA');
const trace=`import{writeFile}from'node:fs/promises';const originalFetch=globalThis.fetch;let serial=0;globalThis.fetch=async(input,options)=>{if(String(input)!=='http://127.0.0.1:11434/api/chat')return originalFetch(input,options);const id=++serial,start=Date.now(),request=JSON.parse(options.body);console.log(JSON.stringify({realAI:'start',id,at:new Date().toISOString(),schema:Object.keys(request.format?.properties||{})}));const response=await originalFetch(input,options);void(async()=>{let raw='',content='',thinking='',end;try{const decoder=new TextDecoder();for await(const chunk of response.clone().body)raw+=decoder.decode(chunk,{stream:true});raw+=decoder.decode();for(const line of raw.split('\\n').filter(x=>x.trim())){const row=JSON.parse(line);content+=row.message?.content||'';thinking+=row.message?.thinking||'';if(row.done)end=row;}const data={id,realEndpoint:'http://127.0.0.1:11434/api/chat',elapsed_ms:Date.now()-start,model:request.model,schema:request.format,content,thinking,endedWithNewline:raw.endsWith('\\n'),done:end?{model:end.model,reason:end.done_reason,input_tokens:end.prompt_eval_count,output_tokens:end.eval_count}:null};await writeFile(process.env.GARE_REAL_TRACE_DIR+'/response-'+id+'.json',JSON.stringify(data,null,2),{mode:0o600});console.log(JSON.stringify({realAI:'done',id,elapsed_ms:data.elapsed_ms,usage:data.done,content_chars:content.length,thinking_chars:thinking.length}));}catch(e){console.log(JSON.stringify({realAI:'stopped',id,error:e.name}));}})();return response;};\n`;
await writeFile(`${out}/observe.mjs`,trace,{mode:0o600});
const net=await network([pid]),s=createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
const worker=spawn(process.execPath,['--import',`${out}/observe.mjs`,'services/gare-appalti/server.mjs'],{cwd:process.cwd(),env:{...process.env,GARE_LOCAL_ONLY:'1',GARE_SUPABASE_URL:net.origin,GARE_SUPABASE_PUBLISHABLE_KEY:wc.ANON_KEY,GARE_SUPABASE_SERVICE_KEY:wc.SERVICE_ROLE_KEY,GARE_PROXY_SECRET:wc.proxySecret,GARE_PORT:String(port),GARE_AI_BACKEND:'ollama',GARE_AI_MODEL:'qwen3.5:4b',GARE_REAL_TRACE_DIR:out},stdio:['ignore','pipe','pipe']});worker.stdout.on('data',b=>void appendFile(`${out}/worker.log`,b));worker.stderr.on('data',b=>void appendFile(`${out}/worker.log`,b));
const report={mode,output:out,runId,participationId:pid,realModel:true,paidProviderCalls:0,events:[]};let stopHold;
async function save(){await writeFile(`${out}/report.json`,JSON.stringify(report,null,2),{mode:0o600});await writeFile(`${base}/latest-${mode==='finish-new'?'finish':mode}.json`,JSON.stringify({output:out}),{mode:0o600});}
async function call(area,route,body){const r=await fetch(`http://127.0.0.1:${port}/api/gare-${area}/${route}`,{method:'POST',headers:{Authorization:`Bearer ${auth.session.access_token}`,'X-Gare-Proxy-Key':wc.proxySecret,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(120000)});const result=await r.json();if(!r.ok)throw Object.assign(Error(`${r.status}: ${result.error}`),{status:r.status});return result;}
async function getRun(){return ok(client.from('gare_preparation_runs').select('*').eq('id',runId).single());}
try{
 for(let i=0;i<150;i++){try{if((await fetch(`http://127.0.0.1:${port}/health`,{headers:{'X-Gare-Proxy-Key':wc.proxySecret}})).ok)break;}catch{}await delay(50);}
 await save();if(mode==='finish-new'){const prior=runId;const started=await call('preparation','start',{participation_id:pid,operation_id:randomUUID()});runId=started.id;report.runId=runId;report.previousRunId=prior;report.freshPolicyRun=runId!==prior;report.started=started;console.log(JSON.stringify({event:'normal-start-after-policy-upgrade',oldRunId:prior,newRunId:runId}));}report.before=await getRun();
 if(mode!=='probe')stopHold=net.holdBefore(m=>{if(m.method!=='POST'||m.path!=='/rest/v1/rpc/gare_write_preparation')return false;const p=JSON.parse(m.body).p_patch;return p?.steps?.models?.status==='done'&&p.steps.forms?.status==='running';});
 const resumed=mode==='finish-new'?report.started:await call('preparation','resume',{id:runId,participation_id:pid,operation_id:randomUUID()});report.sameRun=resumed.id===runId;
 let previous='',lastRenew=0,secondInterrupted=false;
 for(let i=0;i<2400;i++){
  const r=await getRun(),state=`${r.status} ${r.progress} ${r.message}`;
  if(state!==previous){previous=state;const event={at:new Date().toISOString(),status:r.status,progress:r.progress,message:r.message};report.events.push(event);console.log(JSON.stringify(event));report.current=r;await save();}
  if(mode==='probe'&&await readFile(`${out}/response-1.json`,'utf8').then(()=>true).catch(()=>false)){await call('preparation','cancel',{id:runId});report.probeCaptured=true;break;}
  if(mode!=='probe'&&!secondInterrupted&&r.steps.analysis?.status==='done'&&r.steps.models?.status==='done'){
   await stopHold.held;report.savedBeforeCancel=r;report.analysisBeforeCancel=await ok(client.from('gare_ai_jobs').select('*').eq('id',r.steps.analysis.job_ids[0]).single());await call('preparation','cancel',{id:runId});stopHold.release();await delay(300);report.cancelledCheckpoint=await getRun();await call('preparation','resume',{id:runId,participation_id:pid,operation_id:randomUUID()});secondInterrupted=true;console.log(JSON.stringify({event:'cancel-and-resume-saved-phases',analysisId:r.steps.analysis.job_ids[0]}));
  }
  if(r.status==='waiting_review'){report.final=r;break;}
  if(['error','interrupted','cancelled'].includes(r.status))throw Error(`${r.status}: ${r.error||r.message}`);
  if(Date.now()-lastRenew>30000){await call('ai','renew',{});lastRenew=Date.now();}await delay(500);
 }
 report.run=await getRun();report.jobs=await ok(client.from('gare_ai_jobs').select('*').eq('participation_id',pid).order('created_at'));report.contracts=await ok(client.from('gare_document_contracts').select('*').eq('participation_id',pid));
 if(mode!=='probe'){const old=report.analysisBeforeCancel,after=old&&report.jobs.find(j=>j.id===old.id);report.analysisPreserved=!!old&&JSON.stringify(old)===JSON.stringify(after)&&report.run.steps.analysis.job_ids[0]===old.id;report.pass=report.run.status==='waiting_review'&&report.sameRun&&report.analysisPreserved&&report.contracts.length===3;}else report.pass=!!report.probeCaptured;
}catch(e){report.error=e.message;report.pass=false;console.log(JSON.stringify({error:e.message}));process.exitCode=1;}
finally{stopHold?.release();net.clear();const exit=new Promise(r=>worker.once('exit',r));worker.kill('SIGTERM');await Promise.race([exit,delay(4000)]);if(worker.exitCode===null&&!worker.signalCode)worker.kill('SIGKILL');await net.close();report.finishedAt=new Date().toISOString();await save();console.log(JSON.stringify({report:`${out}/report.json`,pass:report.pass}));if(!report.pass)process.exitCode=1;}
