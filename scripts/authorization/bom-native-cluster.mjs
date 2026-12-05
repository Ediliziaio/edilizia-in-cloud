import {mkdtempSync,readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const dir=mkdtempSync(join(tmpdir(),'eic-bom-'));
// This runner only creates a disposable local database and listener.
if(process.env.EIC_AUTH_LOCAL_TEST!=='1')throw Error('EIC_AUTH_LOCAL_TEST=1 is required');
const pg=(process.env.EIC_QA_PG_BIN??'/opt/homebrew/opt/postgresql@17/bin').replace(/\/$/,'')+'/';
const run=(bin,args,env=process.env)=>{const r=spawnSync(bin,args,{encoding:'utf8',env,timeout:120000});process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');if(r.status!==0)throw Error(bin+' failed '+r.status);};
let started=false;
try {
 run(pg+'initdb',['-D',dir+'/data','-U','postgres','--no-locale','-E','UTF8','--auth-local=trust','--auth-host=trust']);
 run(pg+'pg_ctl',['-D',dir+'/data','-l',dir+'/server.log','-o','-h 127.0.0.1 -p 6556 -k '+dir+' -c shared_memory_type=mmap -c dynamic_shared_memory_type=mmap','-w','start']);started=true;
 run(process.execPath,['node_modules/vitest/vitest.mjs','run','--config','scripts/authorization/bom.vitest.config.mjs','--configLoader=native','--maxWorkers=1','--cache=false'],{...process.env,EIC_AUTH_LOCAL_TEST:'1',EIC_AUTH_BOM_PG:'1',EIC_AUTH_BOM_PG_PORT:'6556',EIC_AUTH_BOM_REST:process.env.EIC_AUTH_BOM_REST??'0'});
} catch(e) {try{process.stderr.write(readFileSync(dir+'/server.log','utf8'));}catch{}throw e;}finally{if(started)run(pg+'pg_ctl',['-D',dir+'/data','-m','fast','-w','stop']);}
