// @vitest-environment node
import {tmpdir} from 'node:os';
import { Readable } from 'node:stream';
import { resolve } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
const company='a1000000-0000-4000-a000-000000000002',userId='00000000-0000-4000-a000-000000000812';
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({rpc:async(name:string)=>({data:name==='has_permission_for_company',error:null as null}),auth:{getUser:async()=>({data:{user:{id:userId}},error:null as null})},from:()=>({select:()=>({ilike:async()=>({data:[{id:company,name:'Demo Azienda 2 S.r.l.'}],error:null as null})})})})}));
import { ufficioLocale } from '../../../dev/ufficio-locale/plugin';
let handler:(req:unknown,res:unknown)=>Promise<void>;
beforeEach(async()=>{
 vi.stubEnv('VITE_UFFICIO_LOCAL_COPY','1');vi.stubEnv('VITE_SUPABASE_URL','https://synthetic.invalid');vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY','synthetic-public');
 const plugin=ufficioLocale();const configure=plugin.configureServer as (s:unknown)=>void;
 configure({config:{root:process.cwd(),mode:'development'},httpServer:{once:vi.fn()},middlewares:{use:(_path:string,fn:typeof handler)=>{handler=fn;}}});
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();for(const table of ['quote_builder_drafts','computo_preventivo_drafts','computo_preventivo_costi','purchase_orders','purchase_order_items','email_templates'])rmSync(resolve('work/ufficio-local-copy',`${userId}-${table}.json`),{force:true});});
async function invoke(path:string,method:string,body?:unknown,auth=true){const req=Readable.from(body?[JSON.stringify(body)]:[]);Object.assign(req,{url:path,method,headers:{...(auth?{authorization:'Bearer synthetic'}:{}),host:'127.0.0.1:8120'}});let text='';const res={statusCode:200,setHeader:vi.fn(),end:(v:string)=>{text=v;}};await handler(req,res);return {status:res.statusCode,data:JSON.parse(text)};}
it('PATCH saves only in the local copy, while every hosted fetch remains GET',async()=>{
 const network=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify([{id:'draft-local',company_id:company,title:'original'}]),{status:200}));vi.stubGlobal('fetch',network);
 const saved=await invoke('/rest/v1/quote_builder_drafts?id=eq.draft-local','PATCH',{title:'Modifica locale'});
 expect(saved.status).toBe(200);expect(saved.data[0].title).toBe('Modifica locale');
 const loaded=await invoke('/rest/v1/quote_builder_drafts?id=eq.draft-local','GET');expect(loaded.data[0].title).toBe('Modifica locale');
 expect(network.mock.calls.every(([,options])=>!options?.method||options.method==='GET')).toBe(true);
});
it('rejects writes to another company and never contacts a hosted write endpoint',async()=>{
 const network=vi.fn();vi.stubGlobal('fetch',network);
 const result=await invoke('/rest/v1/quote_builder_drafts','POST',{company_id:'a1000000-0000-4000-a000-000000000009',title:'Vietato'});
 expect(result.status).toBe(400);expect(network).not.toHaveBeenCalled();
});
it('unknown RPCs and outbound integrations cannot run against production',async()=>{
 const network=vi.fn();vi.stubGlobal('fetch',network);
 expect((await invoke('/rest/v1/rpc/delete_everything','POST',{})).status).toBe(400);
 expect((await invoke('/functions/v1/email-send','POST',{outbox_id:'not-local'})).status).toBe(400);
 expect(network).not.toHaveBeenCalled();
});
it('requires an authenticated caller before reading or writing snapshots',async()=>{
 const network=vi.fn();vi.stubGlobal('fetch',network);expect((await invoke('/rest/v1/suppliers','GET',undefined,false)).status).toBe(400);expect(network).not.toHaveBeenCalled();
});

