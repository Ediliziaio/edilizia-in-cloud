import "@testing-library/jest-dom/vitest";
import { vi, it, expect, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TaskControl } from "@/components/attivita/TaskControl";
import { DEFAULT_TASK_STATUS_DEFINITIONS } from "@/lib/taskStatuses";
import type { DashboardTask } from "@/lib/attivita/dashboardTasks";
const query = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: query },
}));
vi.mock("@/hooks/useCompanyStaffUsers", () => ({
  useCompanyStaffUsers: () => ({ data: [] as never[] }),
}));
vi.mock("@/hooks/useUffici", () => ({ useUfficiAttivi: () => ({ data: [] as never[] }) }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canViewOrders: false, canViewEmployees: false }),
}));
vi.mock("@/lib/attivita/operazioni", () => ({ edges: async () => [] as never[] }));
afterEach(() => {
  cleanup();
  localStorage.clear();
});
it("prepara un sollecito solo su conferma e non legge HR e ordini senza permessi", () => {
  const create = vi.fn();
  const props = {
    companyId: "C",
    userId: "U",
    today: "2026-12-21",
    rows: [
      {
        id: "A",
        title: "Rilievo",
        status: "da_fare",
        due_date: "2026-12-18",
        assigned_to: "U",
      } as DashboardTask,
    ],
    statuses: DEFAULT_TASK_STATUS_DEFINITIONS,
    person: () => "Carlo",
    project: () => "Cantiere",
    open: vi.fn(),
    create,
    canLink: false,
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TaskControl {...props} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText(/Regole e proposte/));
  fireEvent.click(screen.getByText("Aggiungi regola"));
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Prepara bozza"));
  expect(create).toHaveBeenCalledWith(
    "",
    "U",
    "Sollecitare il responsabile · Rilievo",
    "2026-12-21",
    "Scadenza superata",
  );
  fireEvent.click(screen.getByText("Rimuovi"));
  expect(screen.queryByText("Prepara bozza")).toBeNull();
  fireEvent.change(screen.getByLabelText("Raggruppa report"), {
    target: { value: "office" },
  });
  expect(screen.getByText("Non assegnato")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Previsione carichi"),{target:{value:"90"}});
  expect(screen.getByText("Carico 61–90 gg")).toBeVisible();
  const onBrief=vi.fn();
  window.addEventListener("silvio:open-chat",onBrief);
  fireEvent.change(screen.getByLabelText("Tipo di briefing"),{target:{value:"risk"}});
  fireEvent.click(screen.getByText("Prepara briefing con Silvio"));
  window.removeEventListener("silvio:open-chat",onBrief);
  expect(onBrief.mock.calls[0][0].detail.draft).toContain("piano di recupero");
  expect(query).not.toHaveBeenCalled();
});
