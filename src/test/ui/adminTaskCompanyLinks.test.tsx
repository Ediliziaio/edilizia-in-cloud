import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminCSTasks from "@/pages/admin/AdminCSTasks";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import type { AdminTask } from "@/lib/adminTasks";
vi.mock("@/contexts/AuthContext",()=>({useAuth:()=>({user:{id:"test"}})}));
vi.mock("@/integrations/supabase/client", () => ({supabase:{}}));
vi.mock("@/hooks/use-mobile", () => ({useIsMobile: () => false}));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({useSuperAdminPermissions: () => ({permissions:{can_manage_companies:true,super_admin:true}})}));
vi.mock("@/components/admin/tasks/NewTaskDialog", async importOriginal => {
  const actual = await importOriginal<typeof import("@/components/admin/tasks/NewTaskDialog")>();
  return {...actual, NewTaskDialog: (): null => null};
});
function task(id: string, companyId: string): AdminTask {
  return {id, company_id:companyId, title:id, status:"open", priority:"medium", description:null, due_date:null, assigned_to:"me", completed_at:null, created_at:"2026-10-15", task_type:"manual"};
}
const mutate=vi.fn();
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({queryKey}: {queryKey: readonly unknown[]}) => ({data:queryKey[0] === "cs-tasks" ? [task("Attività piattaforma", PLATFORM_ADMIN_COMPANY_ID),task("Attività cliente", "customer"),task("Attività da verificare", "unavailable")] : [{id:"customer", name:"Cliente demo"}], isLoading:false, isError:false}),
  useMutation: () => ({mutate}), useQueryClient: () => ({invalidateQueries:vi.fn()}),
}));
afterEach(cleanup);
describe("Collegamenti delle attività interne", () => {
  it("apre dalla scheda soltanto le attività del cliente indicato nell'URL", () => {
    render(<MemoryRouter initialEntries={["/admin/attivita?tab=tutte&company=customer"]}><AdminCSTasks /></MemoryRouter>);
    expect(screen.getByText("Attività cliente")).toBeInTheDocument();
    expect(screen.queryByText("Attività piattaforma")).not.toBeInTheDocument();
    expect(screen.queryByText("Attività da verificare")).not.toBeInTheDocument();
  });
  it("non collega l'azienda tecnica esclusa dal portafoglio e conserva il link ai clienti", () => {
    render(<MemoryRouter><AdminCSTasks /></MemoryRouter>);
    expect(screen.getByText("Attività interna")).toBeInTheDocument();
    expect(screen.getByText("Azienda non disponibile")).toBeInTheDocument();
    expect(screen.queryByRole("link", {name:"—"})).not.toBeInTheDocument();
    expect(screen.getByRole("link", {name:/Cliente demo/})).toHaveAttribute("href", "/admin/aziende/customer");
  });
});

it("richiede conferma e riprogramma solo le righe selezionate",()=>{
  render(<MemoryRouter><AdminCSTasks /></MemoryRouter>);
  fireEvent.click(screen.getByLabelText("Seleziona Attività cliente"));
  fireEvent.click(screen.getByText("Riprogramma"));
  fireEvent.change(screen.getByLabelText("Nuova scadenza"),{target:{value:"2026-12-24"}});
  expect(mutate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Conferma scadenza"));
  expect(mutate).toHaveBeenCalledWith({ids:["Attività cliente"],patch:{due_date:"2026-12-24"}});
});
it("filtrando per assistenza non mantiene selezioni invisibili",()=>{
  render(<MemoryRouter><AdminCSTasks /></MemoryRouter>);
  fireEvent.click(screen.getByLabelText("Seleziona Attività cliente"));
  Element.prototype.scrollIntoView=vi.fn(); fireEvent.click(screen.getByLabelText("Categoria")); fireEvent.click(screen.getByRole("option",{name:"Assistenza"}));
  expect(screen.queryByText("Riprogramma")).toBeNull();
  expect(screen.queryByText("Attività cliente")).toBeNull();
});

it("ricorda le colonne locali e permette il ripristino",()=>{
  const mount=()=>render(<MemoryRouter><AdminCSTasks /></MemoryRouter>);
  const view=mount();
  fireEvent.click(screen.getByText("Filtri e colonne"));
  fireEvent.click(screen.getByRole("checkbox",{name:"Creata"}));
  view.unmount();
  mount();
  expect(screen.getByRole("columnheader",{name:"Creata"})).toBeInTheDocument();
  fireEvent.click(screen.getByText("Filtri e colonne"));
  fireEvent.click(screen.getByText("Ripristina colonne"));
  expect(screen.queryByRole("columnheader",{name:"Creata"})).toBeNull();
});
it("limita il riepilogo alla ricerca e mostra solo la selezione a Silvio",()=>{
  render(<MemoryRouter><AdminCSTasks /></MemoryRouter>);
  fireEvent.change(screen.getByPlaceholderText(/Cerca titolo/),{target:{value:"cliente"}});
  expect(screen.getByRole("button",{name:/Da fare 1/})).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText("Seleziona Attività cliente"));
  Element.prototype.scrollIntoView=vi.fn(); fireEvent.click(screen.getByLabelText("Chiedi a Silvio")); fireEvent.click(screen.getByRole("option",{name:"Organizza la giornata"}));
  expect(screen.getByRole("dialog")).toHaveTextContent("Attività cliente");
  expect(screen.getByRole("dialog")).not.toHaveTextContent("Attività piattaforma");
});
