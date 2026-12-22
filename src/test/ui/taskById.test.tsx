import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
function mount(company = "A") {
  const close = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <TaskById company={company} id="task" close={close}/>
  </QueryClientProvider>);
  return close;
}
it("apre per id e azienda e restituisce il controllo al chiamante", async () => {
  state.single.mockResolvedValue({data:{id:"task",company_id:"A",title:"Posa"}});
  const close = mount();
  fireEvent.click(await screen.findByText("Posa"));
  expect(state.eq).toHaveBeenCalledWith("company_id","A");
  expect(state.eq).toHaveBeenCalledWith("id","task");
  expect(close).toHaveBeenCalledOnce();
});
it("non apre una scheda restituita per un’altra azienda", async () => {
  state.single.mockResolvedValue({data:{id:"task",company_id:"B",title:"Privata"}});
  mount();
  expect(await screen.findByText("Attività non disponibile · Chiudi")).toBeVisible();
  expect(screen.queryByText("Privata")).toBeNull();
});
it("non interroga il database se cambia l’azienda corrente", () => {
  mount("B");
  expect(state.single).not.toHaveBeenCalled();
});
