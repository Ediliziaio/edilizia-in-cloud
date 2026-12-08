import { render, screen, fireEvent, cleanup, within, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const api=vi.hoisted(()=>({rpc:vi.fn(),headers:[] as {name:string;value:string}[],signals:[] as AbortSignal[]}));
const auth=vi.hoisted(()=>({user:{id:"actor"},effectiveCompany:{id:"company"},role:"admin",isLoading:false,viewAsRole:null as string|null,viewAsUserId:null as string|null,impersonatedCompanyId:null as string | null}));
const permissions=vi.hoisted(()=>({canViewAutomazioni:true,isLoading:false,loadError:null as string|null,solaLettura:false}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>auth}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>permissions}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{rpc:(...args:unknown[])=>{const promise=api.rpc(...args);const builder={setHeader:(name:string,value:string)=>{api.headers.push({name,value});return builder;},abortSignal:(signal:AbortSignal)=>{api.signals.push(signal);return builder;},then:(resolve:(value:unknown)=>unknown,reject:(value:unknown)=>unknown)=>Promise.resolve(promise).then(resolve,reject)};return builder;}}}));
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=>(s:string)=>s}));
import { OperationsApprovalsPanel } from "@/components/flow-builder/tabs/OperationsApprovalsPanel";
import { OperationsPolicyEditor } from "@/components/flow-builder/tabs/OperationsPolicyEditor";
beforeEach(()=>{auth.user.id="actor";auth.effectiveCompany.id="company";auth.viewAsRole=null;auth.viewAsUserId=null;auth.isLoading=false;permissions.canViewAutomazioni=true;permissions.isLoading=false;permissions.loadError=null;permissions.solaLettura=false;api.headers=[];api.signals=[];});
afterEach(()=>{cleanup();vi.clearAllMocks();vi.useRealTimers();});
const proposal=(id:string)=>({proposal_id:id,hash:"hash-"+id,state:"pending",expires_at:"2099-12-04T20:00:00Z",summary:"Proposta "+id,preview_verified:true,effective_action:{type:"send_whatsapp",text:"Messaggio "+id},source:{phone:"393330000000"}});
function renderPanel(client=new QueryClient({defaultOptions:{queries:{retry:false},mutations:{retry:false}}})){return {client,...render(<QueryClientProvider client={client}><OperationsApprovalsPanel companyId="company" actorId="actor" flowId="flow"/></QueryClientProvider>)};}
describe("Selective persistent Operations approvals",()=>{
 it("confirms only the selected immutable proposal, passing ID and hash instead of edited content",async()=>{
  api.rpc.mockImplementation(async(name:string)=>name==="operations_approvals_list"?{data:[proposal("A"),proposal("B")]}:{data:{changed:true,state:"approved"}});
  renderPanel();const title=await screen.findByText("Proposta B");const article=title.closest("article")!;
  fireEvent.click(within(article).getByRole("button",{name:"Conferma questa azione"}));
  await waitFor(()=>expect(api.rpc).toHaveBeenCalledWith("operations_approval_decide",{p_company:"company",p_proposal:"B",p_hash:"hash-B",p_decision:"approved"}));
  expect(api.rpc.mock.calls.filter(([name])=>name==="operations_approval_decide")).toHaveLength(1);
 });
 it("does not show cached confirmation buttons after a permission/read failure",async()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});client.setQueryData(["operations-approvals","company","actor","flow"],[proposal("A")]);
  api.rpc.mockResolvedValue({data:null,error:new Error("revoked")});renderPanel(client);
  await screen.findByRole("alert");expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();expect(screen.queryByText("Proposta A")).toBeNull();
 });
 it("shows stale or already-decided conflicts without claiming delivery",async()=>{
  api.rpc.mockImplementation(async(name:string)=>name==="operations_approvals_list"?{data:[proposal("A")]}:{data:{changed:false,state:"invalid"}});
  renderPanel();fireEvent.click(await screen.findByRole("button",{name:"Conferma questa azione"}));
  expect(await screen.findByRole("alert")).toHaveTextContent("già decisa");expect(screen.queryByText("Messaggio inviato")).toBeNull();
 });
 it("never interprets raw aliases without the native canonical preview contract",async()=>{
  const row={...proposal("raw"),effective_action:undefined as string | undefined,preview_verified:undefined as boolean | undefined,action:{titolo:"Alias visibile",task_title:"Titolo effettivo"}};
  api.rpc.mockResolvedValue({data:[row]});renderPanel();await screen.findByRole("alert");expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();expect(screen.queryByText("Alias visibile")).toBeNull();
 });
 it("renders only canonical server fields, including notes, priority and zero deadline",async()=>{
  api.rpc.mockResolvedValue({data:[{...proposal("canonical"),action:{titolo:"Alias ignorato",messaggio:"Testo ignorato"},effective_action:{type:"create_task",title:"Titolo effettivo",notes:"Nota effettiva",priority:"alta",category:"generale",assigned_to:"d2000000-0000-4000-a000-000000000010",due_days:0},assignee:{name:"Collaudo Locale"}}]});
  renderPanel();expect(await screen.findByText("Titolo effettivo")).toBeVisible();expect(screen.getByText("Nota effettiva")).toBeVisible();expect(screen.getByText(/Priorità.*alta/)).toBeVisible();expect(screen.getByText(/giorni dalla creazione.*0/)).toBeVisible();expect(screen.queryByText("Alias ignorato")).toBeNull();
 });
 it("enables receipt-backed modes only with a real server capability supplied by parent",()=>{
  const config={operations_policy:{schema_version:1,mode:"approval",channel:"whatsapp_meta",allowed_actions:["crea_task"]}};const change=vi.fn();
  const view=render(<OperationsPolicyEditor config={config} onChange={change}/>);expect(screen.getByRole("option",{name:/Approvazione/})).toBeDisabled();
  view.rerender(<OperationsPolicyEditor config={config} onChange={change} approvalModes={["manual","proposal","approval"]}/>);expect(screen.getByRole("option",{name:/Approvazione/})).not.toBeDisabled();
  fireEvent.click(screen.getByLabelText("Richiedi un amministratore diverso dall’autore"));expect(change).toHaveBeenCalledWith(expect.objectContaining({operations_policy:expect.objectContaining({separate_approver:true})}));
 });
});

