import { describe,it,expect } from "vitest";
import current from "../fixtures/authorization-current-snapshots.json";
import december5 from "../fixtures/authorization-current-snapshots-20261205.json";
import { mapDbRowToPermissions } from "@/hooks/usePermissions";
import { billingAuthorization,BILLING_ACTIONS } from "@/lib/authorization/billingAccess";
import type { AuthorizationResult } from "../../../shared/authorization/types";
const inherited=(_id:string,allowed:boolean):AuthorizationResult=>({allowed,reason:"legacy"});
const base=()=>({...mapDbRowToPermissions({can_view_billing:true}),isLoading:false});
describe("granular fiscal actions retain today's actual billing capabilities",()=>{
 it("preserves both independent cohorts, including SampleAccount and every SampleTenant form",()=>{
  for(const sample of [...current.cases,...december5.cases]){
   const p={...mapDbRowToPermissions(sample.permissions),isLoading:false};
   const write=p.canViewBilling&&!p.solaLettura;
   expect(billingAuthorization(p,inherited),`shape ${sample.sample}`).toEqual({read:p.canViewBilling,create:write,edit:write,emit:write,send:write,recover:write,credit:write,remove:write,export:p.canViewBilling});
  }
 });
 it("changes only the selected activity and preserves the other inherited paths",()=>{
  const decide=(id:string,native:boolean):AuthorizationResult=>id===BILLING_ACTIONS.send?{allowed:false,reason:"explicit-deny"}:inherited(id,native);
  expect(billingAuthorization(base(),decide)).toMatchObject({read:true,edit:true,emit:true,send:false,recover:true,export:true});
 });
 it("requires consultation for mutations and waits for verification of positive grants",()=>{
  const p={...base(),canViewBilling:false,actionPolicy:{version:1 as const,actions:{[BILLING_ACTIONS.read]:{decision:"allow" as const,scope:"company" as const},[BILLING_ACTIONS.create]:{decision:"allow" as const,scope:"company" as const}}}};
  const all=():AuthorizationResult=>({allowed:true,reason:"explicit-allow"});
  expect(billingAuthorization(p,all,true)).toMatchObject({read:false,create:false});
  expect(billingAuthorization(p,all,false)).toMatchObject({read:true,create:true});
  expect(billingAuthorization({...p,solaLettura:true},all,false)).toMatchObject({read:true,create:false,emit:false});
 });
 it("keeps independent source export without granting generic billing",()=>{
  const p={...base(),canViewBilling:false};
  expect(billingAuthorization(p,inherited,false,true)).toMatchObject({read:false,create:false,export:true});
  const denied=(id:string,native:boolean):AuthorizationResult=>id===BILLING_ACTIONS.export?{allowed:false,reason:"explicit-deny"}:inherited(id,native);
  expect(billingAuthorization(p,denied,false,true)).toMatchObject({read:false,export:false});
 });
});
