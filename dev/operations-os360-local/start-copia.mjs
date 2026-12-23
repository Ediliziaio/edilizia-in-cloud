/**
 * Seconda copia del laboratorio, su un'altra porta e con lo stesso database locale.
 *   node dev/operations-os360-local/start-copia.mjs [porta] [cartella della copia principale]
 * Non tocca i servizi: devono essere già accesi dalla copia principale (`start.mjs`), che è anche
 * l'unica a far avanzare la coda delle automazioni.
 */
import {spawn,execFileSync} from 'node:child_process';
import {mkdirSync,openSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const porta=Number(process.argv[2]||8090),principale=resolve(process.argv[3]||'../edilizia-in-cloud');
if(!Number.isInteger(porta)||porta===8086)throw new Error('Scegliere una porta diversa dalla 8086');
const origin=`http://127.0.0.1:${porta}`,cartella='work/operations-os360/native';
const env={...process.env,OS360_PORTA:String(porta),OS360_SENZA_CODA:'1',OS360_RUNTIME:resolve(principale,cartella,'runtime-private.json'),NODE_OPTIONS:'--max-old-space-size=1536'};
const viva=async()=>{try{const r=await fetch(origin+'/__os360/local/health',{signal:AbortSignal.timeout(2000)});return r.ok&&(await r.json()).native;}catch{return false;}};
if(await viva()){console.log('Copia già attiva: '+origin+'/azienda');process.exit(0);}
mkdirSync(cartella,{recursive:true,mode:0o700});
execFileSync(process.execPath,['dev/operations-os360-local/build-native-edges.mjs'],{stdio:'inherit'});
const log=openSync(resolve(cartella,'app.log'),'a',0o600);
const child=spawn(process.execPath,['dev/operations-os360-local/app.mjs'],{cwd:process.cwd(),detached:true,stdio:['ignore',log,log],env});
child.unref();writeFileSync(resolve(cartella,'app.pid'),String(child.pid),{mode:0o600});
for(let i=0;i<60;i++){if(await viva()){console.log('Copia pronta: '+origin+'/azienda');process.exit(0);}await new Promise(r=>setTimeout(r,500));}
throw new Error('Avvio non confermato: leggere '+cartella+'/app.log');
