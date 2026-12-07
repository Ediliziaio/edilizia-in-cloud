import { totalmem } from 'node:os';
import { createRequire } from 'node:module';
import { resolve,dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn,spawnSync } from 'node:child_process';
import { mkdirSync,writeFileSync,statfsSync } from 'node:fs';

export function defaultBuildRuntime(env,{platform=process.platform,memoryBytes=totalmem()}={}) {
 // Keep CI explicit/stable; laptops use the already-pinned native bundler.
 return env.EIC_BUILD_RUNTIME??(!env.CI&&platform==='darwin'&&memoryBytes<=12*1024**3?'rolldown':'bun');
}
export function bundleInvocation(root,args=[],env=process.env,host) {
 const runtime=defaultBuildRuntime(env,host);
 if(!['bun','node','rolldown'].includes(runtime))throw new Error('EIC_BUILD_RUNTIME non valido: scegli bun, node oppure rolldown; nessun fallback automatico');
 const require=createRequire(resolve(root,'package.json'));
 const vite=resolve(dirname(require.resolve('vite/package.json')),'bin/vite.js');
 if(runtime==='node'||runtime==='rolldown') {
  const heapMb=Number(env.BUILD_HEAP_MB??(runtime==='rolldown'?3072:8192));
  if(!Number.isSafeInteger(heapMb)||heapMb<=0)throw new Error('BUILD_HEAP_MB deve essere un intero positivo per il runtime Node');
  return {runtime,heapMb,command:process.versions.bun?'node':process.execPath,args:runtime==='rolldown'?[`--max-old-space-size=${heapMb}`,resolve(root,'tools/local-build/build.mjs'),'--outDir','dist',...args]:[`--max-old-space-size=${heapMb}`,vite,'build',...args]};
 }
 return {runtime,heapMb:null,command:env.EIC_BUN_BIN||'bun',args:['--smol',vite,'build',...args]};
}
export function resourceViolation({rssBytes,freeBytes,maxRssBytes,minFreeBytes}) {
 if(rssBytes>maxRssBytes)return 'Limite memoria del processo di build superato';
 if(freeBytes<minFreeBytes)return 'Riserva disco della build esaurita';
 return null;
}
export function processTreeRss(snapshot,rootPid) {
 const rows=snapshot.trim().split('\n').map(line=>line.trim().split(/\s+/).map(Number)).filter(row=>row.length===3&&row.every(Number.isFinite));
 const descendants=new Set([rootPid]);
 for(let changed=true;changed;){changed=false;for(const [pid,ppid] of rows)if(descendants.has(ppid)&&!descendants.has(pid)){descendants.add(pid);changed=true;}}
 return rows.reduce((total,[pid,,rss])=>total+(descendants.has(pid)?rss*1024:0),0);
}
// macOS can report EPERM for an already-disappeared process group. Resolve
// actual descendants/group members before falling back to individual signals.
export function processTreePids(snapshot,rootPid) {
 const rows=snapshot.trim().split('\n').map(line=>line.trim().split(/\s+/).map(Number)).filter(row=>row.length===3&&row.every(Number.isFinite));
 const ids=new Set([rootPid]);
 for(const [pid,,pgid] of rows)if(pgid===rootPid)ids.add(pid);
 for(let changed=true;changed;){changed=false;for(const [pid,ppid] of rows)if(ids.has(ppid)&&!ids.has(pid)){ids.add(pid);changed=true;}}
 return rows.map(([pid])=>pid).filter(pid=>ids.has(pid)).reverse();
}
export function signalProcessTree(pid,signal,{platform=process.platform,kill=(id,s)=>process.kill(id,s),snapshot=()=>{
 const result=spawnSync('ps',['-axo','pid=,ppid=,pgid='],{encoding:'utf8',timeout:1000});
 if(result.status!==0)throw new Error('Impossibile controllare i processi della build');
 return result.stdout;
}}={}) {
 if(platform==='win32'){try{kill(pid,signal);}catch(error){if(error.code!=='ESRCH')throw error;}return;}
 try{kill(-pid,signal);return;}catch(error){if(!['ESRCH','EPERM'].includes(error.code))throw error;}
 for(const id of processTreePids(snapshot(),pid)){
  try{kill(id,signal);}catch(error){if(error.code!=='ESRCH')throw error;}
 }
}
export async function runBundle({root=resolve(import.meta.dirname,'../..'),args=process.argv.slice(2),env=process.env}={}) {
 const invocation=bundleInvocation(root,args,env);
 const version=spawnSync(invocation.command,['--version'],{encoding:'utf8',timeout:5000});
 if(version.error||version.status!==0)throw new Error(`Runtime build ${invocation.runtime} non disponibile. Installa la versione indicata dal CI${invocation.runtime==='bun'?' oppure imposta EIC_BUN_BIN':''}. Nessun fallback automatico.`);
 const runtimeLabel=`${invocation.runtime==='bun'?'Bun':invocation.runtime==='rolldown'?'Rolldown (Node)':'Node'} ${version.stdout.trim()}`;
 console.log(`[build] ${runtimeLabel} ${invocation.args[0]}; Vite completo, nessuna route esclusa`);
 // Includes the bounded Tailwind worker as well as the selected Vite runtime.
 const maxRssBytes=Number(env.BUILD_MAX_RSS_MB||8192)*1024*1024;
 // Keep extra headroom above the 1 GiB reserve for fast writes/swap growth.
 const minFreeBytes=Number(env.BUILD_MIN_FREE_MB||1536)*1024*1024;
 if(!Number.isFinite(maxRssBytes)||maxRssBytes<=0||!Number.isFinite(minFreeBytes)||minFreeBytes<=0)throw new Error('Limiti risorse della build non validi');
 const initialDisk=statfsSync(root);
 const initialFreeBytes=Number(initialDisk.bavail)*Number(initialDisk.bsize);
 const initialViolation=resourceViolation({rssBytes:0,freeBytes:initialFreeBytes,maxRssBytes,minFreeBytes});
 if(initialViolation)throw new Error(initialViolation);
 console.log(`[build] Limite RSS albero processi: ${maxRssBytes/1024/1024} MiB; riserva disco: ${minFreeBytes/1024/1024} MiB`);
 const child=spawn(invocation.command,invocation.args,{cwd:root,env,stdio:'inherit',detached:process.platform!=='win32'});
 const metrics={platform:process.platform,arch:process.arch,rssScope:'sum-of-process-tree-rss',maxRssBytes,minFreeBytes,rssAtSafetyStopBytes:null,runtime:runtimeLabel,runtimeName:invocation.runtime,heapMb:invocation.heapMb,peakRssBytes:0,minimumFreeBytes:initialFreeBytes,seconds:0,exitCode:null,safetyStop:null};
 const started=Date.now();
 const killTree=signal=>{if(child.pid)signalProcessTree(child.pid,signal);};
 let escalation;
 const stop=signal=>{killTree(signal);if(!escalation)escalation=setTimeout(()=>killTree('SIGKILL'),1500);};
 const sigint=()=>stop('SIGINT'),sigterm=()=>stop('SIGTERM');
 process.once('SIGINT',sigint);process.once('SIGTERM',sigterm);
 const monitor=setInterval(()=>{
  const disk=statfsSync(root);const freeBytes=Number(disk.bavail)*Number(disk.bsize);
  metrics.minimumFreeBytes=metrics.minimumFreeBytes===null?freeBytes:Math.min(metrics.minimumFreeBytes,freeBytes);
  let rssBytes=0;
  if(process.platform!=='win32'&&child.pid){const memory=spawnSync('ps',['-axo','pid=,ppid=,rss='],{encoding:'utf8',timeout:1000});if(memory.status===0)rssBytes=processTreeRss(memory.stdout,child.pid);}
  if(Number.isFinite(rssBytes))metrics.peakRssBytes=Math.max(metrics.peakRssBytes,rssBytes);
  const violation=resourceViolation({rssBytes,freeBytes,maxRssBytes,minFreeBytes});
  if(violation&&!metrics.safetyStop){metrics.safetyStop=violation;metrics.rssAtSafetyStopBytes=rssBytes;console.error(`[build] ${violation}: arresto controllato (RSS ${Math.ceil(rssBytes/1024/1024)}/${maxRssBytes/1024/1024} MiB; disco ${Math.floor(freeBytes/1024/1024)}/${minFreeBytes/1024/1024} MiB)`);stop('SIGTERM');}
 },500);
 try {
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',(code,signal)=>resolve(code??(signal?1:0)));});
  metrics.seconds=Number(((Date.now()-started)/1000).toFixed(2));metrics.exitCode=code;
  if(metrics.safetyStop||code!==0)throw new Error(`Build non completata (codice ${code}${metrics.safetyStop?`: ${metrics.safetyStop}`:''})`);
  return metrics;
 } finally {
  clearInterval(monitor);clearTimeout(escalation);
  let cleanupError;try{killTree('SIGKILL');}catch(error){cleanupError=error;metrics.cleanupError=error.message;}
  process.removeListener('SIGINT',sigint);process.removeListener('SIGTERM',sigterm);
  const file=env.EIC_BUILD_METRICS_FILE||resolve(root,'work/build-memory/last-build.json');mkdirSync(dirname(file),{recursive:true});writeFileSync(file,JSON.stringify(metrics,null,2)+'\n');
  if(cleanupError)throw cleanupError;
 }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){runBundle().catch(error=>{console.error(error.message);process.exitCode=1;});}
