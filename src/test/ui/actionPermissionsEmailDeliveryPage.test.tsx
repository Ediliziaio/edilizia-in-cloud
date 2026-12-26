import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {cleanup,render,screen,waitFor} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import EmailDeliveryPage from "@/pages/azienda/email/EmailDeliveryPage";
import {canEnterEmailDelivery} from "@/lib/authorization/emailAccess";
import {mapDbRowToPermissions,type Permissions} from "@/hooks/usePermissions";
const state=vi.hoisted(()=>({allowed:true,loading:false,userId:"owner" as string|null,company:"company" as string|null,permissions:{} as Permissions,rpc:vi.fn()}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:state.userId?{id:state.userId}:null,effectiveCompany:state.company?{id:state.company}:null})}));
vi.mock("@/hooks/usePermissions",async(original)=>({...await original<typeof import("@/hooks/usePermissions")>(),usePermissions:()=>state.permissions}));
vi.mock("@/contexts/ActionPermissionsContext",()=>({useActionPermissions:()=>({loading:state.loading,decide:()=>({allowed:state.allowed,reason:"legacy"})})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:state.rpc}}));
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=>((s:string)=>s),intlCampo:()=>"it-IT"}));
const view=(client:QueryClient)=><QueryClientProvider client={client}><EmailDeliveryPage/></QueryClientProvider>;
const setup=(client=new QueryClient({defaultOptions:{queries:{retry:false}}}))=>render(view(client));
beforeEach(()=>{state.allowed=true;state.loading=false;state.userId="owner";state.company="company";state.permissions={...mapDbRowToPermissions({can_view_marketing_email:false}),isAdmin:false,isLoading:false,actionPermissionsRevision:0};state.rpc.mockReset().mockResolvedValue({data:[{id:"receipt",inviata_il:"2026-01-01T10:00:00Z",destinatario:"allowed@example.test",oggetto:"Native authorized delivery",stato:"delivered",allegati:["invoice.pdf"]}],error:null});});
afterEach(cleanup);
describe("finite delivery receipt page",()=>{
 it("has a finite state without a selected company and makes no lookup",()=>{
  state.company=null;setup();expect(screen.getByText("Seleziona un’azienda prima di continuare.")).toBeTruthy();expect(state.rpc).not.toHaveBeenCalled();
 });
 it("uses only the finite company-bound reader and renders persisted receipt fields",async()=>{
  setup();expect(await screen.findByText("allowed@example.test")).toBeTruthy();
  expect(state.rpc).toHaveBeenCalledWith("authorization_email_delivery_history",{_company:"company",_limit:100});
  expect(screen.getByText("Consegnata")).toBeTruthy();expect(screen.getByText("invoice.pdf")).toBeTruthy();
 });
 it("masks a real populated cache and stops API calls when receipt reading is revoked",async()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}}),page=setup(client);
  expect(await screen.findByText("allowed@example.test")).toBeTruthy();
  state.allowed=false;page.rerender(view(client));
  expect(screen.queryByText("allowed@example.test")).toBeNull();expect(state.rpc).toHaveBeenCalledTimes(1);
 });
 it("never reuses the previous verified actor's receipt cache in the same company",async()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}}),page=setup(client);
  expect(await screen.findByText("allowed@example.test")).toBeTruthy();
  let finish:(value:{data:unknown[];error:null})=>void=()=>{};
  state.rpc.mockImplementationOnce(()=>new Promise<{data:unknown[];error:null}>(resolve=>{finish=resolve;}));
  state.userId="new-verified-actor";page.rerender(view(client));
  expect(screen.queryByText("allowed@example.test")).toBeNull();
  await waitFor(()=>expect(state.rpc).toHaveBeenCalledTimes(2));
  expect(state.rpc.mock.calls[1][1]).toEqual({_company:"company",_limit:100});
  finish({data:[{id:"new",inviata_il:"2026-01-02",destinatario:"new-actor@example.test",stato:"sent"}],error:null});
  expect(await screen.findByText("new-actor@example.test")).toBeTruthy();
 });
 it("hides warm document receipts as soon as document3 is denied while receipt6 remains allowed",async()=>{
  state.permissions.actionPermissionsRevision=1;
  state.permissions.actionPolicy={version:1,actions:{"email_caselle.6":{decision:"allow",scope:"company"},"email_documenti.3":{decision:"allow",scope:"company"}}};
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}}),page=setup(client);
  expect(await screen.findByText("allowed@example.test")).toBeTruthy();
  let finish:(value:{data:unknown[];error:null})=>void=()=>{};
  state.rpc.mockImplementationOnce(()=>new Promise<{data:unknown[];error:null}>(resolve=>{finish=resolve;}));
  state.permissions={...state.permissions,actionPermissionsRevision:2,actionPolicy:{version:1,actions:{"email_caselle.6":{decision:"allow",scope:"company"},"email_documenti.3":{decision:"deny",scope:"company"}}}};
  page.rerender(view(client));expect(screen.queryByText("allowed@example.test")).toBeNull();
  await waitFor(()=>expect(state.rpc).toHaveBeenCalledTimes(2));
  finish({data:[],error:null});expect(await screen.findByText("Nessun esito email disponibile.")).toBeTruthy();
 });
 it("routes a specific receipt grant without marketing and respects its deny",()=>{
  const p={...mapDbRowToPermissions({can_view_marketing_email:false}),isAdmin:false,isLoading:false,actionPolicy:{version:1 as const,actions:{"email_caselle.6":{decision:"allow" as const,scope:"company" as const}}}};
  expect(canEnterEmailDelivery(p)).toBe(true);expect(p.canViewMarketingEmail).toBe(false);
  expect(canEnterEmailDelivery({...p,canViewMarketingEmail:true,actionPolicy:{version:1,actions:{"email_caselle.6":{decision:"deny",scope:"company"}}}})).toBe(false);
 });
 it("handles a failed finite read without displaying a stale receipt",async()=>{
  state.rpc.mockResolvedValue({data:null,error:{message:"database unavailable"}});setup();
  await waitFor(()=>expect(screen.getByRole("alert")).toHaveTextContent("Impossibile caricare gli esiti delle email."));
  expect(screen.queryByText("allowed@example.test")).toBeNull();
 });
});
