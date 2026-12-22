import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import UnifiedTasks from "@/pages/azienda/UnifiedTasks";
const data = vi.hoisted(() => ({ admin:true, office:false, writes: [] as unknown[], readOnly:false, filters: {} as Record<string,string>, reads: [] as string[], companyId: "tenant-a", count: 125, denyLink: false, holdLink: null as null | Promise<unknown> }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: data.companyId }, user: { id: "user-a" }, role: "company_admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isAdmin: data.admin, canViewTeamTasks: true, solaLettura: data.readOnly, permissionsLoading: false }) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/useTaskStatuses", () => ({ useTaskStatuses: () => ({ statuses: [{ value: "da_fare", label: "Da fare", stage: "todo", order: 0 }], saveStatuses: vi.fn(), resetStatuses: vi.fn() }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string, args?: Record<string, unknown>) => s.replace(/\{([^}]+)\}/g, (_, key) => String(args?.[key] ?? key)), dateFnsCampo: (): undefined => undefined }));
vi.mock("@/lib/orders/archivedOrderScope", () => ({ loadArchivedOrderIds: async (): Promise<unknown[]> => [], excludeArchivedOrders: (q: unknown) => q }));
vi.mock("@/lib/taskActivityLog", () => ({ logTaskActivity: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
 rpc: async (_name: string, args: any) => {
  if (_name === "attivita_posta") return {data: [] as unknown[], error:null as null};
  data.filters = args.p_filters; data.reads.push("rpc-page");
  const all = Array.from({length: data.count}, (_, i) => `task-${i}`);
  const filtered = args.p_filters.search ? all.filter(id => `Lavoro ${id.slice(5)}`.toLowerCase().includes(args.p_filters.search.toLowerCase())) : all;
  return { data: { ids: filtered.slice(args.p_offset,args.p_offset+args.p_limit),total:data.count,filtered_total:filtered.length,
   stats:{active:data.count,inReview:0,expiring:0,overdue:0,completedThisWeek:0},statuses:["da_fare"],assignees:[] as unknown[] },error:null as Error | null };
 },
 from: (table: string) => {
  data.reads.push(table); const q: Record<string, unknown> = {}; let ids: string[]=[];
  for(const name of ["select","eq","order"])q[name]=()=>q;
  q.update=(patch: unknown) => {
    data.writes.push(patch);
    for(const method of ["eq","is"]) q[method]=(...args: unknown[])=>{ data.writes.push([method,...args]); return q; };
    return q;
  };
  q.single=async () => ({data:{id:"task-0"},error:null as null});
  q.in=(_key: string, values: string[])=>{ids=values;return q};
  q.then=(resolve: (v:unknown)=>void)=> { if(table === "tasks" && ids.length === 1 && data.denyLink) return resolve({ data: null, error: new Error("revoked") }); if(table === "tasks" && ids.length === 1 && data.holdLink) return data.holdLink.then(resolve); return resolve({data:table==="tasks"?ids.map(id=>({id,company_id:data.companyId,ufficio_id:data.office?"office":null,updated_at:"v1",title:`Lavoro ${id.slice(5)}`,status:"da_fare",priority:"normale",assigned_to:"user-a",created_by:null as string | null,due_date:null as string | null})):[],error:null}); };
  return q;
 }
} }));
vi.mock("@/components/attivita/SortableTaskRow", () => ({ SortableTaskRow: ({ task, onSelect, onToggleSelect, isSelected, dragDisabled, azioni }: any) => <tr><td>{task.id==="task-0" && azioni?.onAssign && <button onClick={()=>azioni.onAssign("user-b")}>Riassegna</button>}<button onClick={onSelect}>{task.title}</button><input aria-label={`Seleziona ${task.title}`} type="checkbox" checked={isSelected} onChange={onToggleSelect} /><span data-testid="drag-state">{dragDisabled ? "disabled" : "enabled"}</span></td></tr> }));
vi.mock("@/components/attivita/TaskDetailPanel", () => ({ TaskDetailPanel: ({ task, onClose }: any) => task ? <div data-testid="task-detail">{task.title}<button onClick={onClose}>Chiudi scheda</button></div> : null }));
vi.mock("@/components/attivita/MyDayView", () => ({ MyDayView: () => <div>Giornata personale</div> }));
vi.mock("@/components/attivita/TaskQuickAdd", () => ({ TaskQuickAdd: (): null => null }));
vi.mock("@/components/attivita/VistiSalvate", () => ({ VistiSalvate: (): null => null }));
vi.mock("@/components/campo/DaApprovareCantieri", () => ({ DaApprovareCantieri: (): null => null }));
vi.mock("@/components/tasks/TaskDialog", () => ({ TaskDialog: (): null => null }));
vi.mock("@/components/tasks/TaskStatusSettingsDialog", () => ({ TaskStatusSettingsDialog: (): null => null }));
vi.mock("@/components/tasks/BulkActionsBar", () => ({ BulkActionsBar: ({ selectedIds }: any) => <p data-testid="selection-count">{selectedIds.size}</p> }));
afterEach(cleanup); beforeEach(() => { data.admin = true; data.writes = []; data.office = false; data.readOnly = false; data.reads = []; data.companyId = "tenant-a"; data.count = 125; data.denyLink = false; data.holdLink = null; });
function mount(initialTab: "all" | "myday" = "all", url = "/azienda/attivita", withTeam=false) {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 const result = render(<MemoryRouter initialEntries={[url]}><QueryClientProvider client={client}><UnifiedTasks initialTab={initialTab} embedded teamView={withTeam?<div>Pianificazione della squadra</div>:undefined} /></QueryClientProvider></MemoryRouter>);
 return {...result, client};
}
describe("Regia Attività: navigazione veloce senza perdere dati", () => {
 it("non scarica il dataset team quando si apre solo la giornata personale", async () => {
  mount("myday"); expect(screen.getByText("Giornata personale")).toBeInTheDocument();
  await new Promise(resolve => setTimeout(resolve, 20)); expect(data.reads).not.toContain("tasks");
 });
 it("non propone un’esportazione vuota prima di caricare l’elenco", async () => {
  const originalPointer = window.PointerEvent;
  window.PointerEvent = MouseEvent as typeof PointerEvent;
  try {
   mount("myday");
   fireEvent.pointerDown(screen.getByRole("button", { name: "Altre azioni" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
   const exportItem = await screen.findByRole("menuitem", { name: "Esporta questa pagina in CSV (Excel)" });
   expect(exportItem).toHaveAttribute("data-disabled");
   expect(data.reads).not.toContain("tasks");
  } finally { window.PointerEvent = originalPointer; }
 });
 it("offline prima della prima lettura non dichiara elenco vuoto né abilita il CSV", async () => {
  const originalPointer = window.PointerEvent; window.PointerEvent = MouseEvent as typeof PointerEvent;
  onlineManager.setOnline(false);
  try {
   mount("all");
   expect(screen.queryByText("Nessuna attività")).not.toBeInTheDocument();
   fireEvent.pointerDown(screen.getByRole("button", { name: "Altre azioni" }), { button: 0, ctrlKey: false, pointerType: "mouse" });
   expect(await screen.findByRole("menuitem", { name: "Esporta questa pagina in CSV (Excel)" })).toHaveAttribute("data-disabled");
   expect(data.reads).not.toContain("tasks");
  } finally { cleanup(); onlineManager.setOnline(true); window.PointerEvent = originalPointer; }
 });
 it("apre un collegamento autorizzato anche dalla giornata personale", async () => {
  mount("myday", "/azienda/attivita?attivita=task-124");
  expect(await screen.findByTestId("task-detail")).toHaveTextContent("Lavoro 124");
 });
 it("limita le righe montate, naviga e azzera la pagina dopo una ricerca", async () => {
  mount(); await screen.findByRole("button", { name: "Lavoro 0" });
  expect(screen.queryByRole("button", { name: "Lavoro 50" })).not.toBeInTheDocument();
  expect(screen.getAllByTestId("drag-state")).toHaveLength(50);
  expect(screen.getAllByTestId("drag-state").every(el => el.textContent === "disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Successive" }));
  expect(await screen.findByRole("button", { name: "Lavoro 50" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Lavoro 0" })).not.toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText(/Cerca/), { target: { value: "Lavoro 124" } });
  await screen.findByRole("button", { name: "Lavoro 124" }, { timeout: 5000 });
  await waitFor(() => expect(screen.getAllByTestId("drag-state")).toHaveLength(1));
  expect(screen.queryByRole("button", { name: "Precedenti" })).toBeNull();
 });
 it("con 50.000 attività richiede una sola pagina server e monta solo 50 righe", async () => {
  data.count = 50_000; mount();
  await screen.findByRole("button", { name: "Lavoro 0" }, { timeout: 5000 });
  expect(screen.getAllByTestId("drag-state")).toHaveLength(50);
  expect(data.reads.filter(table => table === "tasks")).toHaveLength(1);
  expect(data.reads.filter(table => table === "rpc-page")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Lavoro 49999" })).not.toBeInTheDocument();
 });
 it("seleziona soltanto la pagina corrente, conserva la selezione tornando indietro", async () => {
  mount(); await screen.findByRole("button", { name: "Lavoro 0" });
  fireEvent.click(screen.getByRole("checkbox", { name: "Seleziona attività della pagina" }));
  expect(screen.getByTestId("selection-count")).toHaveTextContent("50");
  fireEvent.click(screen.getByRole("button", { name: "Successive" }));
  await screen.findByRole("button", { name: "Lavoro 50" });
  expect(screen.getByRole("checkbox", { name: "Seleziona attività della pagina" })).not.toBeChecked();
  fireEvent.click(screen.getByRole("button", { name: "Precedenti" }));
  await screen.findByRole("button", { name: "Lavoro 0" });
  expect(screen.getByRole("checkbox", { name: "Seleziona attività della pagina" })).toBeChecked();
 });
 it("nasconde il dettaglio in cache durante nuova verifica e dopo revoca del collegamento", async () => {
  const {client} = mount("all", "/azienda/attivita?attivita=task-0");
  expect(await screen.findByTestId("task-detail")).toHaveTextContent("Lavoro 0");
  let finish!: (value:unknown)=>void;
  data.holdLink = new Promise(resolve=>{finish=resolve});
  let refetch!: Promise<unknown>;
  act(()=>{ refetch = client.refetchQueries({queryKey:["tasks","unified-link"]}); });
  await waitFor(()=>expect(screen.queryByTestId("task-detail")).not.toBeInTheDocument());
  await act(async()=>{ finish({data:null,error:new Error("revoked")}); await refetch; });
  expect(screen.queryByTestId("task-detail")).not.toBeInTheDocument();
  data.holdLink = null; data.denyLink = true;
  await act(async()=>{await client.refetchQueries({queryKey:["tasks","unified-link"]})});
  expect(screen.queryByTestId("task-detail")).not.toBeInTheDocument();
 });

});

it("in sola lettura non offre azioni multiple in Regia", async () => {
 data.readOnly = true;
 mount();
 await screen.findByRole("button", { name: "Lavoro 0" });
 expect(screen.getByRole("checkbox", { name: "Seleziona attività della pagina" })).toBeDisabled();
 expect(screen.queryByTestId("selection-count")).toBeNull();
});

it("Agenda applica il periodo del link sul server e azzera anche le date", async () => {
 mount("all", "/azienda/attivita?vista=agenda&dal=2026-11-02&al=2026-11-20");
 await waitFor(() => expect(data.filters).toMatchObject({fromDay:"2026-11-02",toDay:"2026-11-20"}));
 fireEvent.change(screen.getByLabelText("Dal"), {target:{value:"2026-11-21"}});
 await waitFor(() => expect(data.filters).toMatchObject({fromDay:"2026-11-21",toDay:"2026-11-21"}));
 fireEvent.click(screen.getAllByText("Azzera filtri")[0]);
 await waitFor(() => expect(data.filters).toMatchObject({fromDay:"",toDay:""}));
});

it("mantiene il periodo tra lista, kanban e agenda e lo rimuove senza perdere la priorità", async () => {
  mount("all", "/azienda/attivita?priorita=alta&dal=2026-11-02&al=2026-11-20");
  const expected = {fromDay:"2026-11-02",toDay:"2026-11-20",priority:"alta"};
  await waitFor(() => expect(data.filters).toMatchObject(expected));
  fireEvent.click(screen.getByRole("button", {name:"Vista bacheca"}));
  await waitFor(() => expect(data.filters).toMatchObject({...expected, columns:"true"}), {timeout:5000});
  fireEvent.click(screen.getByRole("button", {name:"Vista agenda"}));
  await waitFor(() => expect(data.filters).toMatchObject({...expected, columns:"false"}), {timeout:5000});
  fireEvent.click(await screen.findByRole("button", {name:"Rimuovi filtro data"}));
  await waitFor(() => expect(data.filters).toMatchObject({fromDay:"",toDay:"",priority:"alta"}));
});

it("riassegna dalla riga con i controlli su azienda, versione e responsabile corrente", async () => {
  data.count = 2;
  mount();
  fireEvent.click(await screen.findByRole("button", {name:"Riassegna"}));
  await waitFor(() => expect(data.writes).toEqual([
    {assigned_to:"user-b"}, ["eq","company_id","tenant-a"], ["eq","id","task-0"],
    ["eq","updated_at","v1"], ["is","ufficio_id",null], ["eq","assigned_to","user-a"],
  ]));
});
it.each(["staff", "office", "readOnly"])("protegge la riassegnazione in modalità %s", async mode => {
  data.count = 2;
  data.admin = mode !== "staff";
  data.office = mode === "office";
  data.readOnly = mode === "readOnly";
  mount();
  await screen.findByRole("button", {name:"Lavoro 0"});
  expect(screen.queryByRole("button", {name:"Riassegna"})).toBeNull();
});

it("applica sette giorni inclusivi prima della paginazione", async () => {
  data.count = 2;
  mount();
  fireEvent.click(screen.getByRole("button", {name:"Filtri · Scadenza"}));
  fireEvent.click(screen.getByRole("button", {name:"Prossimi 7 giorni"}));
  await waitFor(() => {
    const {fromDay, toDay} = data.filters;
    expect(Date.parse(toDay) - Date.parse(fromDay)).toBe(6 * 86400000);
  });
  fireEvent.click(screen.getByRole("button", {name:"Rimuovi filtro data"}));
  await waitFor(() => expect(data.filters).toMatchObject({fromDay:"",toDay:""}));
});

it("Gestione Team apre Per persona, nasconde la lista e consente di rientrare",async()=>{
 mount("all","/azienda/attivita?tab=regia",true);
 await screen.findByRole("button",{name:"Lavoro 0"},{timeout:5000});
 fireEvent.click(screen.getByRole("button",{name:"Persone"}));
 expect(await screen.findByText("Pianificazione della squadra")).toBeVisible();
 expect(screen.queryByRole("button",{name:"Lavoro 0"})).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Elenco"}));
 expect(await screen.findByRole("button",{name:"Lavoro 0"})).toBeVisible();
});

it("il team passa dalla bacheca al calendario e alla lista per data", async()=>{
 mount("all","/azienda/attivita?tab=regia",true);
 await screen.findByRole("button",{name:"Lavoro 0"},{timeout:5000});
 expect(screen.queryByRole("combobox",{name:"Vista"})).toBeNull();
 for(const name of ["Bacheca","Calendario","Agenda","Mese","Elenco"]){
   const button=screen.getByRole("button",{name});
   fireEvent.click(button);
   expect(button).toHaveAttribute("aria-pressed","true");
 }
});

it("apre dalla riga del team, chiude e apre una seconda attività senza perdere la vista", async () => {
  mount("all", "/azienda/attivita?tab=regia", true);
  for (const title of ["Lavoro 1", "Lavoro 3"]) {
    fireEvent.click(await screen.findByRole("button", {name: title}));
    expect(await screen.findByTestId("task-detail")).toHaveTextContent(title);
    fireEvent.click(screen.getByRole("button", {name:"Chiudi scheda"}));
    expect(screen.queryByTestId("task-detail")).toBeNull();
    expect(screen.getByRole("button", {name:"Elenco"})).toHaveAttribute("aria-pressed","true");
  }
});
