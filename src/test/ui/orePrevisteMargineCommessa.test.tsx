import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { BudgetManodopera } from "@/components/orders/BudgetManodopera";
import { OrderFinancialOverview } from "@/components/orders/OrderFinancialOverview";
import type { LaborLedgerRow } from "@/lib/orders/laborEconomics";

const db = vi.hoisted(() => ({
  update: vi.fn(), eq: vi.fn(), is: vi.fn(), select: vi.fn(), single: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => db } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "co" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewEmployees: true, canViewCosts: true }) }));
vi.mock("@/hooks/usePrevisionaleCantiereLocale", () => ({ usePrevisionaleCantiereLocale: () => ({ archivio: { piani: [] as never[] } }) }));
vi.mock("@/hooks/useSottofasi", () => ({ useSottofasi: () => ({}) }));
vi.mock("@/hooks/useVociPrevisteFasi", () => ({ useVociPrevisteFasi: () => ({ data: [] as never[] }) }));
vi.mock("@/hooks/useImpegniAcquisti", () => ({ useImpegniAcquisti: () => ({ data: { impegno: 0, registrato: 0 }, isSuccess: true }) }));
const ledger: LaborLedgerRow[] = [];
vi.mock("@/hooks/useOrderWorkPhases", () => ({
  useOrderWorkPhases: (orderId: string) => {
    const { data, isLoading } = useQuery({
      queryKey: ["order_work_phases", orderId, "co"], staleTime: Infinity,
      queryFn: async () => ledger.map(r => ({ ...r, source: "employee", cost_preventivo: Number(r.cost_preventivo), cost_consuntivo: r.total_cost })),
    });
    return { phases: [{ id: "f", name: "Posa" }], materials: [] as never[], allAssignments: data ?? [], isLoading };
  },
}));
vi.mock("@/hooks/useOrderEconomicsBase", () => ({
  useOrderEconomicsBase: () => ({
    actual: { costs: 448, margin: 552, commissions: 50, revenue: 1000, purchases: 0, labor: 398, directCosts: 0, errors: 0, warehouseMaterials: 0, mileageReimbursements: 0 },
    quality: { canShowMargin: true, status: "ready", issues: [] as never[] },
  }),
}));
afterEach(cleanup);

it("rilegge ore, costi e margine previsti dopo il salvataggio senza cambiare il consuntivo", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const base: LaborLedgerRow = { id: "a", employee_id: "e", employee: null, hours_worked: 8, total_cost: 208, hourly_rate: 26,
    phase_id: "f", cost_preventivo: null, planned_hours: null, planned_hourly_rate: null };
  ledger.splice(0, ledger.length, base, { ...base, id: "b", employee_id: "b", phase_id: null, total_cost: 190 });
  for (const fn of [db.update, db.eq, db.is, db.select]) fn.mockReturnValue(db);
  db.single.mockImplementation(async () => {
    const id = db.eq.mock.calls.filter(([campo]) => campo === "id").at(-1)?.[1];
    const riga = ledger.find(r => r.id === id)!;
    Object.assign(riga, db.update.mock.lastCall![0]);
    return { data: riga };
  });
  const cella = (nome: string) => screen.getByRole("cell", { name: "Apri dettagli: " + nome });
  render(<QueryClientProvider client={client}>
    <OrderFinancialOverview orderId="ordine" totalAmount={1000} vatRate={22} items={[]} installments={[]}
      collectedGross={0} cashTotalGross={1220} canViewAmounts canViewMargins salConfermato={500}
      onOpenEconomics={vi.fn()} onOpenPayments={vi.fn()} />
    <BudgetManodopera orderId="ordine" voci={ledger.map((riga, i) => ({ riga, nome: riga.id, tariffa: i ? 30 : 26 }))}
      chiudi={vi.fn()} setInvio={vi.fn()} />
  </QueryClientProvider>);
  await waitFor(() => expect(cella("Margine previsto")).toHaveTextContent("Da calcolare"));
  const reale = cella("Margine su SAL").textContent;
  fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "2,5" } });
  fireEvent.click(screen.getByText("Salva previsto"));
  await waitFor(() => expect(cella("Costo previsto")).toHaveTextContent("115,00 € · Parziale"));
  expect(cella("Margine previsto")).toHaveTextContent("Da calcolare");
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "3" } });
  fireEvent.click(screen.getByText("Salva previsto"));
  await waitFor(() => expect(cella("Margine previsto")).toHaveTextContent("795,00 €"));
  expect(cella("Costo previsto")).toHaveTextContent("205,00 €");
  expect(cella("Costi registrati")).toHaveTextContent("448,00 €");
  expect(cella("Margine su SAL").textContent).toEqual(reale);
  expect(ledger.map(r => [r.hours_worked, r.total_cost])).toEqual([[8, 208], [8, 190]]);
});
