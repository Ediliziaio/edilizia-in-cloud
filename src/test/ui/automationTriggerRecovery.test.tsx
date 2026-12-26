/**
 * L'editor con il suo salvataggio vero: di finto ci sono solo il disegno di React Flow e la rete.
 * Ciò che si controlla è quello che arriva a `save_automation_graph`, cioè quello che resta.
 */
import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AutomationNode, AutomationConnection } from "@/types/automationBuilder";

const db = vi.hoisted(() => ({ auth: {} as any, nodes: [] as any[], connections: [] as any[], salvati: [] as any[], create: [] as any[], tolte: [] as string[], rifiuta: false }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: false, actionPolicy: null as null }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => db.auth }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    const esito = () => ({ count: 0, error: null as null, data: table === "automation_nodes" ? db.nodes : table === "automation_connections" ? db.connections
      : table === "automation_flows" ? { id: "flow", company_id: "company", status: "draft", name: "QA", version: 1, updated_at: "2026-12-25T10:00:00Z" } : [] });
    const chain: any = new Proxy({}, { get: (_, m) => m === "then" ? (ok: any, no: any) => Promise.resolve(esito()).then(ok, no)
      : m === "insert" ? (riga: any) => { db.create.push(riga); return chain; } : m === "single" || m === "maybeSingle" ? async () => esito() : () => chain });
    return chain;
  },
  rpc: async (nome: string, dati: any) => {
    if (nome === "automazione_elimina_definitivamente") { db.tolte.push(dati.p_flow_id); return { data: null as null, error: null as null }; }
    if (nome !== "save_automation_graph") throw new Error(`Chiamata non prevista: ${nome}`);
    if (db.rifiuta) return { data: null as null, error: { message: "Passo rifiutato" } };
    db.salvati.push(structuredClone(dati));
    db.nodes = dati.p_nodes.map((n: any) => ({ ...n, flow_id: "flow", company_id: "company", created_at: "", updated_at: "" }));
    db.connections = dati.p_connections.map((c: any) => ({ ...c, flow_id: "flow", company_id: "company", created_at: "" }));
    return { data: { updated_at: "2026-12-25T10:01:00Z", version: 1 }, error: null as null };
  },
} }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/flow-builder/FlowBuilderHeader", () => ({ FlowBuilderHeader: (p: any) => <>
  <button onClick={p.onSave}>Salva</button><button onClick={p.onUndo}>Annulla</button><button onClick={() => p.onUpdateName("Benvenuto")}>Rinomina</button><button onClick={p.onBack}>Esci</button><output data-testid="da-salvare">{String(p.hasUnsavedChanges)}</output></> }));
