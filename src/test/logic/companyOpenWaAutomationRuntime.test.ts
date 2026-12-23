import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { describe,it,expect,vi } from 'vitest';
import { PLATFORM_ADMIN_COMPANY_ID,PLATFORM_ACTION_IDS,COMPANY_ONLY_ACTION_IDS,isPlatformCompany } from '../../../supabase/functions/_shared/platformAutomation';
import { actionConfigErrors } from '../../../supabase/functions/_shared/automationValidation';
import { commercialActionAllowed,commercialRenderFence } from '../../../supabase/functions/_shared/commercialAutomation';
import { azioneVersoIlContatto,eLeadDiProva } from '../../../supabase/functions/_shared/leadDiProva';
const company='11111111-1111-4111-8111-111111111111',session='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',actor='33333333-3333-4333-8333-333333333333',contact='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const sentAt='2026-12-01T10:00:00.000Z';
const queueId='44444444-4444-4444-8444-444444444444';
// Explicit server authorization for an unconfigured legacy company, with a valid captured proof.
const legacyFence={queue_id:queueId,actor_id:actor,revision:0,scope:null as null,definition_hash:'legacy-definition',permissions_hash:'legacy-permissions'};
const source=readFileSync('supabase/functions/process-automation/index.ts','utf8');
function engine(status='queued',flowExists=true,sentProof:'present'|'missing'|'error'='present',actionAllowed=true){
 const textResolver=vi.fn(async(_a:unknown,text:string)=>text);
 const ast=ts.createSourceFile('worker.ts',source,ts.ScriptTarget.Latest,true);
 const fn=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='executeAction')!;
 const code=ts.transpileModule(fn.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 const enqueue=vi.fn(async()=>({id:'job',status,duplicate:false}));
 const calls:any[]=[];
 const response=(table:string):{data:Record<string,unknown>|null;error:{message:string}|null}=>{
  if(table==='automation_flows')return {data:flowExists?{created_by:actor,status:'published',deleted_at:null}:null,error:null};
  if(table==='company_openwa_messages')return {data:sentProof==='present'?{id:'message-proof',created_at:sentAt}:null,error:sentProof==='error'?{message:'proof lookup unavailable'}:null};
  throw new Error(`Unexpected runtime query: ${table}`);
 };
 const rpc=vi.fn(async(name:string)=>{
  if(name==='commercial_automation_action_allowed')return {data:actionAllowed,error:null};
  if(name==='commercial_automation_render_fence')return {data:legacyFence,error:null};
  throw new Error(`Unexpected runtime RPC: ${name}`);
 });
 const db={rpc,from(table:string){const q:any=new Proxy({}, {get(_o,m){if(m==='then')return (yes:any)=>Promise.resolve(response(table)).then(yes);return (...args:any[])=>{calls.push([table,m,...args]);return q;};}});return q;}};
 const run=vm.runInNewContext(`${code};executeAction`,{azioneVersoIlContatto,eLeadDiProva,console,Date,Set,Map,Number,String,commercialActionAllowed,commercialRenderFence,PLATFORM_ADMIN_COMPANY_ID,PLATFORM_ACTION_IDS,COMPANY_ONLY_ACTION_IDS,isPlatformCompany,UUID_RE:/^[0-9a-f-]{36}$/i,solariaSkipOutgoing:()=>false,isSolariaCompat:()=>false,runSolariaAction:async():Promise<null>=>null,actionConfigErrors,resolveAutomationRecord:async()=>({id:contact,phone:'+393330000000'}),resolveContactText:textResolver,senzaSpazioPrimaDellaVirgola:(s:string)=>s,enqueueCompanyOpenWa:enqueue});
 return {enqueue,calls,rpc,textResolver,run:(cid=company,patch:any={},rinvii?:number)=>run(db,{...patch,item_id:'invia_whatsapp_locale_azienda',sessione_locale:session,messaggio:'Promemoria',finalita:'marketing'},contact,cid,{id:queueId,flow_id:'55555555-5555-4555-8555-555555555555',current_node_id:'node',entity_type:'contact',context_json:{payload:{},...(rinvii===undefined?{}:{_defer_count:rinvii})}})};
}
describe('Actual automation runtime company queue branch',()=>{
 it('defers sequence advancement until the queued message is accepted',async()=>{const e=engine();const result=await e.run();expect(result).toMatchObject({success:false,defer:true,deferMinutes:1});expect(e.enqueue).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({companyId:company,sessionId:session,actorId:actor,contactId:contact,purpose:'marketing',sourceKey:`automation:${queueId}:node`,commercialRenderFence:legacyFence}));expect(e.calls).toContainEqual(['automation_flows','eq','company_id',company]);});
 it('un invio della sera regge fino al mattino entro i 48 rinvii',async()=>{const e=engine();let minuti=0;for(let i=0;i<48;i++)minuti+=(await e.run(company,{},i)).deferMinutes;expect((await e.run(company,{},9)).deferMinutes).toBe(1);expect((await e.run(company,{},10)).deferMinutes).toBe(30);expect(minuti).toBeGreaterThan(12*60);});
 it('checks the persisted queue and normalized action before capturing the legacy fence',async()=>{const e=engine();await e.run();expect(e.rpc).toHaveBeenNthCalledWith(1,'commercial_automation_action_allowed',{p_company_id:company,p_queue_id:queueId,p_config:expect.objectContaining({item_id:'invia_whatsapp_locale_azienda',sessione_locale:session,whatsapp_text:'Promemoria'})});expect(e.rpc).toHaveBeenNthCalledWith(2,'commercial_automation_render_fence',{p_company_id:company,p_queue_id:queueId});expect(e.rpc.mock.invocationCallOrder[1]).toBeLessThan(e.enqueue.mock.invocationCallOrder[0]);});
 it('refuses revoked action access before resolving data, capturing a fence or enqueuing',async()=>{const e=engine('queued',true,'present',false);expect(await e.run()).toMatchObject({success:false,error:'Azione non autorizzata nell’ambito commerciale corrente'});expect(e.rpc).toHaveBeenCalledOnce();expect(e.calls).toEqual([]);expect(e.enqueue).not.toHaveBeenCalled();});
 it('passes the opaque attachment reference into the tenant queue',async()=>{const e=engine();await e.run(company,{allegato_locale:{id:'66666666-6666-4666-8666-666666666666'}});expect(e.enqueue).toHaveBeenCalledWith(expect.anything(),expect.objectContaining({mediaId:'66666666-6666-4666-8666-666666666666'}));});
 it('advances only after the stable queue job is sent',async()=>{const e=engine('sent');expect(await e.run()).toMatchObject({success:true,output:{status:'sent',sent_at:sentAt}});expect(e.calls).toEqual(expect.arrayContaining([
  ['company_openwa_messages','select','id,created_at'],
  ['company_openwa_messages','eq','company_id',company],
  ['company_openwa_messages','eq','request_id','job'],
  ['company_openwa_messages','eq','session_id',session],
  ['company_openwa_messages','eq','direction','outbound'],
 ]));expect(e.enqueue).toHaveBeenCalledTimes(1);});
 it.each(['missing','error'] as const)('does not advance or re-enqueue when the sent timestamp proof is %s',async proof=>{const e=engine('sent',true,proof);const result=await e.run();expect(result).toMatchObject({success:false,error:'Conferma temporale dell’invio Locale non disponibile'});expect(result.defer).not.toBe(true);expect(result.output).toBeUndefined();expect(e.enqueue).toHaveBeenCalledTimes(1);});
 it('does not retry or fall back on an ambiguous queue outcome',async()=>{const e=engine('unknown');const result=await e.run();expect(result.success).toBe(false);expect(result.defer).not.toBe(true);expect(result.manualReviewRequired).toBe(true);expect(result.error).toContain('incerto');expect(e.enqueue).toHaveBeenCalledTimes(1);});
 it('resolves date and time from the appointment that started the flow',async()=>{const e=engine();await e.run();expect(e.textResolver).toHaveBeenCalledWith(expect.anything(),'Promemoria',expect.anything(),company,expect.objectContaining({entityId:contact,queueItem:expect.objectContaining({id:queueId})}));});
 it('refuses the tenant node inside the platform company',async()=>{const e=engine();expect((await e.run(PLATFORM_ADMIN_COMPANY_ID)).success).toBe(false);expect(e.enqueue).not.toHaveBeenCalled();});
 it('does not enqueue if the company-owned published flow is unavailable',async()=>{const e=engine('queued',false);expect((await e.run()).success).toBe(false);expect(e.enqueue).not.toHaveBeenCalled();});
});
