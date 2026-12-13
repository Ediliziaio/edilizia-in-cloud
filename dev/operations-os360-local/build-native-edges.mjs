import {build} from 'esbuild';
import {mkdir} from 'node:fs/promises';
const dir='work/operations-os360/native/edges';await mkdir(dir,{recursive:true,mode:0o700});
// check-scheduled-triggers: periodic producer of the catalog (site/task overdue), invoked only by the tests.
for(const name of ['process-automation','whatsapp-send','check-scheduled-triggers','create-customer','mappa-operativa'])await build({entryPoints:[`supabase/functions/${name}/index.ts`],outfile:`${dir}/${name}.mjs`,bundle:true,platform:'node',format:'esm',target:'node22',packages:'external',plugins:[{name:'native-supabase-import',setup(b){b.onResolve({filter:/^https:\/\/esm.sh\/@supabase\/supabase-js@/},()=>({path:'@supabase/supabase-js',external:true}));b.onResolve({filter:/^npm:/},args=>({path:args.path,external:true}));b.onResolve({filter:/^https?:/},args=>{throw new Error('Dipendenza Edge da verificare: '+args.path)});}}],logLevel:'warning'});
console.log('Bundle locali degli handler Edge reali generati');
