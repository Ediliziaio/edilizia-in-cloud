import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { TaskById } from "@/components/attivita/TaskById";

const state = vi.hoisted(() => ({ single: vi.fn(), eq: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "A" }, user: { id: "user" }, role: "company_staff" }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading:false, solaLettura:true }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (label:string) => label }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ select: () => ({
    eq: state.eq.mockReturnThis(), single: state.single,
  }) }) },
}));
vi.mock("@/components/attivita/TaskDetailPanel", () => ({
  TaskDetailPanel: ({task,onClose}:{task:{title:string};onClose:()=>void}) => <button onClick={onClose}>{task.title}</button>,
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const rete = { data: null as null, error: new TypeError("Failed to fetch") };
function mount(company = "A", iniziale?: { id: string; company_id: string; title: string }) {
  const close = vi.fn(), client = new QueryClient();
  render(<QueryClientProvider client={client}>
    <TaskById company={company} id="task" iniziale={iniziale} close={close}/>
  </QueryClientProvider>);
  return { close, rileggi: () => act(async () => { await client.refetchQueries(); }) };
}
it("apre per id e azienda e restituisce il controllo al chiamante", async () => {
  state.single.mockResolvedValue({data:{id:"task",company_id:"A",title:"Posa"}});
  const { close } = mount();
  expect(screen.getByRole("status", { name: "Caricamento…" })).toBeVisible();
  fireEvent.click(await screen.findByText("Posa"));
  expect(state.eq).toHaveBeenCalledWith("company_id","A");
  expect(state.eq).toHaveBeenCalledWith("id","task");
  expect(close).toHaveBeenCalledOnce();
});
it("non apre una scheda restituita per un’altra azienda", async () => {
  state.single.mockResolvedValue({data:{id:"task",company_id:"B",title:"Privata"}});
  const { close } = mount();
  expect(await screen.findByRole("alert")).toHaveTextContent("non è disponibile per questa azienda");
  expect(screen.queryByText("Privata")).toBeNull();
  expect(screen.queryByRole("button", { name: "Riprova" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Chiudi" }));
  expect(close).toHaveBeenCalledOnce();
});
it("non interroga il database se cambia l’azienda corrente", () => {
  mount("B");
  expect(state.single).not.toHaveBeenCalled();
});
it("parte dalla riga già in mano, ma solo se è di questa azienda", async () => {
  state.single.mockReturnValue(new Promise(() => {}));
  mount("A", { id: "task", company_id: "A", title: "Dall’elenco" });
  expect(await screen.findByText("Dall’elenco")).toBeVisible();
  cleanup();
  mount("A", { id: "task", company_id: "B", title: "Di altri" });
  expect(screen.queryByText("Di altri")).toBeNull();
});
it("un guasto di rete non chiude la scheda aperta; se l’accesso è tolto sì", async () => {
  state.single.mockResolvedValue({data:{id:"task",company_id:"A",title:"Posa"}});
  const { rileggi } = mount();
  await screen.findByText("Posa");
  state.single.mockResolvedValue(rete);
  await rileggi();
  expect(screen.getByText("Posa")).toBeVisible();
  state.single.mockResolvedValue({ data: null, error: { code: "PGRST116" } });
  await rileggi();
  await waitFor(() => expect(screen.queryByText("Posa")).toBeNull());
  expect(screen.getByRole("alert")).toBeVisible();
});
it("se la prima lettura non riesce lo dice nella finestra e si può riprovare", async () => {
  state.single.mockResolvedValue(rete);
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent("Non riesco ad aprire l’attività.");
  state.single.mockResolvedValue({data:{id:"task",company_id:"A",title:"Posa"}});
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("Posa")).toBeVisible();
});
