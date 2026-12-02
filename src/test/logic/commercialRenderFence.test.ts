import {it,expect,vi} from 'vitest';
import {commercialRenderFence,assertCommercialRenderFence} from '../../../supabase/functions/_shared/commercialAutomation';
import {assertCommercialMessageSend} from '../../../supabase/functions/_shared/commercialMessaging';
const company='10000000-0000-4000-a000-000000000001',queue='10000000-0000-4000-a000-000000000002',actor='10000000-0000-4000-a000-000000000003',pipe='10000000-0000-4000-a000-000000000004';
const proof=()=>({queue_id:queue,actor_id:actor,revision:0,scope:{pipeline_id:pipe,calendar_id:null as null,opportunity_id:null as null},definition_hash:'definition',permissions_hash:'financial-authorized'});
it.each(['actor_id','revision','definition_hash','permissions_hash','scope'])('blocks buffered content after %s changes even while edit remains allowed',async(field)=>{
 const captured=proof();const changed={...captured,[field]:field==='revision'?1:field==='scope'?null:field==='actor_id'?company:'changed'};
 const db={rpc:vi.fn(async(name:string)=>name==='commercial_automation_render_fence'?{data:changed,error:null as null}:{data:{allowed:true,scope:captured.scope},error:null as null})};
 await expect(assertCommercialMessageSend(db,{companyId:company,channel:'whatsapp',queueId:queue,to:'393331234567',internal:true,renderFence:captured})).rejects.toThrow('permessi o configurazione');expect(db.rpc).toHaveBeenCalledOnce();
});
it('canonicalizes scope field ordering without ignoring any security field',async()=>{const f=proof(),db={rpc:vi.fn().mockResolvedValue({data:{...f,scope:{opportunity_id:null as null,calendar_id:null as null,pipeline_id:pipe}},error:null as null})};await expect(assertCommercialRenderFence(db,company,queue,f)).resolves.toBeUndefined();});
it.each([null,{},'old-legacy-token',{...proof(),queue_id:company},{...proof(),revision:'0'}])('never treats absent or malformed proof as a legacy authorization',async(data)=>{const db={rpc:vi.fn().mockResolvedValue({data,error:null as null})};await expect(commercialRenderFence(db,company,queue)).rejects.toThrow();});
it('requires the captured proof for internal queue sends and does not invent a fresh proof at send time',async()=>{const db={rpc:vi.fn()};await expect(assertCommercialMessageSend(db,{companyId:company,channel:'sms',queueId:queue,to:'393331234567',internal:true})).rejects.toThrow();expect(db.rpc).not.toHaveBeenCalled();});
it('checks before every provider failover and propagates revocation instead of trying another provider',async()=>{
 const [{readFileSync},vm,ts]=await Promise.all([import('node:fs'),import('node:vm'),import('typescript')]);const source=readFileSync('supabase/functions/_shared/emailProvider.ts','utf8'),ast=ts.createSourceFile('provider.ts',source,ts.ScriptTarget.Latest,true);const node=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='sendViaProviderWithFailover')!;const compiled=ts.transpileModule(node.getText(ast).replace('export ',''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 let revision=0,attempts=0;const db={rpc:async()=>({data:{...proof(),revision},error:null as null})};
 const send=vm.runInNewContext(compiled+';sendViaProviderWithFailover',{getPlatformSetting:async()=>['fallback'],parseProviderList:(p:any)=>p,loadProviderSettingsForFallback:async()=>({provider:'fallback',apiKey:'mock'}),shouldFailover:()=>true,sendViaProvider:async()=>{attempts++;revision++;return{ok:false,status:500};}});
 await expect(send('marketing',{provider:'primary',apiKey:'mock'},{to:['isolated@example.invalid'],subject:'buffered 900',html:'900'},{beforeAttempt:()=>assertCommercialRenderFence(db,company,queue,proof())})).rejects.toThrow('permessi o configurazione');expect(attempts).toBe(1);
});
