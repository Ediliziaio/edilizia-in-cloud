import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const fixture=vi.hoisted(()=>({companyId:"company-a",actorId:"actor-a",error:false,pending:false,fetching:false,viewAs:null as string|null,role:"admin",canView:true,graphError:false,graphFetching:false,nodes:[] as any[],settings:{} as any,queries:[] as any[],mutations:[] as any[],calls:[] as any[]}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:fixture.companyId},user:{id:fixture.actorId},isLoading:false,viewAsUserId:fixture.viewAs,role:fixture.role})}));
vi.mock("@/components/flow-builder/tabs/OperationsApprovalsPanel",()=>({OperationsApprovalsPanel:():null=>null}));
vi.mock("@/hooks/usePermissions",()=>({usePermissions:()=>({canViewMarketingAutomations:fixture.canView,isLoading:false,loadError:null as Error | null,solaLettura:false})}));
vi.mock("@/hooks/useOperationsApprovers",()=>({useOperationsApprovers:()=>({ready:false,data:undefined as unknown})}));
vi.mock("@/lib/campo/lingua/LinguaCampo",()=>({useT:()=>(s:string)=>s}));
vi.mock("@/components/commercial/CommercialAutomationScope",()=>({CommercialAutomationScopeEditor:():null=>null}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{from:(table:string)=>{const q:any={select:()=>q,eq:(key:string,value:string)=>{fixture.calls.push([table,key,value]);return q;},order:()=>q,limit:()=>q,setHeader:(name:string,value:string)=>{fixture.calls.push([table,"header",name,value]);return q;},abortSignal:(signal:AbortSignal)=>{fixture.calls.push([table,"signal",signal]);return q;},then:async(resolve:any)=>resolve({data:fixture.nodes,error:null}),single:async()=>({data:fixture.settings,error:null as Error | null})};return q;}}}));
vi.mock("@tanstack/react-query",()=>({
  useQuery:(options:any)=>{fixture.queries.push(options);return options.queryKey[0]==="flow-settings"?{data:fixture.settings,isPending:fixture.pending,isError:fixture.error,isFetching:fixture.fetching}:options.queryKey[0]==="flow-settings-summary"?{data:fixture.nodes,isSuccess:!fixture.graphError,isError:fixture.graphError,isFetching:fixture.graphFetching}:{data:[] as unknown[]};},
  useQueryClient:()=>({invalidateQueries:vi.fn()}),useMutation:(options:any)=>{fixture.mutations.push(options);return {mutate:vi.fn(),isPending:false,isError:false};},
}));
import { WorkflowImpostazioni } from "@/components/flow-builder/tabs/WorkflowImpostazioni";
const settings=(company="company-a")=>({company_id:company,name:"Automazione di esempio",status:"draft",updated_at:"revision",version:1,config_json:{operations_policy:{schema_version:1,mode:"off",channel:"whatsapp_meta",allowed_actions:[] as unknown[]}},timezone:"Europe/Rome"});
beforeEach(()=>{fixture.companyId="company-a";fixture.actorId="actor-a";fixture.error=false;fixture.pending=false;fixture.fetching=false;fixture.viewAs=null;fixture.role="admin";fixture.canView=true;fixture.graphError=false;fixture.graphFetching=false;fixture.nodes=[{id:"trigger",node_type:"trigger",config_json:{item_id:"contatto_creato"}},{id:"action",node_type:"action",config_json:{item_id:"crea_task"}}];fixture.settings=settings();fixture.queries=[];fixture.mutations=[];fixture.calls=[];});
afterEach(cleanup);
describe("Operations settings context fence",()=>{
  it("includes current company and actor in query key and native tenant filter",async()=>{
    render(<WorkflowImpostazioni flowId="flow"/>);const query=fixture.queries.find(q=>q.queryKey[0]==="flow-settings");
    expect(query.queryKey.slice(0,4)).toEqual(["flow-settings","flow","company-a","actor-a"]);await query.queryFn({signal:new AbortController().signal});
    expect(fixture.calls).toContainEqual(["automation_flows","company_id","company-a"]);
  });
  it("discards unsaved policy and hides stale data when switching tenant",()=>{
    const view=render(<WorkflowImpostazioni flowId="flow"/>);fireEvent.change(screen.getByLabelText("Modalità di esecuzione"),{target:{value:"automatic"}});
    expect(screen.getByLabelText("Modalità di esecuzione")).toHaveValue("automatic");
    fixture.companyId="company-b";view.rerender(<WorkflowImpostazioni flowId="flow"/>);
    expect(screen.queryByLabelText("Modalità di esecuzione")).toBeNull();expect(screen.getByRole("alert")).toHaveTextContent("Impostazioni non disponibili");
    fixture.settings=settings("company-b");view.rerender(<WorkflowImpostazioni flowId="flow"/>);
    expect(screen.getByLabelText("Modalità di esecuzione")).toHaveValue("off");
  });
  it.each(["error","pending","fetching"])("does not show cached policy after a %s read",state=>{
    const view=render(<WorkflowImpostazioni flowId="flow"/>);expect(screen.getByLabelText("Modalità di esecuzione")).toBeVisible();
    if(state==="error")fixture.error=true;else if(state==="fetching")fixture.fetching=true;else fixture.pending=true;view.rerender(<WorkflowImpostazioni flowId="flow"/>);
    expect(screen.queryByLabelText("Modalità di esecuzione")).toBeNull();expect(screen.queryByRole("button",{name:"Salva modifiche"})).toBeNull();
  });
  it("resets unsaved policy when authenticated actor changes in the same tenant",()=>{
    const view=render(<WorkflowImpostazioni flowId="flow"/>);fireEvent.change(screen.getByLabelText("Modalità di esecuzione"),{target:{value:"automatic"}});
    fixture.actorId="actor-b";view.rerender(<WorkflowImpostazioni flowId="flow"/>);
    expect(screen.getByLabelText("Modalità di esecuzione")).toHaveValue("off");
    expect(fixture.queries.some(q=>q.queryKey[0]==="flow-settings"&&q.queryKey[3]==="actor-b")).toBe(true);
  });
});