it('recalculates generated row amounts and parent totals only in the local copy',async()=>{
 const network=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify(String(_input).includes('purchase_order_items')?[{id:'item-local',company_id:company,purchase_order_id:'po-local',quantity:2,unit_price:25,discount_percent:0,vat_rate:22,line_total:50,vat_amount:11}]:[{id:'po-local',company_id:company,subtotal:50,vat_total:11,total:61}]),{status:200}));vi.stubGlobal('fetch',network);
 const saved=await invoke('/rest/v1/purchase_order_items?id=eq.item-local','PATCH',{quantity:3});expect(saved.status).toBe(200);expect(saved.data[0].line_total).toBe(75);expect(saved.data[0].vat_amount).toBe(16.5);
 const loaded=await invoke('/rest/v1/purchase_orders?id=eq.po-local','GET');expect(loaded.data[0]).toMatchObject({subtotal:75,vat_total:16.5,total:91.5});expect(network.mock.calls.every(([,options])=>!options?.method||options.method==='GET')).toBe(true);
});

it('saves native computo payload and private costs locally with revision conflicts',async()=>{
 const network=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify([{id:'draft-computo',company_id:company,revision:7,payload:{original:true}}]),{status:200}));vi.stubGlobal('fetch',network);
 const args={p_company_id:company,p_id:'draft-computo',p_revision:7,p_payload:{economia:{pagamenti:[1800.25,3079.75]}},p_total:4880,p_costi:{voce:'25'}};
 const result=await invoke('/rest/v1/rpc/computo_preventivo_salva_progressivo','POST',args);expect(result.status).toBe(200);expect(result.data.revision).toBe(8);
 const loaded=await invoke('/rest/v1/computo_preventivo_drafts?id=eq.draft-computo','GET');expect(loaded.data[0].payload).toEqual(args.p_payload);
 const conflict=await invoke('/rest/v1/rpc/computo_preventivo_salva_progressivo','POST',args);expect(conflict.status).toBe(409);expect(network.mock.calls.every(([,options])=>!options?.method||options.method==='GET')).toBe(true);
});

it('signs existing private files for reading while uploads and deletion stay blocked',async()=>{
 const network=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify({signedURL:'/signed/synthetic'}),{status:200}));vi.stubGlobal('fetch',network);
 expect((await invoke('/storage/v1/object/sign/whatsapp-media/company/audio.wav','POST',{expiresIn:600})).status).toBe(200);
 expect(network).toHaveBeenCalledTimes(1);expect(String(network.mock.calls[0][0])).toContain('/storage/v1/object/sign/whatsapp-media/');
 expect((await invoke('/storage/v1/object/whatsapp-media/company/audio.wav','POST',{data:'upload'})).status).toBe(400);
 expect((await invoke('/storage/v1/object/whatsapp-media/company/audio.wav','DELETE')).status).toBe(400);expect(network).toHaveBeenCalledTimes(1);
});
it('template creation remains local and cannot write to another company',async()=>{
 const network=vi.fn(async(_input:RequestInfo|URL,_options?:RequestInit)=>new Response('[]',{status:200}));vi.stubGlobal('fetch',network);
 const saved=await invoke('/rest/v1/email_templates','POST',{company_id:company,name:'DEMO locale',subject:'Consegna',body_text:'Testo inventato',category:'generale'});expect(saved.status).toBe(200);
 const loaded=await invoke(`/rest/v1/email_templates?company_id=eq.${company}`,'GET');expect(loaded.data).toEqual(expect.arrayContaining([expect.objectContaining({name:'DEMO locale'})]));
 expect((await invoke('/rest/v1/email_templates','POST',{company_id:'other-company',name:'Vietato'})).status).toBe(400);expect(network.mock.calls.every(([,options])=>!options?.method||options.method==='GET')).toBe(true);
});
it('conserva versioni e modelli in locale e rifiuta riferimenti ad altre aziende',async()=>{
 const root=mkdtempSync(resolve(tmpdir(),'studio-versioni-'));
 vi.stubEnv('HOME',root);
 try{
 const network=vi.fn(async()=>new Response('[]',{status:200}));
 vi.stubGlobal('fetch',network);
 const path='/rest/v1/rpc/studio_versioni_locali';
 const id=company+':computo';
 const versione={nome:'Ingresso',campi:{premessa:'Preventivo'}};
 expect((await invoke(path,'POST',{company,id,versione},false)).status).toBe(400);
 expect((await invoke(path,'POST',{company,id:'altra:computo',versione})).status).toBe(400);
 expect((await invoke(path,'POST',{company,id,versione})).status).toBe(200);
 expect((await invoke(path,'POST',{company,id})).data[0]).toMatchObject(versione);
 expect((await invoke(path,'POST',{company,id:company+':bagni:completo'})).data).toEqual([]);
 const table='/rest/v1/computo_modelli';
 const model={company_id:company,impostazioni:{premessa:'Prova'}};
 expect((await invoke(table,'POST',model)).status).toBe(200);
 expect((await invoke(table+'?company_id=eq.'+company+'&select=impostazioni','GET')).data).toEqual([{impostazioni:model.impostazioni}]);
 expect((await invoke('/rest/v1/modelli_libreria_azienda','POST',{company_id:company,chiave:'eic:full-bgn-module:v1:altro:bagni',contenuto:{}})).status).toBe(400);
 expect(network).toHaveBeenCalledTimes(1);
 const fv='/storage/v1/object/sign/fv-progetti/'+company+'/'+userId+'/123-FV1-vendita.html';
 expect((await invoke(fv,'POST',{expiresIn:120})).status).toBe(200);
 expect((await invoke(fv,'POST',{expiresIn:600})).status).toBe(400);
 expect((await invoke(fv.replace(company,'altro'),'POST',{expiresIn:120})).status).toBe(400);
 expect((await invoke(fv.replace('vendita','tecnico'),'POST',{expiresIn:120})).status).toBe(400);
 expect((await invoke('/storage/v1/object/sign/quote-template-assets/altro/logo.png','POST',{expiresIn:600})).status).toBe(400);
 expect((await invoke('/storage/v1/object/sign/quote-template-assets/'+company+'/logo.png','POST',{expiresIn:600})).status).toBe(200);
 expect((await invoke('/storage/v1/object/quote-template-assets/'+company+'/logo.png','POST',{data:'upload'})).status).toBe(400);
 expect(network).toHaveBeenCalledTimes(3);
 }finally{rmSync(root,{recursive:true,force:true})}
});

