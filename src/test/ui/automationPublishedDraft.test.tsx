import React from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAutomationBuilder } from "@/hooks/useAutomationBuilder";

const db = vi.hoisted(() => ({
  flow: { id:"flow",company_id:"company",status:"published",version:1,updated_at:"v1",draft_graph:null as any },
  nodes: [
    {id:"t",node_type:"trigger",config_json:{trigger_type:"contatto_creato"}},
    {id:"a",node_type:"action",config_json:{action_type:"invia_email",oggetto:"A",corpo:"Test",destinatario:"{{contatto.email}}"}},
  ],
  edges: [{id:"e",from_node_id:"t",to_node_id:"a"}],
  rpc: vi.fn(),
}));
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({effectiveCompany:{id:"company"},user:{id:"user"}})}));
vi.mock("@/integrations/supabase/client",()=>({supabase:{
  rpc: db.rpc,
  from(table: string) {
    const chain: any = {};
    for (const method of ["select","eq","order"]) chain[method] = () => chain;
    chain.update = (patch: any) => {
      expect(table).toBe("automation_flows");
      expect(Object.keys(patch)).toEqual(["draft_graph"]);
      db.flow = {...db.flow,...patch,updated_at:"v2"};
      return chain;
    };
    chain.single = chain.maybeSingle = async () => ({data:db.flow,error:null as null});
    chain.then = (resolve: any) => resolve({data:table==="automation_nodes"?db.nodes:db.edges,error:null as null});
    return chain;
  },
}}));
afterEach(cleanup);
function Wrapper({children}:{children:React.ReactNode}) {
  const [client]=React.useState(()=>new QueryClient({defaultOptions:{queries:{retry:false}}}));
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
it("salva senza toccare la versione attiva, riapre la bozza e pubblica con la revisione salvata", async () => {
  const editor = renderHook(()=>useAutomationBuilder("flow"),{wrapper: Wrapper});
  await waitFor(()=>expect(editor.result.current.letto).toBe(true));
  const graph = structuredClone({nodes:editor.result.current.nodes,connections:editor.result.current.connections});
  graph.nodes[1].config_json.oggetto="B";
  act(()=>editor.result.current.applica(graph));
  await act(async()=>{expect(await editor.result.current.saveImmediate()).toBe(true);});
  expect(db.rpc).not.toHaveBeenCalled();
  expect(db.nodes[1].config_json.oggetto).toBe("A");
  editor.unmount();
  const {result}=renderHook(()=>useAutomationBuilder("flow"),{wrapper: Wrapper});
  await waitFor(()=>expect(result.current.nodes[1]?.config_json.oggetto).toBe("B"));
  expect(result.current.validateForPublish()).toEqual([]);
  db.rpc.mockResolvedValueOnce({data:{...db.flow,version:2,updated_at:"v3",draft_graph:null},error:null as null});
  await act(async()=>{await result.current.togglePublish(true);});
  expect(db.rpc).toHaveBeenCalledWith("publish_automation_draft",{
    p_flow_id:"flow",p_company_id:"company",p_expected_updated_at:"v2",
  });
  await waitFor(()=>expect(result.current.flow?.version).toBe(2));
  expect(result.current.nodes[1].config_json.oggetto).toBe("B");
});

it("scarta solo la bozza conservando la versione attiva", async () => {
  const copia = structuredClone(db.nodes);
  copia[1].config_json.oggetto = "C";
  db.flow = {...db.flow, draft_graph:{nodes:copia,connections:db.edges}};
  const {result}=renderHook(()=>useAutomationBuilder("flow"),{wrapper: Wrapper});
  await waitFor(()=>expect(result.current.nodes[1]?.config_json.oggetto).toBe("C"));
  await act(async()=>{ await result.current.scartaBozza.mutateAsync(); });
  await waitFor(()=>expect(result.current.nodes[1]?.config_json.oggetto).toBe("A"));
  expect(db.flow.draft_graph).toBeNull();
  expect(db.flow.status).toBe("published");
  expect(result.current.canUndo).toBe(false);
});