function panelElement(client:QueryClient){return <QueryClientProvider client={client}><OperationsApprovalsPanel companyId="company" actorId="actor" flowId="flow"/></QueryClientProvider>;}
it("sends company header and AbortSignal on list and decision",async()=>{
 api.rpc.mockImplementation(async(name:string)=>name==="operations_approvals_list"?{data:[proposal("A")]}:{data:{changed:true}});
 renderPanel();fireEvent.click(await screen.findByRole("button",{name:"Conferma questa azione"}));await waitFor(()=>expect(api.signals.length).toBeGreaterThanOrEqual(2));expect(api.headers.every(h=>h.name==="x-azienda-scheda"&&h.value==="company")).toBe(true);expect(api.signals.every(s=>s instanceof AbortSignal)).toBe(true);
});
it.each(["actor","company","loading","permission-loading","denied","error"])("does not load or decide under invalid authority: %s",async reason=>{
 if(reason==="actor")auth.user.id="other";if(reason==="company")auth.effectiveCompany.id="other";if(reason==="loading")auth.isLoading=true;if(reason==="permission-loading")permissions.isLoading=true;if(reason==="denied")permissions.canViewAutomazioni=false;if(reason==="error")permissions.loadError="revoked";
 renderPanel();expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();expect(api.rpc).not.toHaveBeenCalled();
});
it("immediately hides old contents when an existing permission is revoked",async()=>{
 api.rpc.mockResolvedValue({data:[proposal("A")]});const view=renderPanel();await screen.findByText("Proposta A");permissions.canViewAutomazioni=false;view.rerender(panelElement(view.client));expect(screen.queryByText("Proposta A")).toBeNull();expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();
});
it("masks existing data during refresh and shows errors instead of stale rows",async()=>{
 api.rpc.mockResolvedValueOnce({data:[proposal("A")]});const view=renderPanel();await screen.findByText("Proposta A");let release!:(v:unknown)=>void;api.rpc.mockImplementation(()=>new Promise(r=>release=r));fireEvent.click(screen.getByRole("button",{name:"Aggiorna"}));await waitFor(()=>expect(screen.queryByText("Proposta A")).toBeNull());expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();release({data:null,error:{message:"denied"}});await screen.findByRole("alert");expect(screen.queryByText("Proposta A")).toBeNull();view.client.clear();
});
it.each(["readonly","view-as"])("allows consultation but no decision in %s",async reason=>{
 if(reason==="readonly")permissions.solaLettura=true;else auth.viewAsUserId="other-user";
 api.rpc.mockResolvedValue({data:[proposal("A")]});renderPanel();await screen.findByText("Proposta A");expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();expect(screen.queryByRole("button",{name:"Rifiuta"})).toBeNull();
});
it("aborts an in-flight decision and ignores its result after company change",async()=>{
 let release!:(value:unknown)=>void;api.rpc.mockImplementation((name:string)=>name==="operations_approvals_list"?Promise.resolve({data:[proposal("A")]}):new Promise(r=>release=r));const view=renderPanel();fireEvent.click(await screen.findByRole("button",{name:"Conferma questa azione"}));await waitFor(()=>expect(api.rpc.mock.calls.some(([name])=>name==="operations_approval_decide")).toBe(true));const signal=api.signals.at(-1)!;auth.effectiveCompany.id="other";view.rerender(panelElement(view.client));expect(signal.aborted).toBe(true);release({data:{changed:true}});await waitFor(()=>expect(screen.queryByText("Proposta A")).toBeNull());expect(screen.queryByText("Eseguita")).toBeNull();
});
it("prevents two same-tick clicks from sending two decisions",async()=>{
 let release!:(value:unknown)=>void;api.rpc.mockImplementation((name:string)=>name==="operations_approvals_list"?Promise.resolve({data:[proposal("A")]}):new Promise(r=>release=r));renderPanel();const button=await screen.findByRole("button",{name:"Conferma questa azione"});fireEvent.click(button);fireEvent.click(button);await waitFor(()=>expect(api.rpc.mock.calls.filter(([name])=>name==="operations_approval_decide")).toHaveLength(1));release({data:{changed:true}});
});
it("rejects malformed expirations and hides canonical preview",async()=>{
 api.rpc.mockResolvedValue({data:[{...proposal("A"),expires_at:"invalid"}]});renderPanel();await screen.findByRole("alert");expect(screen.queryByText("Messaggio A")).toBeNull();
});
it("shows approved and applied as separate states, without deciding either again",async()=>{
 api.rpc.mockResolvedValue({data:[{...proposal("A"),state:"approved"},{...proposal("B"),state:"applied"}]});renderPanel();await screen.findByText("Confermata · in attesa di esecuzione");expect(screen.getByText("Eseguita")).toBeVisible();expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();
});
it("does not offer decisions for an expired proposal",async()=>{
 api.rpc.mockResolvedValue({data:[{...proposal("A"),expires_at:"2000-01-01T10:00:00Z"}]});renderPanel();await screen.findByText("Scaduta");expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();expect(screen.queryByRole("button",{name:"Rifiuta"})).toBeNull();
});
it("updates expiration while a proposal stays open, before polling",async()=>{
 vi.useFakeTimers({shouldAdvanceTime:true});vi.setSystemTime(new Date("2026-12-05T12:00:00Z"));api.rpc.mockResolvedValue({data:[{...proposal("A"),expires_at:"2026-12-05T12:00:01.500Z"}]});renderPanel();await screen.findByRole("button",{name:"Conferma questa azione"});await act(async()=>{vi.advanceTimersByTime(2000);});expect(screen.getByText("Scaduta")).toBeVisible();expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();
});
it("does not reuse previews while view-as changes and the new read is pending",async()=>{
 api.rpc.mockResolvedValueOnce({data:[proposal("A")]});const view=renderPanel();await screen.findByText("Proposta A");let release!:(value:unknown)=>void;api.rpc.mockImplementation(()=>new Promise(r=>release=r));auth.viewAsRole="staff";view.rerender(panelElement(view.client));expect(screen.queryByText("Proposta A")).toBeNull();await waitFor(()=>expect(api.rpc.mock.calls.filter(([name])=>name==="operations_approvals_list")).toHaveLength(2));release({data:[proposal("B")]});await screen.findByText("Proposta B");expect(screen.queryByText("Proposta A")).toBeNull();expect(screen.queryByRole("button",{name:"Conferma questa azione"})).toBeNull();
});
it("a late read from the previous authority cannot reveal its preview",async()=>{
 let release!:(value:unknown)=>void;api.rpc.mockImplementation(()=>new Promise(r=>release=r));const view=renderPanel();await waitFor(()=>expect(api.rpc).toHaveBeenCalledTimes(1));const signal=api.signals[0];auth.user.id="other";view.rerender(panelElement(view.client));expect(signal.aborted).toBe(true);await act(async()=>release({data:[proposal("A")]}));expect(screen.queryByText("Proposta A")).toBeNull();
});
it("rechecks and masks proposals on commercial access revocation",async()=>{
 api.rpc.mockResolvedValueOnce({data:[proposal("A")]});renderPanel();await screen.findByText("Proposta A");let release!:(value:unknown)=>void;api.rpc.mockImplementation(()=>new Promise(r=>release=r));act(()=>window.dispatchEvent(new CustomEvent("eic:commercial-access-revoked",{detail:{companyId:"company"}})));expect(screen.queryByText("Proposta A")).toBeNull();await waitFor(()=>expect(api.rpc.mock.calls.filter(([name])=>name==="operations_approvals_list")).toHaveLength(2));release({data:null,error:{message:"revoked"}});await screen.findByRole("alert");expect(screen.queryByText("Proposta A")).toBeNull();
});
it("ignores commercial revocations for another company",async()=>{
 api.rpc.mockResolvedValue({data:[proposal("A")]});renderPanel();await screen.findByText("Proposta A");act(()=>window.dispatchEvent(new CustomEvent("eic:commercial-access-revoked",{detail:{companyId:"other"}})));expect(screen.getByText("Proposta A")).toBeVisible();expect(api.rpc).toHaveBeenCalledTimes(1);
});

