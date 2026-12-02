import {mkdirSync,copyFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const destination='work/commercial-access/postgres-tool';
mkdirSync(destination,{recursive:true});
for(const name of ['package.json','package-lock.json'])copyFileSync(new URL(name,import.meta.url),destination+'/'+name);
const result=spawnSync('npm',['ci','--prefix',destination,'--no-audit','--no-fund'],{stdio:'inherit'});
process.exitCode=result.status??1;
