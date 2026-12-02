import {it,expect,vi} from 'vitest';
import {createCommercialScopedDatabase} from '../../../supabase/functions/_shared/commercialScopedDatabase';
it('preserves verified unconfigured legacy writes to a non-document platform table',async()=>{
 const result={data:{id:'saved'},error:null as null};const builder={insert:vi.fn(function(){return this}),select:vi.fn(function(){return this}),maybeSingle:vi.fn(async()=>result)};
 const rpc=vi.fn(async()=>({data:{restricted:false,tables:[],flow_id:'flow',scope:null},error:null as null}));const from=vi.fn((_table:string)=>builder);const db=await createCommercialScopedDatabase({rpc,from},{companyId:'company',queueId:'queue'});
 expect(await (db.from('company_notes') as any).insert({company_id:'company',content:'Legacy'}).select('id').maybeSingle()).toEqual(result);expect(from).toHaveBeenCalledWith('company_notes');
});
it('keeps an unconfigured builder closed if an advanced resource is activated before its execution',async()=>{
 const rpc=vi.fn().mockResolvedValueOnce({data:{restricted:false,tables:[],flow_id:'flow',scope:null},error:null as null}).mockResolvedValue({data:{restricted:true,tables:[],flow_id:'flow',scope:null},error:null as null});const from=vi.fn((_table:string)=>undefined);const db=await createCommercialScopedDatabase({rpc,from},{companyId:'company',queueId:'queue'});
 const result=await (db.from('company_notes') as any).insert({company_id:'company',content:'Private'});expect(result.error?.code).toBe('42501');expect(from).not.toHaveBeenCalled();
});
