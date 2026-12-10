/** Restartable local-only launcher. Existing synthetic data is preserved. */
import {spawn,execFileSync} from 'node:child_process';
import {openSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {loadNativeRuntime,docker,startNativeServices,nativeRequest} from './native-runtime.mjs';
const origin='http://127.0.0.1:8086';
try{const health=await fetch(origin+'/__os360/local/health',{signal:AbortSignal.timeout(2000)});if(health.ok&&(await health.json()).native){console.log('Demo locale già attiva: '+origin+'/azienda/attivita?tab=regia');process.exit(0);}}catch{}
try{docker(['info','--format','{{.ServerVersion}}']);}catch{execFileSync('colima',['start','--profile','default','--memory','3','--cpu','2','--activate=false','--save-config=false','--ssh-config=false'],{stdio:'inherit'});}
const runtime=loadNativeRuntime();docker(['start',runtime.databaseContainer]);
let databaseReady=false;for(let attempt=0;attempt<40;attempt++){try{docker(['exec',runtime.databaseContainer,'pg_isready','-q','-U','supabase_admin','-d','postgres']);databaseReady=true;break;}catch{}await new Promise(r=>setTimeout(r,500));}if(!databaseReady)throw new Error('Database locale non pronto');
startNativeServices(runtime);
let ready=false;for(let attempt=0;attempt<30;attempt++){try{ready=(await nativeRequest(runtime,runtime.ports.auth,'/health')).status===200&&(await nativeRequest(runtime,runtime.ports.rest,'/')).status===200&&(await nativeRequest(runtime,runtime.ports.storage,'/status')).status===200;if(ready)break;}catch{}await new Promise(r=>setTimeout(r,500));}if(!ready)throw new Error('Servizi locali non pronti; nessun inoltro online');
execFileSync(process.execPath,['dev/operations-os360-local/build-native-edges.mjs'],{stdio:'inherit'});
const log=openSync(resolve('work/operations-os360/native/app.log'),'a',0o600);const child=spawn(process.execPath,['dev/operations-os360-local/app.mjs'],{cwd:process.cwd(),detached:true,stdio:['ignore',log,log],env:{...process.env,NODE_OPTIONS:'--max-old-space-size=1536'}});child.unref();writeFileSync('work/operations-os360/native/app.pid',String(child.pid),{mode:0o600});
for(let attempt=0;attempt<40;attempt++){try{const h=await fetch(origin+'/__os360/local/health',{signal:AbortSignal.timeout(2000)});if(h.ok&&(await h.json()).native){console.log('Demo Azienda 2 locale pronta: '+origin+'/azienda/attivita?tab=regia');process.exit(0);}}catch{}await new Promise(r=>setTimeout(r,500));}throw new Error('Avvio non confermato; consultare log locale senza pubblicare credenziali');