it("resets unsaved settings on view-as and role change",()=>{
 const view=render(<WorkflowImpostazioni flowId="flow"/>);fireEvent.change(screen.getByLabelText("Modalità di esecuzione"),{target:{value:"automatic"}});
 fixture.viewAs="different-actor";view.rerender(<WorkflowImpostazioni flowId="flow"/>);expect(screen.getByLabelText("Modalità di esecuzione")).toHaveValue("off");
 fireEvent.change(screen.getByLabelText("Modalità di esecuzione"),{target:{value:"automatic"}});fixture.role="staff";view.rerender(<WorkflowImpostazioni flowId="flow"/>);expect(screen.getByLabelText("Modalità di esecuzione")).toHaveValue("off");
});
it("hides settings immediately when permission is revoked",()=>{
 const view=render(<WorkflowImpostazioni flowId="flow"/>);fixture.canView=false;view.rerender(<WorkflowImpostazioni flowId="flow"/>);
 expect(screen.queryByLabelText("Modalità di esecuzione")).toBeNull();expect(screen.getByRole("alert")).toHaveTextContent("autorizzazioni correnti");
});
it("preserves unsaved form across a transient settings revalidation",()=>{
 const view=render(<WorkflowImpostazioni flowId="flow"/>);fireEvent.change(screen.getByLabelText("Modalità di esecuzione"),{target:{value:"automatic"}});
 fixture.fetching=true;view.rerender(<WorkflowImpostazioni flowId="flow"/>);expect(screen.queryByLabelText("Modalità di esecuzione")).toBeNull();
 fixture.fetching=false;view.rerender(<WorkflowImpostazioni flowId="flow"/>);expect(screen.getByLabelText("Modalità di esecuzione")).toHaveValue("automatic");
});

