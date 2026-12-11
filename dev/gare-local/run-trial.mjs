import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { dirname,join } from 'node:path';
import { fileURLToPath } from 'node:url';

const runtime=process.env.GARE_TRIAL_RUNTIME;
if(!runtime)throw Error('Indicare la directory privata creata con prepare-trial.mjs.');
const config=JSON.parse(await readFile(join(runtime,'worker.json'),'utf8'));
if(config.API_URL!=='http://127.0.0.1:55431')throw Error('Il laboratorio rifiuta database remoti.');
const root=dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const env={...process.env,GARE_LOCAL_ONLY:'1',GARE_SUPABASE_URL:config.API_URL,GARE_SUPABASE_PUBLISHABLE_KEY:config.ANON_KEY,GARE_SUPABASE_SERVICE_KEY:config.SERVICE_ROLE_KEY,GARE_PROXY_SECRET:config.proxySecret,GARE_PORT:'9091',GARE_AI_BACKEND:'ollama',GARE_AI_MODEL:'qwen3.5:4b'};
const worker=spawn(process.execPath,['services/gare-appalti/server.mjs'],{cwd:root,env,stdio:'inherit'});
const viteEnv={...process.env,GARE_LOCAL_SANDBOX_CONFIG:join(runtime,'client.json'),GARE_LOCAL_WORKER_ORIGIN:'http://127.0.0.1:9091',GARE_PROXY_SECRET:config.proxySecret};
const vite=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5173','--strictPort'],{cwd:root,env:viteEnv,stdio:'inherit'});
function stop(){worker.kill('SIGTERM');vite.kill('SIGTERM');}
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,stop);
worker.once('exit',code=>{if(code)stop();});
vite.once('exit',stop);