it("separates pending decisions from identified completed outcomes without expired consent dates",async()=>{
 api.rpc.mockResolvedValue({data:[proposal("A"),{...proposal("B"),state:"applied",summary:"Attività · Controllare materiali",action_kind:"create_task",effective_action:undefined,source:{}},{...proposal("C"),state:"rejected",summary:"Attività · Verifica fornitore",effective_action:undefined,source:{}}]});
 renderPanel();await screen.findByText("Attività · Controllare materiali");
 expect(screen.getByText("Attività creata")).toBeTruthy();expect(screen.getByText(/Da decidere · 1/)).toBeTruthy();expect(screen.getByText(/Esiti recenti · 2/)).toBeTruthy();
 expect(screen.getAllByRole("button",{name:"Conferma questa azione"})).toHaveLength(1);
 expect(within(screen.getByText("Attività · Verifica fornitore").closest("article")!).queryByText(/Scadenza conferma/)).toBeNull();
});
it("explains internal tasks without presenting the source phone as a message recipient",async()=>{
 api.rpc.mockResolvedValue({data:[{...proposal("A"),effective_action:{type:"create_task",title:"Controllare materiale",assigned_to:"d2000000-0000-4000-a000-000000000010",priority:"normale",category:"generale"}}]});
 renderPanel();await screen.findByText("Controllare materiale");expect(screen.queryByText(/393330000000/)).toBeNull();expect(screen.getByText(/Non viene inviato alcun messaggio/)).toBeTruthy();
});
