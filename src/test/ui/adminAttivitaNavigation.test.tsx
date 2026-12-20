import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AdminAttivita from "@/pages/admin/AdminAttivita";
import type { AdminTask } from "@/lib/adminTasks";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({user:{id:"me"}, profile:{first_name:"Demo"}}) }));
const access = vi.hoisted(() => ({ super_admin: false }));
vi.mock("@/pages/admin/AdminCrmTasks", () => ({
  default: ({ regia }: { regia: boolean }) => <p>{regia ? "CRM squadra" : "CRM personale"}</p>,
}));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({useSuperAdminPermissions: () => ({permissions:{...access,can_manage_companies:true}})}));
vi.mock("@/hooks/useWeatherForecast", () => ({useWeatherForecast: () => ({data:undefined as unknown, isLoading:false, isError:false})}));
vi.mock("@/components/admin/tasks/NewTaskDialog", () => ({NewTaskDialog: (): null => null}));
vi.mock("@/pages/admin/AdminCSTasks", () => ({default: () => <p>Gestione completa caricata</p>}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({queryKey}: {queryKey: readonly unknown[]}) => ({data: queryKey[0] === "cs-tasks" ? [{id:"demo", title:"Richiamare il cliente e verificare la richiesta", description:null, status:"open", priority:"medium", due_date:null, assigned_to:"me", company_id:null, completed_at:null, created_at:"2026-10-15", task_type:null} as AdminTask] : [], isLoading:false, isError:false}),
  useMutation: () => ({mutate:vi.fn()}), useQueryClient: () => ({invalidateQueries:vi.fn()}),
}));
afterEach(() => {
  cleanup();
  access.super_admin = false;
});
it("apre il CRM di piattaforma e passa alla regia per il Superadmin", async () => {
  access.super_admin = true;
  render(<MemoryRouter initialEntries={["/admin/attivita"]}><AdminAttivita /></MemoryRouter>);
  expect(await screen.findByText("CRM personale")).toBeInTheDocument();
  fireEvent.mouseDown(screen.getByRole("tab", { name: "Regia CRM" }), { button: 0 });
  expect(await screen.findByText("CRM squadra")).toBeInTheDocument();
  expect(screen.getAllByRole("tab").map(tab=>tab.textContent)).toEqual(["Oggi","Tutte le attività","Regia CRM","Calendario"]);
});
describe("Attività: collegamenti e ambito dei conteggi", () => {
  it("apre la gestione completa dal collegamento della dashboard nella stessa pagina", async () => {
    render(<MemoryRouter initialEntries={["/admin/attivita/?tab=dashboard"]}><AdminAttivita /></MemoryRouter>);
    expect(screen.queryByRole("tab", {name:"Regia CRM"})).toBeNull();
    expect(screen.queryByText("Richiamare il cliente e verificare la richiesta")).toBeNull();
    fireEvent.click(screen.getByRole("button",{name:/Nel mese/}));
    fireEvent.click(screen.getByRole("button",{name:"Mese successivo"}));
    expect(screen.getByRole("button",{name:/Nel mese/})).toHaveAttribute("aria-pressed","true");
    fireEvent.click(screen.getByRole("button",{name:"Oggi"}));
    expect(screen.getByText("Nessuna attività per questo giorno.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button",{name:/Senza data/}));
    expect(screen.getByText("Richiamare il cliente e verificare la richiesta")).toBeInTheDocument();
    expect(screen.getByRole("region", {name:"Riepilogo degli altri membri del team"})).toHaveTextContent("escludono le tue attività");
    fireEvent.click(screen.getByRole("link", {name:/Apri gestione completa/}));
    expect(await screen.findByText("Gestione completa caricata")).toBeInTheDocument();
    expect(screen.getByRole("tab", {name:/Tutte le attività/})).toHaveAttribute("aria-selected", "true");
  });
});
it("trova anche le attività senza data e permette di passare dalla settimana al giorno",()=>{
  render(<MemoryRouter initialEntries={["/admin/attivita?tab=dashboard"]}><AdminAttivita /></MemoryRouter>);
  fireEvent.change(screen.getByRole("searchbox",{name:"Cerca nelle scadenze"}),{target:{value:"RICHiamare"}});
  expect(screen.getByText("Richiamare il cliente e verificare la richiesta")).toBeVisible();
  fireEvent.click(screen.getByText("Azzera ricerca"));
  fireEvent.click(screen.getByRole("button",{name:/^Settimana /}));
  fireEvent.click(screen.getByRole("button",{name:"Settimana successiva"}));
  fireEvent.click(screen.getByRole("button",{name:"Settimana precedente"}));
  fireEvent.click(screen.getByRole("button",{name:"Oggi"}));
  fireEvent.click(screen.getByRole("button",{name:"Giorno successivo"}));
  fireEvent.click(screen.getByRole("button",{name:"Intera settimana"}));
  fireEvent.click(screen.getByRole("button",{name:/Nel mese/}));
  expect(screen.getByRole("button",{name:/Nel mese/})).toHaveAttribute("aria-pressed","true");
});
