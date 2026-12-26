import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { RequireCompanyPermission } from "@/components/auth/RequireCompanyPermission";
import { canEnterEmailDomain, canEnterEmailPreferences, canEnterEmailDelivery, canEnterEmailCleanup, canEnterEmailRules, canEnterMarketingEmail } from "@/lib/authorization/emailAccess";
import { mapDbRowToPermissions, type Permissions } from "@/hooks/usePermissions";
import current from "../fixtures/authorization-current-snapshots.json";
import currentToday from "../fixtures/authorization-current-snapshots-20261205.json";
import { buildSettingsGroups, impostazioneAccessibile } from "@/lib/impostazioni/navigazioneImpostazioni";
import type { StatoPiano } from "@/lib/impostazioni/pianoImpostazioni";

const state=vi.hoisted(()=>({permissions:{} as Permissions}));
vi.mock("@/hooks/usePermissions",async(importOriginal)=>{
 const original=await importOriginal<typeof import("@/hooks/usePermissions")>();
 return {...original,usePermissions:()=>state.permissions};
});
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({refreshAuth:vi.fn()})}));
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=>((s:string)=>s)}));
vi.mock("@/lib/velocity/sentry",()=>({captureVelocityError:vi.fn()}));
const base=():Permissions=>({...mapDbRowToPermissions({can_view_marketing_email:false}),isLoading:false,isAdmin:false});
const piano:StatoPiano={tuttoVisibile:true,pianoLimitato:false,moduloIncluso:()=>true,livelloFunzione:()=>"enabled"};
afterEach(cleanup);
function page(consenti:(p:Permissions)=>boolean){
 render(<MemoryRouter><RequireCompanyPermission permission="canViewMarketingEmail" consenti={consenti}><div>Impostazioni email autorizzate</div></RequireCompanyPermission></MemoryRouter>);
}
describe("actual sender and DNS route guards",()=>{
 it("opens campaign results alone without an inbox or aggregate marketing grant",()=>{
  state.permissions={...base(),canViewMarketing:true,actionPolicy:{version:1,actions:{"can_view_marketing_email.4":{decision:"allow",scope:"company"}}}};
  page(canEnterMarketingEmail);
  expect(screen.getByText("Impostazioni email autorizzate")).toBeTruthy();
  expect(canEnterEmailRules(state.permissions)).toBe(false);
  cleanup();state.permissions={...base(),canViewMarketing:true};page(canEnterMarketingEmail);
  expect(screen.getByText("Accesso negato")).toBeTruthy();
 });
 it("opens cleanup independently of rules without promoting native marketing",()=>{
  state.permissions={...base(),actionPolicy:{version:1,actions:{"email_operativa.8":{decision:"allow",scope:"company"}}}};
  page(canEnterEmailCleanup);
  expect(screen.getByText("Impostazioni email autorizzate")).toBeTruthy();
  expect(state.permissions.canViewMarketingEmail).toBe(false);
  expect(canEnterEmailRules(state.permissions)).toBe(false);
  cleanup();page(canEnterEmailRules);
  expect(screen.getByText("Accesso negato")).toBeTruthy();
 });
 it.each([
  ["email_caselle.4",canEnterEmailPreferences,canEnterEmailDomain],
  ["email_caselle.5",canEnterEmailDomain,canEnterEmailPreferences],
  ["email_caselle.6",canEnterEmailDelivery,canEnterEmailDomain],
 ] as const)("opens only the %s destination without marketing",(action,own,other)=>{
  state.permissions={...base(),actionPolicy:{version:1,actions:{[action]:{decision:"allow",scope:"company"}}}};
  page(own);
  expect(screen.getByText("Impostazioni email autorizzate")).toBeTruthy();
  expect(state.permissions.canViewMarketingEmail).toBe(false);
  cleanup();page(other);
  expect(screen.getByText("Accesso negato")).toBeTruthy();
 });
 it("retains readonly inspection for legacy readers when the write action is denied",()=>{
  state.permissions={...base(),canViewMarketingEmail:true,actionPolicy:{version:1,actions:{"email_caselle.4":{decision:"deny",scope:"company"}}}};
  page(canEnterEmailPreferences);
  expect(screen.getByText("Impostazioni email autorizzate")).toBeTruthy();
 });
 it("does not route an inherited or invalid policy through a different email grant",()=>{
  state.permissions=base();page(canEnterEmailDomain);
  expect(screen.getByText("Accesso negato")).toBeTruthy();
  cleanup();state.permissions={...base(),actionPolicyInvalid:true,actionPolicy:{version:1,actions:{"email_caselle.5":{decision:"allow",scope:"company"}}}};
  page(canEnterEmailDomain);expect(screen.getByText("Accesso negato")).toBeTruthy();
 });
 it("retains every inherited route decision from both independent current cohorts",()=>{
  for(const cohort of[current,currentToday])for(const sample of cohort.cases){
   const p={...mapDbRowToPermissions(sample.permissions),isLoading:false,isAdmin:false};
   expect(canEnterEmailPreferences(p),String(sample.sample)).toBe(p.canViewMarketingEmail);
   expect(canEnterEmailDomain(p),String(sample.sample)).toBe(p.canViewMarketingEmail);
   expect(canEnterEmailDelivery(p),String(sample.sample)).toBe(p.canViewMarketingEmail);
  }
 });
 it.each(["email_caselle.4","email_caselle.5","email_caselle.6"])("keeps menu, hub and search consistent for %s without marketing",(action)=>{
  const p={...base(),actionPolicy:{version:1 as const,actions:{[action]:{decision:"allow" as const,scope:"company" as const}}}};
  const visible=buildSettingsGroups(false,p,piano,false).flatMap(group=>group.items).filter(item=>item.visible).map(item=>item.to);
  expect(visible.includes("/azienda/impostazioni/dominio-email")).toBe(action==="email_caselle.5");
  expect(impostazioneAccessibile("/azienda/impostazioni/dominio-email",p,piano,false)).toBe(action==="email_caselle.5");
  expect(impostazioneAccessibile("/azienda/impostazioni/preferenze-email",p,piano,false)).toBe(action==="email_caselle.4");
  expect(visible.includes("/azienda/impostazioni/esiti-email")).toBe(action==="email_caselle.6");
  expect(impostazioneAccessibile("/azienda/impostazioni/esiti-email",p,piano,false)).toBe(action==="email_caselle.6");
  expect(impostazioneAccessibile("/azienda/impostazioni/integrazioni",p,piano,false)).toBe(false);
 });
 it("applies receipt read denial even to a legacy reader and preserves readonly receipt consultation",()=>{
  state.permissions={...base(),canViewMarketingEmail:true,actionPolicy:{version:1,actions:{"email_caselle.6":{decision:"deny",scope:"company"}}}};
  page(canEnterEmailDelivery);expect(screen.getByText("Accesso negato")).toBeTruthy();
  cleanup();state.permissions={...base(),solaLettura:true,actionPolicy:{version:1,actions:{"email_caselle.6":{decision:"allow",scope:"company"}}}};
  page(canEnterEmailDelivery);expect(screen.getByText("Impostazioni email autorizzate")).toBeTruthy();
 });
});
