/** Synthetic native PDF tests against the exact runtime modules. The comparison
 * packages live in a separate frozen test lock, never in the deployed functions. */
import {mkdtempSync,readFileSync,writeFileSync,readdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';

const root=resolve(import.meta.dirname,'..');
const temp=mkdtempSync(join(tmpdir(),'eic-edge-pdf-test-'));
try {
  const imports={};
  for(const slug of ['genera-pos','genera-verbale-sal-sub']) {
    const config=pathToFileURL(join(root,'supabase/functions',slug,'deno.json'));
    for(const [name,value] of Object.entries(JSON.parse(readFileSync(config)).imports)) {
      const target=value.startsWith('.')?new URL(value,config).href:value;
      if(imports[name]&&imports[name]!==target)throw Error(`Conflicting runtime import ${name}`);
      imports[name]=target;
    }
  }
  writeFileSync(join(temp,'deno.json'),JSON.stringify({nodeModulesDir:'none',lock:'deno.lock',imports}));
  writeFileSync(join(temp,'deno.lock'),readFileSync(join(root,'scripts/fixtures/edge-pdf/deno.lock')));
  const shared=join(root,'supabase/functions/_shared');
  const tests=readdirSync(shared).filter(n=>/^pos.*_test\.ts$/.test(n)).map(n=>join(shared,n));
  tests.push(join(root,'supabase/functions/genera-verbale-sal-sub/verbale_test.ts'),join(root,'scripts/fixtures/edge-pdf/parity_test.ts'));
  // Deliberately omit credentials and project configuration from child processes.
  const env=Object.fromEntries(['PATH','HOME','TMPDIR','DENO_DIR','CI','NO_COLOR'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
  env.DENO_NO_PACKAGE_JSON='1';
  const result=spawnSync(process.env.DENO_BIN??'deno',['test','--frozen','--config',join(temp,'deno.json'),'-A',...tests],{cwd:root,env,stdio:'inherit'});
  if(result.error)throw result.error;
  process.exitCode=result.status??1;
} finally {rmSync(temp,{recursive:true,force:true});}