vi.mock("@/components/flow-builder/FlowBuilderSidebar", () => ({ FlowBuilderSidebar: (): null => null }));
vi.mock("@/components/flow-builder/TestFlowDialog", () => ({ TestFlowDialog: (): null => null }));
vi.mock("@/components/flow-builder/NodeMeasureFix", () => ({ NodeMeasureFix: (): null => null }));
vi.mock("@/components/flow-builder/FlowAutoLayout", () => ({ FlowAutoLayout: (): null => null }));
vi.mock("@/components/flow-builder/WorkflowRightPanel", () => ({ WorkflowRightPanel: (p: any) => p.mode === "config"
  ? <><button onClick={() => p.onDelete(p.selectedNode.id)}>Elimina dal pannello</button><button onClick={() => p.onAddAfter(p.selectedNode.id)}>Passo dopo</button></>
  : <button onClick={() => p.onSelectItem(p.catalogContext === "trigger"
    ? { id: "contatto_creato", label: "Nuovo contatto", kind: "trigger" } : { id: "rimuovi_tag", label: "Rimuovi tag", kind: "action" })}>Scegli dall'elenco</button> }));
vi.mock("@xyflow/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@xyflow/react")>();
  return { ...actual, Background: (): null => null, Controls: (): null => null, MiniMap: (): null => null, Panel: ({ children }: any) => <div>{children}</div>,
    ReactFlow: (p: any) => <div>
      {p.nodes.map((n: any) => <div key={n.id}>
        <button onClick={(e) => p.onNodeClick(e, n)}>{n.data.isEmpty ? "Partenza vuota" : n.id}</button>
        {n.data.onAddTrigger && <button onClick={() => n.data.onAddTrigger()}>{`Altra partenza accanto a ${n.id}`}</button>}
        <button onClick={() => void p.onBeforeDelete({ nodes: [n], edges: [] })}>{`Canc ${n.id}`}</button>
        <button onClick={(e) => p.onNodeDragStop(e, n, [n])}>{`Lascia ${n.id}`}</button>
      </div>)}
      {p.edges.map((e: any) => <button key={e.id} onClick={() => e.data.onAddStep(e.id)}>{`+ ${e.source}-${e.target}`}</button>)}
      <output data-testid="archi">{JSON.stringify(p.edges.map((e: any) => [e.source, e.target, e.label ?? null]))}</output>{p.children}
    </div> };
});
import { FlowBuilderPage } from "@/components/flow-builder/FlowBuilderPage";

// Il primo disegno carica tutto l'editor: su una macchina carica supera il secondo predefinito.
configure({ asyncUtilTimeout: 15000 });

const node = (id: string, tipo: AutomationNode["node_type"], item: string, config: Record<string, unknown> = {}): AutomationNode => ({ id, node_type: tipo, config_json: { item_id: item, ...config }, label: id, flow_id: "flow", company_id: "company", position_x: 300, position_y: tipo === "trigger" ? 80 : 300, created_at: "", updated_at: "" });
const conn = (da: string, a: string, label: string | null = null): AutomationConnection => ({ id: `${da}-${a}`, from_node_id: da, to_node_id: a, flow_id: "flow", company_id: "company", label, created_at: "" });
const decisione = () => node("decisione", "condition", "condition_se", { condizioni: [{ campo: "email", operatore: "contiene", valore: "@" }] });
function flusso(nodes = [node("trigger", "trigger", "contatto_creato"), node("azione", "action", "aggiungi_tag")], connections = [conn("trigger", "azione")]) {
  db.nodes = nodes; db.connections = connections;
}
const app = (client: QueryClient) => <QueryClientProvider client={client}><MemoryRouter initialEntries={["/azienda/marketing/automazioni/flow"]}><Routes><Route path="/azienda/marketing/automazioni/:id" element={<FlowBuilderPage />} /></Routes></MemoryRouter></QueryClientProvider>;
const cliente = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const mount = () => render(app(cliente()));
const premi = async (nome: string) => fireEvent.click(await screen.findByRole("button", { name: nome }));
const archi = () => JSON.parse(screen.getByTestId("archi").textContent!) as [string, string, string | null][];
async function salva() {
  const prima = db.salvati.length;
  await premi("Salva");
  await waitFor(() => expect(db.salvati).toHaveLength(prima + 1));
  const s = db.salvati[prima];
  return { nodes: s.p_nodes as any[], archi: (s.p_connections as any[]).map((c) => [c.from_node_id, c.to_node_id, c.label]) };
}
beforeEach(() => { db.auth = { effectiveCompany: { id: "company" }, user: { id: "user" } }; db.salvati = []; db.create = []; db.tolte = []; db.rifiuta = false; flusso(); });
afterEach(cleanup);

describe("editor delle automazioni: ciò che resta dopo ogni gesto", () => {
  it("tolta e rimessa la partenza, dopo salva e riapri il passo è ancora collegato", async () => {
    const vista = mount();
    await premi("trigger"); await premi("Elimina dal pannello");
    await premi("Partenza vuota"); await premi("Scegli dall'elenco");
    const s = await salva();
    const nuova = s.nodes.find((n) => n.node_type === "trigger");
    expect(s.nodes).toHaveLength(2);
    expect(s.archi).toEqual([[nuova.id, "azione", null]]);
    vista.unmount(); mount();
    expect(await screen.findByRole("button", { name: nuova.id })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Partenza vuota" })).not.toBeInTheDocument();
    expect(archi()).toContainEqual([nuova.id, "azione", null]);
  });
  it("Canc sulla partenza fa tornare quella da scegliere", async () => {
    mount(); await premi("Canc trigger");
    expect(await screen.findByRole("button", { name: "Partenza vuota" })).toBeInTheDocument();
    expect(archi()).toContainEqual(["placeholder-trigger", "azione", null]);
  });
  it("tolta una di due partenze, l'altra resta", async () => {
    flusso([node("trigger", "trigger", "contatto_creato"), node("secondo", "trigger", "tag_aggiunto"), node("azione", "action", "aggiungi_tag")], [conn("trigger", "azione"), conn("secondo", "azione")]);
    mount(); await premi("Canc trigger");
    await waitFor(() => expect(screen.queryByRole("button", { name: "trigger" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Partenza vuota" })).not.toBeInTheDocument();
    expect((await salva()).archi).toEqual([["secondo", "azione", null]]);
  });
  it("tolto un passo in mezzo, quello dopo resta sulla stessa strada", async () => {
    flusso([node("trigger", "trigger", "contatto_creato"), decisione(), node("azione", "action", "aggiungi_tag"), node("successivo", "action", "rimuovi_tag")],
      [conn("trigger", "decisione"), conn("decisione", "azione", "Sì"), conn("azione", "successivo")]);
    mount(); await premi("azione"); await premi("Elimina dal pannello");
    expect((await salva()).archi).toEqual([["trigger", "decisione", null], ["decisione", "successivo", "Sì"]]);
  });
  it("tolta una condizione, le strade Sì e No non diventano mai due azioni che partono insieme", async () => {
    flusso([node("trigger", "trigger", "contatto_creato"), decisione(), node("si", "action", "aggiungi_tag"), node("no", "action", "rimuovi_tag")],
      [conn("trigger", "decisione"), conn("decisione", "si", "Sì"), conn("decisione", "no", "No")]);
    mount(); await premi("decisione"); await premi("Elimina dal pannello");
    expect((await salva()).archi).toEqual([]);
  });
  it("una seconda partenza arriva allo stesso passo della prima", async () => {
    mount(); await premi("Altra partenza accanto a trigger"); await premi("Scegli dall'elenco");
    const s = await salva();
    const nuova = s.nodes.find((n) => n.node_type === "trigger" && n.id !== "trigger");
    expect(s.archi).toEqual([["trigger", "azione", null], [nuova.id, "azione", null]]);
  });
  it("un passo aggiunto fra partenza e azione si collega a tutte e due, e «Annulla» lo toglie", async () => {
    mount(); await premi("+ trigger-azione"); await premi("Scegli dall'elenco");
    const s = await salva();
    const nuovo = s.nodes.find((n) => n.config_json.item_id === "rimuovi_tag");
    expect(s.archi).toEqual([["trigger", nuovo.id, null], [nuovo.id, "azione", null]]);
    await premi("Annulla");
    expect((await salva()).archi).toEqual([["trigger", "azione", null]]);
  });
  it("«Passo dopo» si mette fra il passo e il seguente, senza aprire una seconda strada", async () => {
    flusso([node("trigger", "trigger", "contatto_creato"), node("azione", "action", "aggiungi_tag"), node("fondo", "action", "crea_task")], [conn("trigger", "azione"), conn("azione", "fondo")]);
    mount(); await premi("azione"); await premi("Passo dopo"); await premi("Scegli dall'elenco");
    const s = await salva();
    const nuovo = s.nodes.find((n) => n.config_json.item_id === "rimuovi_tag");
    expect(s.archi).toEqual([["trigger", "azione", null], ["azione", nuovo.id, null], [nuovo.id, "fondo", null]]);
  });
  it("finché l'azienda non è arrivata lo dice, e dopo il flusso si legge intero", async () => {
    const auth = db.auth; db.auth = {};
    const client = cliente(); const vista = render(app(client));
    expect(screen.getByText("Seleziona un'azienda")).toBeInTheDocument();
    db.auth = auth; vista.rerender(app(client));
    expect(await screen.findByRole("button", { name: "trigger" })).toBeInTheDocument();
    expect(archi()).toContainEqual(["trigger", "azione", null]);
    expect(screen.queryByRole("button", { name: "Partenza vuota" })).not.toBeInTheDocument();
  });
});

describe("un'automazione esistente aperta e salvata senza modifiche resta identica", () => {
  const VECCHIO = {
    // Forme trovate nei flussi già salvati: chiavi inglesi, campi che l'editor non conosce, etichette scritte a mano, uscite senza nome.
    nodes: [
      node("p1", "trigger", "contatto_creato", { itemId: "contatto_creato", nodeType: "trigger", trigger_filters: { logic: "AND", conditions: [{ field: "city", operator: "equals", value: "Verona" }] } }),
      node("p2", "trigger", "tag_aggiunto", { tag: "caldo" }),
      node("cond", "condition", "condition_se", { condizioni: [{ campo: "email", operatore: "contiene", valore: "@" }], logica: "AND" }),
      { ...node("mail", "action", "invia_email", { email_subject: "Ciao {{nome}}", email_body: "<p>Vecchio</p>", campo_sconosciuto: { a: [1, null, "x"] } }), label: null, position_x: 12.5, position_y: -40 },
      node("attesa", "delay", "attendi", { durata: 3, unita: "giorni" }),
      node("div", "split", "split_ab", { percentuali: "70,30" }),
      node("a", "action", "aggiungi_tag", { tag: "A" }), node("b", "action", "rimuovi_tag", { tag: "B" }),
      node("vecchia", "condition", "condition_multi", { condizioni: [] as unknown[] }), node("c", "action", "crea_task", { titolo: "Chiama" }), node("d", "action", "aggiungi_tag", {}),
      node("nota", "action", "note", { note_text: "Promemoria" }), node("staccato", "action", "crea_task"),
    ] as AutomationNode[],
    connections: [
      conn("p1", "cond"), conn("p2", "cond"), conn("cond", "mail", "Sì"), conn("cond", "attesa", "No"), conn("attesa", "div"),
      conn("div", "a", "A: 50%"), conn("div", "b", "B: 50%"), conn("mail", "vecchia"), conn("vecchia", "c"), conn("vecchia", "d"),
    ],
  };
  const tenuti = (g: { nodes: any[]; connections: any[] }) => ({
    nodes: g.nodes.map(({ id, node_type, position_x, position_y, config_json, label }) => ({ id, node_type, position_x, position_y, config_json, label })),
    connections: g.connections.map(({ id, from_node_id, to_node_id, label }) => ({ id, from_node_id, to_node_id, label })),
  });

  it("anche dopo aver aperto ogni passo e lasciato ogni riquadro dov'era", async () => {
    const atteso = structuredClone(tenuti(VECCHIO));
    flusso(structuredClone(VECCHIO.nodes), structuredClone(VECCHIO.connections));
    mount();
    for (const n of VECCHIO.nodes) { await premi(n.id); if (Number.isInteger(n.position_x)) await premi(`Lascia ${n.id}`); }
    expect(screen.getByTestId("da-salvare")).toHaveTextContent("false");
    await salva();
    expect({ nodes: db.salvati[0].p_nodes, connections: db.salvati[0].p_connections }).toEqual(atteso);
  });
});

describe("un'automazione nuova nasce solo col primo salvataggio", () => {
  const Dove = () => { const vai = useNavigate(); return <><output data-testid="dove">{useLocation().pathname}</output><button onClick={() => vai(-1)}>Indietro</button></>; };
  const apriNuova = () => render(<QueryClientProvider client={cliente()}><MemoryRouter initialEntries={["/azienda/marketing/automazioni", "/azienda/marketing/automazioni/nuova"]}><Dove /><Routes>
    <Route path="/azienda/marketing/automazioni" element={<p>Elenco</p>} />
    <Route path="/azienda/marketing/automazioni/nuova" element={<FlowBuilderPage />} />
    <Route path="/azienda/marketing/automazioni/:id" element={<FlowBuilderPage />} />
  </Routes></MemoryRouter></QueryClientProvider>);
  const dove = () => screen.getByTestId("dove").textContent;
  beforeEach(() => flusso([], []));

  it("aperta e lasciata non scrive niente, nemmeno dopo aver scelto la partenza", async () => {
    const vista = apriNuova();
    await screen.findByRole("button", { name: "Partenza vuota" });
    await premi("Esci");
    expect(await screen.findByText("Elenco")).toBeInTheDocument();
    vista.unmount(); apriNuova();
    await premi("Scegli dall'elenco");
    expect(screen.getByTestId("da-salvare")).toHaveTextContent("true");
    expect([db.create, db.salvati, db.tolte]).toEqual([[], [], []]);
  });
  it("il primo «Salva» la crea col nome scelto e coi passi, e l'editor resta aperto con la sua storia", async () => {
    apriNuova();
    await premi("Scegli dall'elenco"); await premi("Rinomina");
    const s = await salva();
    expect(db.create).toHaveLength(1);
    const id = db.create[0].id;
    expect(db.create[0]).toMatchObject({ name: "Benvenuto", company_id: "company", created_by: "user" });
    expect(db.salvati[0].p_flow_id).toBe(id);
    await waitFor(() => expect(dove()).toBe(`/azienda/marketing/automazioni/${id}`));
    expect(await screen.findByRole("button", { name: s.nodes[0].id })).toBeInTheDocument();
    await premi("Annulla");
    expect(await screen.findByRole("button", { name: "Partenza vuota" })).toBeInTheDocument();
    expect((await salva()).nodes).toEqual([]);
    expect(db.create).toHaveLength(1);
    await premi("Indietro");
    expect(await screen.findByText("Elenco")).toBeInTheDocument();
  });
  it("se i passi non entrano la riga vuota si toglie e il disegno resta da salvare", async () => {
    apriNuova(); await premi("Scegli dall'elenco");
    db.rifiuta = true; await premi("Salva");
    await waitFor(() => expect(db.tolte).toEqual([db.create[0].id]));
    expect(dove()).toBe("/azienda/marketing/automazioni/nuova");
    expect(screen.getByTestId("da-salvare")).toHaveTextContent("true");
    db.rifiuta = false; await salva();
    expect(db.create.map((r) => r.id)).toEqual([db.create[0].id, db.create[0].id]);
    await waitFor(() => expect(dove()).toBe(`/azienda/marketing/automazioni/${db.create[0].id}`));
  });
});
