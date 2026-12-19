import { createClient } from '@supabase/supabase-js';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function trialClient(){
 const runtime=process.env.GARE_TRIAL_RUNTIME;
 if(!runtime)throw Error('Directory del laboratorio richiesta.');
 const config=JSON.parse(await readFile(join(runtime,'client.json'),'utf8'));
 const worker=JSON.parse(await readFile(join(runtime,'worker.json'),'utf8'));
 if(config.url!=='http://127.0.0.1:55431'||worker.API_URL!==config.url)throw Error('Sono ammessi solo database e worker locali.');
 const client=createClient(config.url,config.anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.auth.signInWithPassword({email:config.email,password:config.password});if(error)throw error;
 async function api(service,operation,body){
  const response=await fetch(`http://127.0.0.1:9091/api/gare-${service}/${operation}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${data.session.access_token}`,'X-Gare-Proxy-Key':worker.proxySecret,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  const result=await response.json();if(!response.ok)throw Error(`${service}/${operation}: ${result.error||response.status}`);return result;
 }
 async function ok(query){const{data,error}=await query;if(error)throw Error(error.message);return data;}
 const trial=JSON.parse(await readFile(join(runtime,'trial.json'),'utf8'));
 const participations=await ok(client.from('gare_participations').select('*').eq('company_id',config.companyId).eq('tender_id',trial.tenderId));
 return {client,api,ok,trial,participation:participations[0],runtime};
}
