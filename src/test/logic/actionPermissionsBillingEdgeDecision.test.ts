import {describe,it,expect,vi} from "vitest";
import {fiscalDocumentAction,fiscalExportAction} from "../../../supabase/functions/_shared/authorizationBillingDecision";
describe("fiscal endpoint overlays",()=>{
 it("keeps independent imported/native export authority only for an exact inherited server result",async()=>{
  expect(await fiscalExportAction(async()=>({data:null,error:null}),true)).toBe(true);
  expect(await fiscalExportAction(async()=>({data:null,error:null}),false)).toBe(false);
  expect(await fiscalExportAction(async()=>({data:true,error:null}),false)).toBe(true);
  expect(await fiscalExportAction(async()=>({data:false,error:null}),true)).toBe(false);
  expect(await fiscalExportAction(async()=>({data:"true",error:null}),true)).toBe(false);
  expect(await fiscalExportAction(async()=>({data:true,error:"unavailable"}),true)).toBe(false);
 });
 it("preserves both native outcomes when the database confirms inheritance",async()=>{
  const check=vi.fn().mockResolvedValue({data:null,error:null});
  expect(await fiscalDocumentAction(check,"c","d","export",true)).toBe(true);
  expect(await fiscalDocumentAction(check,"c","d","export",false)).toBe(false);
 });
 it("accepts only a verified positive and applies a denial before native work",async()=>{
  expect(await fiscalDocumentAction(async()=>({data:true,error:null}),"c","d","send",false)).toBe(true);
  expect(await fiscalDocumentAction(async()=>({data:false,error:null}),"c","d","recover",true)).toBe(false);
 });
 it("fails closed on errors or untrusted truthy data",async()=>{
  for(const data of [{allowed:true},"true",1,undefined]) expect(await fiscalDocumentAction(async()=>({data,error:null}),"c","d","send",true)).toBe(false);
  expect(await fiscalDocumentAction(async()=>({data:true,error:{message:"offline"}}),"c","d","send",true)).toBe(false);
 });
 it("binds every endpoint to its own action and actual document/company",async()=>{
  const check=vi.fn().mockResolvedValue({data:true,error:null});
  for(const [name,id] of [["send","can_view_billing.5"],["recover","can_view_billing.6"],["export","can_view_billing.9"]] as const){
   await fiscalDocumentAction(check,"actual-company","actual-document",name,false);
   expect(check).toHaveBeenLastCalledWith("actual-company","actual-document",id);
  }
 });
});
