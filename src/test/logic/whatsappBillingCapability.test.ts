import {describe,it,expect,vi} from "vitest";
import {billingCapability} from "../../../supabase/functions/whatsapp-ai-processor/billingCapability";
import {filterToolsByGrants} from "../../../supabase/functions/whatsapp-ai-processor/tools/registry";
import {guidaOperativa} from "../../../supabase/functions/whatsapp-ai-processor/aiutoOperativo";
const office={matched:true,kind:"ufficio" as const,user_id:"verified",company_id:"company",role_grants:["preventivi.ai","fatture.read","rapportino.write"]};
describe("WA tool availability shares the verified fiscal capability",()=>{
 it("retains an inherited office reader and every unrelated grant",async()=>{
  const rpc=vi.fn().mockResolvedValue({data:true,error:null});
  expect(await billingCapability(office,{rpc})).toEqual({grants:["preventivi.ai","rapportino.write","fatture.read"],unavailable:false});
  expect(rpc).toHaveBeenCalledWith("authorization_billing_whatsapp_allowed",{_company:"company",_actor:"verified"});
 });
 it("adds positive1 without a coarse grant before constructing tools and Help",async()=>{
  const result=await billingCapability({...office,role_grants:["preventivi.ai"]},{rpc:async()=>({data:true,error:null})});
  const names=new Set(filterToolsByGrants(result.grants).map(t=>t.name));
  expect(names.has("apri_fatture_cliente")).toBe(true);expect(guidaOperativa(names,"ufficio")).toContain("fatture");
 });
 it("removes a stale coarse grant after deny1 from both tools and Help",async()=>{
  const result=await billingCapability(office,{rpc:async()=>({data:false,error:null})});
  expect(result.grants).toEqual(["preventivi.ai","rapportino.write"]);
  const names=new Set(filterToolsByGrants(result.grants).map(t=>t.name));expect(names.has("apri_fatture_cliente")).toBe(false);expect(guidaOperativa(names,"ufficio")).not.toContain("fatture");
 });
 it("keeps native admin and worker authority without a fiscal RPC",async()=>{
  const rpc=vi.fn();
  for(const kind of ["admin","operaio","unknown"] as const){
   const input={...office,kind};expect(await billingCapability(input,{rpc})).toEqual({grants:input.role_grants,unavailable:false});
  }
  expect(rpc).not.toHaveBeenCalled();
 });
 it("does not promote unmatched identities or a user without a UID",async()=>{
  const rpc=vi.fn();
  const inputs:Array<Parameters<typeof billingCapability>[0]>=[{...office,matched:false,role_grants:[]},{...office,user_id:null,role_grants:[]}];
  for(const input of inputs)expect(await billingCapability(input,{rpc})).toEqual({grants:[],unavailable:false});
  expect(rpc).not.toHaveBeenCalled();
 });
 it("reports RPC failure explicitly and preserves all other tools without exposing invoices",async()=>{
  const responses:Array<{data:unknown;error:unknown}>=[{data:true,error:{code:"offline"}},{data:null,error:null},{data:"true",error:null}];
  for(const response of responses){
   expect(await billingCapability(office,{rpc:async()=>response})).toEqual({grants:["preventivi.ai","rapportino.write"],unavailable:true});
  }
  expect(await billingCapability(office,{rpc:async()=>{throw Error("offline");}})).toEqual({grants:["preventivi.ai","rapportino.write"],unavailable:true});
 });
});
