import { preparaImmagine } from './edge-registry-retry.mjs';
/** Real Supabase ESZIP measurement. Public dependency downloads only: no API
 * keys, database connections, function invocation or hosted deployment. */
import {readFileSync,writeFileSync,mkdirSync,cpSync,rmSync,chmodSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {brotliCompressSync,constants} from 'node:zlib';
import {createHash} from 'node:crypto';

const args=process.argv.slice(2);
const sourceArg=args.find(a=>a.startsWith('--source='));
const root=resolve(sourceArg?.slice('--source='.length)??process.cwd());
const output=resolve(args[0]??'work/edge-bundle-budget.json');
const configured=[...readFileSync(join(root,'supabase/config.toml'),'utf8').matchAll(/^\[functions\.([a-z0-9_-]+)\]$/gm)].map(m=>m[1]).sort();
const shardArg=args.find(a=>a.startsWith('--shard='));
const slugs=args.slice(1).filter(a=>!a.startsWith('--'));
let selected=slugs.length?slugs:configured;
if(shardArg){const m=shardArg.match(/^--shard=(\d+)\/(\d+)$/);if(!m||Number(m[1])>=Number(m[2])||Number(m[2])<1)throw Error('Invalid shard');selected=selected.filter((_,i)=>i%Number(m[2])===Number(m[1]));}
if(selected.some(s=>!configured.includes(s)||!/^[a-z0-9_-]+$/.test(s)))throw Error('Unknown configured function');
const image='public.ecr.aws/supabase/edge-runtime:v1.81.0';
// Cambia insieme alla versione: è la stessa su tutti i depositi pubblici che la offrono.
const imageDigest='sha256:983aae7961cf5bded37453013831f4764cd00c91c3cde2eb330b8287fa6f7cc3';
const report={image,imageDigest,production:false,hostedDeploy:false,functions:[]};
const saveReport=()=>{mkdirSync(resolve(output,'..'),{recursive:true});writeFileSync(output,JSON.stringify(report,null,2)+'\n');};
// No source, arbitrary URLs or environment values in the shared report.
const safeLog=log=>log.split('\n').filter(l=>!/apikey|Bearer|access_token|service_role|password/i.test(l)).slice(-12).join('\n').replace(/https?:\/\/[^\s"')]+/g,u=>u.split('?')[0]).replace(/eyJ[A-Za-z0-9_.-]{40,}/g,'[redacted]').slice(-3000);
// Prima l'immagine, poi il compilatore, che gira con --pull=never: un limite incontrato mentre
// compila (un modulo da esm.sh) resta un errore della compilazione e non fa riprovare niente.
try{report.imageSource=preparaImmagine(image,imageDigest);}
catch(error){report.imageError=safeLog(error.message);saveReport();console.error(report.imageError);process.exit(1);}
const folder=join(tmpdir(),`eic-edge-bundle-${process.pid}`);
mkdirSync(join(folder,'source','supabase'),{recursive:true});
mkdirSync(join(folder,'out'),{recursive:true});chmodSync(join(folder,'out'),0o777);
mkdirSync(join(folder,'cache'),{recursive:true});chmodSync(join(folder,'cache'),0o777);
const safeCopy=(source,dest)=>cpSync(source,dest,{recursive:true,filter:p=>!/(?:^|\/)(?:\.env(?:\.[^/]*)?|\.npmrc|node_modules|\.git)(?:\/|$)/.test(p)});
safeCopy(join(root,'supabase','functions'),join(folder,'source','supabase','functions'));
safeCopy(join(root,'shared'),join(folder,'source','shared'));
safeCopy(join(root,'src'),join(folder,'source','src'));
// Stay below the stricter hosted bundling limit as well as local CLI uploads.
// Baseline-only measurements may intentionally exceed this budget.
const maxUploadBytes=5_000_000;
report.maxUploadBytes=maxUploadBytes;
const dockerRun=(slug)=>spawnSync('docker',['run','--rm','--pull=never','--user',`${process.getuid()}:${process.getgid()}`,'--memory=3g','--cpus=2','--pids-limit=256','--cap-drop=ALL','--security-opt=no-new-privileges',
  '-e','DENO_NO_PACKAGE_JSON=1','-e','DENO_DIR=/cache',
  '-v',`${folder}/source:/work:ro`,'-v',`${folder}/out:/out`,'-v',`${folder}/cache:/cache`,'-w','/work',image,
  'bundle',...(slug==='platform-mcp'?['--import-map','/work/supabase/functions/platform-mcp/import_map.json']:[]),
  '--entrypoint',`/work/supabase/functions/${slug}/index.ts`,'--output','/out/output.eszip'],
  {encoding:'utf8',timeout:240_000,maxBuffer:2*1024*1024});
try{
  for(const slug of selected){
    const result=dockerRun(slug);
    let row;
    if(result.status!==0){
      const log=result.stderr??'';
      const detail=safeLog(log);
      row={slug,ok:false,exit:result.status,error:result.error?.code??(/Module not found/i.test(log)?'module_not_found':/checksum|integrity/i.test(log)?'dependency_integrity':'bundle_failed'),detail};
    }else{
      const bytes=readFileSync(join(folder,'out','output.eszip'));
      const compressed=Buffer.concat([Buffer.from('EZBR'),brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:6}})]);
      row={slug,ok:true,eszipBytes:bytes.length,uploadBytes:compressed.length,withinBudget:compressed.length<=maxUploadBytes,sha256:createHash('sha256').update(compressed).digest('hex')};
    }
    report.functions.push(row);console.log(JSON.stringify(row));
    saveReport();
    rmSync(join(folder,'out','output.eszip'),{force:true});
  }
}finally{rmSync(folder,{recursive:true,force:true});}
if(report.functions.some(r=>!r.ok||(!args.includes('--measure-only')&&!r.withinBudget)))process.exitCode=1;