import { SALES_AREAS } from '@/lib/moduli-vendita/areas';
it.each(Object.entries({rst:'ristrutturazione', bgn:'bagni',clm:'climatizzazione',ele:'elettrico',idr:'termoidraulico',pav:'pavimenti',pis:'piscine',tet:'tetti'}))('salva e riapre il modello %s solo nella copia locale',async(prefix,modulo)=>{
 const network=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response('[]'));
 vi.stubGlobal('fetch',network);
 const path='/rest/v1/'+prefix;
 try {
 const modelId=SALES_AREAS.find(a=>a.sourceModule===modulo)!.interventions[0].id;
 const modello_snapshot={version:1,companyId:company,modulo,modelId,template:{company_id:company,pdf_blocchi:{modulo_intervento:modelId}}};
 const body={company_id:company,modello_snapshot};
 expect((await invoke(path+'_progetti','POST',{...body,modello_snapshot:{...modello_snapshot,modulo:'altro'}})).status).toBe(400);
 const saved=await invoke(path+'_progetti','POST',body);
 expect(saved.status).toBe(200);
 const id=saved.data[0].id;
 const route=path+'_progetti?id=eq.'+id;
 expect((await invoke(route,'PATCH',{cliente_nome:'Demo'})).data[0].cliente_nome).toBe('Demo');
 const rpc='/rest/v1/rpc/computo_salva_atomico';
 const args={p_prefisso:prefix,p_progetto_id:id,p_righe:[{company_id:company,progetto_id:id,descrizione:'Posa'}],p_totali:{totale:122,totale_imponibile:100}};
 expect((await invoke(rpc,'POST',args)).status).toBe(200);
 expect((await invoke(rpc,'POST',{...args,p_righe:[{company_id:'altra',progetto_id:id}]})).status).toBe(400);
 expect((await invoke(route,'GET')).data[0]).toMatchObject({...body,totale:122,cliente_nome:'Demo'});
 expect((await invoke(path+'_computo_voci?progetto_id=eq.'+id,'GET')).data[0].descrizione).toBe('Posa');
 expect(network.mock.calls.every(([,options])=>!options?.method||options.method==='GET')).toBe(true);
 } finally {
 for(const suffix of ['_progetti','_computo_voci'])rmSync(resolve('work/ufficio-local-copy',userId+'-'+prefix+suffix+'.json'),{force:true});
 }
});