it("rejects a late save callback from the previous view-as authority",async()=>{
 const view=render(<WorkflowImpostazioni flowId="flow"/>);const oldSave=fixture.mutations.at(-1).mutationFn;
 fixture.viewAs="different-user";view.rerender(<WorkflowImpostazioni flowId="flow"/>);
 await expect(oldSave()).rejects.toThrow("Autorizzazione corrente non verificata");expect(fixture.calls).toHaveLength(0);
});
it("rejects saving cached settings while a revalidation is running",async()=>{
 const view=render(<WorkflowImpostazioni flowId="flow"/>);fixture.fetching=true;view.rerender(<WorkflowImpostazioni flowId="flow"/>);
 await expect(fixture.mutations.at(-1).mutationFn()).rejects.toThrow("Autorizzazione corrente non verificata");expect(fixture.calls).toHaveLength(0);
});

it("keeps view-as settings readable but blocks edits and save callbacks",async()=>{
 fixture.viewAs="different-user";render(<WorkflowImpostazioni flowId="flow"/>);
 expect(screen.getByLabelText("Modalità di esecuzione")).toHaveValue("off");expect(screen.getByLabelText("Modalità di esecuzione")).toBeDisabled();
 expect(screen.getByRole("status")).toHaveTextContent("Consultazione soltanto");
 await expect(fixture.mutations.at(-1).mutationFn()).rejects.toThrow("Autorizzazione corrente non verificata");expect(fixture.calls).toHaveLength(0);
});

it("explains saved trigger, action and confirmation separately from draft status",()=>{
 fixture.settings.config_json.operations_policy={schema_version:1,mode:"approval",channel:"whatsapp_meta",allowed_actions:["crea_task"]};
 render(<WorkflowImpostazioni flowId="flow"/>);const summary=within(screen.getByRole("region",{name:"Riepilogo automazione salvata"}));
 expect(summary.getByText("Quando parte")).toBeVisible();expect(summary.getByText("Nuovo contatto creato")).toBeVisible();expect(summary.getByText("Crea attività")).toBeVisible();
 expect(summary.getByText("Bozza")).toBeVisible();expect(summary.getByText("La bozza non parte automaticamente.")).toBeVisible();
 expect(summary.getByText("Ogni azione consentita richiede un amministratore autorizzato.")).toBeVisible();
});
it("identifies a configured action that the saved policy does not allow",()=>{
 render(<WorkflowImpostazioni flowId="flow"/>);const summary=within(screen.getByRole("region",{name:"Riepilogo automazione salvata"}));
 expect(summary.getByText("· non consentita")).toBeVisible();expect(summary.getByText("Disattivato: nessun avvio operativo.")).toBeVisible();
});
it.each(["error","fetching"])("does not expose cached graph names during %s",state=>{
 const view=render(<WorkflowImpostazioni flowId="flow"/>);if(state==="error")fixture.graphError=true;else fixture.graphFetching=true;view.rerender(<WorkflowImpostazioni flowId="flow"/>);
 const summary=within(screen.getByRole("region",{name:"Riepilogo automazione salvata"}));expect(summary.queryByText("Nuovo contatto creato")).toBeNull();expect(summary.queryByText("Crea attività")).toBeNull();
 expect(summary.queryByText("Nessun evento di avvio configurato")).toBeNull();
});
it("keeps advanced sections collapsed and the saved summary unchanged by unsaved mode edits",()=>{
 render(<WorkflowImpostazioni flowId="flow"/>);expect(document.querySelectorAll("details")).toHaveLength(3);expect(document.querySelectorAll("details[open]")).toHaveLength(0);
 fireEvent.change(screen.getByLabelText("Modalità di esecuzione"),{target:{value:"automatic"}});
 const summary=within(screen.getByRole("region",{name:"Riepilogo automazione salvata"}));expect(summary.getByText("Disattivato: nessun avvio operativo.")).toBeVisible();expect(summary.getByText(/Modifiche da salvare/)).toBeVisible();
});
it("queries the actual graph using company, flow, header and signal",async()=>{
 render(<WorkflowImpostazioni flowId="flow"/>);const query=fixture.queries.find(q=>q.queryKey[0]==="flow-settings-summary");const signal=new AbortController().signal;
 const rows=await query.queryFn({signal});expect(rows).toHaveLength(2);expect(fixture.calls).toContainEqual(["automation_nodes","company_id","company-a"]);expect(fixture.calls).toContainEqual(["automation_nodes","flow_id","flow"]);expect(fixture.calls).toContainEqual(["automation_nodes","header","x-azienda-scheda","company-a"]);expect(fixture.calls).toContainEqual(["automation_nodes","signal",signal]);
});
it("rejects a truncated or malformed graph rather than inventing a summary",async()=>{
 render(<WorkflowImpostazioni flowId="flow"/>);const query=fixture.queries.find(q=>q.queryKey[0]==="flow-settings-summary");fixture.nodes=Array.from({length:201},(_,i)=>({id:String(i),node_type:"action",config_json:{}}));
 await expect(query.queryFn({signal:new AbortController().signal})).rejects.toThrow("Passaggi non verificabili");fixture.nodes=[{id:"x",node_type:"action",config_json:null}];await expect(query.queryFn({signal:new AbortController().signal})).rejects.toThrow("Passaggi non verificabili");
});

