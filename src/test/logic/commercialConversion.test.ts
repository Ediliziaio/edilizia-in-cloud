import {expect,it} from 'vitest';
import {applyCommercialConversion,commercialConversionContext} from '../../../supabase/functions/_shared/commercialConversion';
it('does not reuse attribution from the original public contact or disclose denied money',()=>{
 const input={contact:{email:'fixture@example.invalid',meta_campaign_id:'old',meta_lead_id:'old-lead',fbc:'old-cookie'},entity:{value:900,meta_ad_id:'old-ad'},opportunity:{value:900,source:'old'}};
 const result=applyCommercialConversion(input,{scoped:true,money_allowed:false,attribution:{meta_campaign_id:'new',utm_source:'facebook'}});
 expect(result.contact).toMatchObject({email:'fixture@example.invalid',meta_campaign_id:'new',meta_lead_id:null as null,fbc:null as null});expect(result.entity.meta_ad_id).toBeNull();expect(result.opportunity.value).toBeNull();expect(input.contact.meta_campaign_id).toBe('old');
});
it('requires a valid authoritative decision and passes exact source identity',async()=>{
 let args:any;const db={rpc:async(name:string,a:any)=>{args={name,a};return{data:{allowed:false,scoped:true},error:null as null}}};
 expect((await commercialConversionContext(db,{company_id:'company',entity_type:'appointment',entity_id:'appointment'})).allowed).toBe(false);expect(args.a.p_entity_id).toBe('appointment');
 await expect(commercialConversionContext({rpc:async()=>({data:null as null,error:{message:'unavailable'}})},{company_id:'company',entity_type:'contact',entity_id:'contact'})).rejects.toThrow('authorization');
});
