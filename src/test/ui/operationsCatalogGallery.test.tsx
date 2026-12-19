import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
const m=vi.hoisted(()=>({companyId:"d2000000-0000-4000-a000-000000000002",actorId:"d2000000-0000-4000-a000-000000000010",inserts:[] as {table:string;value:Record<string,unknown>|unknown[]}[],readOnly:false,viewAs:null as string|null,pendingFlow:null as Promise<{data:{id:string};error:null}>|null,updates:vi.fn(),navigate:vi.fn()}));
vi.mock("@/hooks/useEffectiveCompanyId",()=>({useEffectiveCompanyId:()=>m.companyId}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:m.actorId},effectiveCompany:{id:m.companyId},viewAsRole:m.viewAs})}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewMarketingAutomations:true,solaLettura:m.readOnly})}));
vi.mock("@/hooks/useMarketingRoutePrefix",()=>({useMarketingRoutePrefix:()=>"/azienda/marketing"}));
vi.mock("react-router-dom",()=>({useNavigate:()=>m.navigate}));
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=>(s:string)=>s}));
vi.mock("sonner",()=>({toast:{error:vi.fn(),success:vi.fn()}}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
 from:(table:string)=>({
  insert:(value:Record<string,unknown>|unknown[])=>{
   m.inserts.push({table,value});
   return {select:()=>({single:()=>m.pendingFlow??Promise.resolve({data:{id:"created-flow"},error:null})}),then:(resolve:(value:unknown)=>unknown)=>Promise.resolve({data:null,error:null}).then(resolve)};
  },update:m.updates,
 }),rpc:vi.fn(),
}}));
import { AutomazioniTemplateGallery } from "@/components/automazioni/AutomazioniTemplateGallery";
beforeEach(()=>{m.companyId="d2000000-0000-4000-a000-000000000002";m.inserts=[];m.readOnly=false;m.viewAs=null;m.pendingFlow=null;vi.clearAllMocks();});afterEach(cleanup);
function show(cerca:string){return render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><AutomazioniTemplateGallery cerca={cerca}/></QueryClientProvider>);}
describe("Operational presets in the existing template writer",()=>{
 it("persists an OFF draft through the native gallery path with no publish",async()=>{
  show("Preparare il passo successivo");fireEvent.click(screen.getByRole("button",{name:"Crea bozza disattivata"}));
  await waitFor(()=>expect(m.navigate).toHaveBeenCalledWith("/azienda/marketing/automazioni/created-flow"));
  expect(m.inserts[0]).toMatchObject({table:"automation_flows",value:{company_id:m.companyId,created_by:m.actorId,status:"draft",config_json:{operations_policy:{mode:"off",channel:"whatsapp_meta",allowed_actions:["crea_task"]}}}});
  expect(m.inserts.map(row=>row.table)).toEqual(["automation_flows","automation_nodes","automation_connections"]);expect(m.updates).not.toHaveBeenCalled();
  const nodes=m.inserts[1].value as {config_json:Record<string,unknown>}[];expect(nodes[1].config_json).toMatchObject({assegnato_a:m.actorId,action_type:"crea_task"});
 });
 it("does not write nodes or navigate after the selected company changes during creation",async()=>{
  let resolveFlow!:(value:{data:{id:string};error:null})=>void;m.pendingFlow=new Promise(resolve=>{resolveFlow=resolve;});const view=show("Preparare il passo successivo");fireEvent.click(screen.getByRole("button",{name:"Crea bozza disattivata"}));expect(m.inserts).toHaveLength(1);
  m.companyId="d2000000-0000-4000-a000-000000000003";view.rerender(<QueryClientProvider client={new QueryClient()}><AutomazioniTemplateGallery cerca="Preparare il passo successivo"/></QueryClientProvider>);
  await act(async()=>{resolveFlow({data:{id:"created-flow"},error:null});});expect(m.inserts).toHaveLength(1);expect(m.navigate).not.toHaveBeenCalled();
 });
 it("keeps creation disabled for read-only and view-as profiles",()=>{
  m.readOnly=true;show("Preparare il passo successivo");fireEvent.click(screen.getByRole("button",{name:"Crea bozza disattivata"}));expect(m.inserts).toHaveLength(0);cleanup();m.readOnly=false;m.viewAs="company_staff";show("Preparare il passo successivo");fireEvent.click(screen.getByRole("button",{name:"Crea bozza disattivata"}));expect(m.inserts).toHaveLength(0);
 });
 it("does not offer creation for a use case whose event integration is missing",()=>{
  show("Rapportino non ricevuto");expect(screen.queryByRole("button",{name:"Crea bozza disattivata"})).toBeNull();expect(m.inserts).toHaveLength(0);
 });
 it("keeps this operational company catalogue out of the platform admin gallery",()=>{
  m.companyId=PLATFORM_ADMIN_COMPANY_ID;show("Preparare il passo successivo");expect(screen.queryByRole("region",{name:"Automazioni operative"})).toBeNull();expect(m.inserts).toHaveLength(0);
 });
});
