import { z } from 'zod';
import {definitions,searchTed} from '../../supabase/functions/gare-pilot-tools/ted.mjs';
export {normalizeNotice,collectPage,canonicalJson} from '../../supabase/functions/gare-pilot-tools/ted.mjs';
async function ok(p){const{data,error}=await p;if(error)throw Error(error.message);return data;}
export function installGareSources(middlewares,{auth,service}){
 async function sourceList(ctx){await ok(service.from('gare_sources').upsert(definitions.map(d=>({...d,company_id:ctx.companyId})),{onConflict:'company_id,key',ignoreDuplicates:true}));return ok(ctx.client.from('gare_sources').select('*').eq('company_id',ctx.companyId).order('key'));}
 middlewares.use('/api/gare-sources',async(req,res,next)=>{try{
  const ctx=await auth(req);const pathname=new URL(req.url,'http://127.0.0.1').pathname;let result;
  if(req.method==='GET'&&pathname==='/status')result=await sourceList(ctx);
  else if(req.method==='POST'&&pathname==='/ted-search'){
   let text='';for await(const chunk of req){text+=chunk;if(text.length>20_000)throw Error('Richiesta troppo grande');}
   const input=z.object({query:z.string().trim().min(3).max(1500),page:z.number().int().min(1).max(100).default(1),scope:z.enum(['ACTIVE','ALL','LATEST']).default('ACTIVE')}).parse(JSON.parse(text));
   const sources=await sourceList(ctx);const source=sources.find(s=>s.key==='TED');if(!source.enabled)throw Error('La consultazione TED è stata disattivata dall’amministratore locale.');
   result=await searchTed(service,ctx,source,input);
  }else return next();
  res.statusCode=200;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(result));
 }catch(error){res.statusCode=error.status||400;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:error instanceof z.ZodError?'Parametri di ricerca non validi':error.message}));}});
}
