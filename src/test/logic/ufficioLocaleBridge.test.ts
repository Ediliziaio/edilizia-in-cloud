// @vitest-environment node
import { Readable } from 'node:stream';
import { resolve } from 'node:path';
import { rmSync } from 'node:fs';
import { afterEach,beforeEach,expect,it,vi } from 'vitest';
const company='a1000000-0000-4000-a000-000000000002',userId='00000000-0000-4000-a000-000000000812';
vi.mock('@supabase/supabase-js',()=>({createClient:()=>({auth:{getUser:async()=>({data:{user:{id:userId}},error:null as null})},from:()=>({select:()=>({ilike:async()=>({data:[{id:company,name:'Demo Azienda 2 S.r.l.'}],error:null as null})})})})}));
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
