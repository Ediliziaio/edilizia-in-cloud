import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import type { Plugin } from 'vite';

export function gareLocalSandbox(command:string){
 const configPath=process.env.GARE_LOCAL_SANDBOX_CONFIG;
 if(command!=='serve'||!configPath)return {aliases:[],plugins:[]};
 const config=JSON.parse(readFileSync(configPath,'utf8'));
 const origin=new URL(config.url);
 if(origin.origin!=='http://127.0.0.1:55431'||config.companyId!=='d2000000-0000-4000-a000-000000000002'||!config.email?.endsWith('@gare.test')||!config.password||!config.anonKey)throw Error('Il laboratorio Gare richiede il database locale e un account sintetico dedicato.');
 if(config.anonKey.split('.').length===3&&JSON.parse(Buffer.from(config.anonKey.split('.')[1],'base64url').toString()).role!=='anon')throw Error('Il client locale richiede la sola chiave anonima.');
 const client=createClient(origin.origin,config.anonKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const plugin:Plugin={
  name:'gare-local-sandbox',apply:'serve',
  resolveId(id){if(id==='virtual:gare-local-config')return '\0'+id;},
  load(id){if(id==='\0virtual:gare-local-config')return `export default ${JSON.stringify({url:origin.origin,anonKey:config.anonKey})};`;},
  configureServer(server){
   if(server.config.server.host!=='127.0.0.1')throw Error('Il laboratorio Gare si avvia esclusivamente su 127.0.0.1.');
   server.middlewares.use('/__gare-local/session',async(req,res)=>{
    res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
    const host=req.headers.host;
    if(req.method!=='POST'||req.headers['x-gare-local-session']!=='1'||!host?.startsWith('127.0.0.1:')||(req.headers.origin&&req.headers.origin!==`http://${host}`)){res.statusCode=403;res.end(JSON.stringify({error:'Sessione di prova disponibile solo nel localhost.'}));return;}
    const {data,error}=await client.auth.signInWithPassword({email:config.email,password:config.password});
    if(error){res.statusCode=503;res.end(JSON.stringify({error:'Accesso al laboratorio locale non disponibile.'}));return;}
    res.end(JSON.stringify(data.session));
   });
  },
 };
 return {aliases:[{find:'@/modules/gare-appalti/useGarePilot',replacement:fileURLToPath(new URL('./useGarePilot.ts',import.meta.url))}],plugins:[plugin]};
}