it("describes the explicit manual trigger from its actual saved event",()=>{
 fixture.nodes=[{id:"manual",node_type:"trigger",config_json:{item_id:"manuale",trigger_event:"manual_run"}}];render(<WorkflowImpostazioni flowId="flow"/>);
 const summary=within(screen.getByRole("region",{name:"Riepilogo automazione salvata"}));expect(summary.getByText("Avvio manuale")).toBeVisible();expect(summary.getByText("Nessuna azione configurata")).toBeVisible();
});

it("shows effective literal task titles with executor precedence and explicit unresolved text",()=>{
 fixture.nodes=[
 {id:"a",node_type:"action",config_json:{item_id:"crea_task",task_title:"Titolo effettivo",titolo:"Alias ignorato"}},
 {id:"b",node_type:"action",config_json:{action_type:"create_task",task_title:"",titolo:"Titolo di riserva"}},
 {id:"c",node_type:"action",config_json:{item_id:"crea_task"}},
 {id:"d",node_type:"action",config_json:{item_id:"crea_task",task_title:"Cliente {{nome}}"}},
 {id:"e",node_type:"action",config_json:{item_id:"crea_task",task_title:12,titolo:"Non inventare riserva"}},
 ];render(<WorkflowImpostazioni flowId="flow"/>);const summary=within(screen.getByRole("region",{name:"Riepilogo automazione salvata"}));
 for(const title of ["Titolo effettivo","Titolo di riserva","Attività automatica","Titolo con variabili · da verificare nel passo","Testo da definire nel passo"])expect(summary.getByText(title)).toBeVisible();
 expect(summary.queryByText("Alias ignorato")).toBeNull();expect(summary.queryByText("Cliente {{nome}}")).toBeNull();expect(summary.queryByText("Non inventare riserva")).toBeNull();
});
it("deduplicates identical trigger labels while preserving their first appearance",()=>{
 fixture.nodes=[{id:"a",node_type:"trigger",config_json:{item_id:"contatto_creato"}},{id:"b",node_type:"trigger",config_json:{item_id:"manuale",trigger_event:"manual_run"}},{id:"c",node_type:"trigger",config_json:{item_id:"contatto_creato"}}];
 render(<WorkflowImpostazioni flowId="flow"/>);const summary=within(screen.getByRole("region",{name:"Riepilogo automazione salvata"}));expect(summary.getAllByText("Nuovo contatto creato")).toHaveLength(1);
 expect(summary.getByText("Nuovo contatto creato").compareDocumentPosition(summary.getByText("Avvio manuale")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("does not label an allowed multi-level action as forbidden when describing its saved policy",()=>{
 fixture.settings={...settings(),status:"published",config_json:{operations_policy:{schema_version:1,mode:"approval",channel:"whatsapp_meta",allowed_actions:["crea_task"],approval_levels:[{label:"Ufficio",approver_id:"d2000000-0000-4000-a000-000000000010"},{label:"Finale",approver_id:"d2000000-0000-4000-a000-000000001910"}]}}};
 render(<WorkflowImpostazioni flowId="flow"/>);const summary=within(screen.getByRole("region",{name:"Riepilogo automazione salvata"}));expect(summary.queryByText(/non consentita/)).toBeNull();expect(summary.getByText("Servono 2 conferme in ordine. L’azione parte dopo l’ultima.")).toBeVisible();
});
