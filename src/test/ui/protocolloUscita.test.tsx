/** Il protocollo di cantiere delle uscite senza fattura si corregge a mano (28/12/2026). */
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const stato = vi.hoisted(() => ({ chiamate: [] as Array<Record<string, unknown>>, autorizzato: true }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: false, solaLettura: false }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const righe: Record<string, unknown[]> = {
    company_costs: [{ id: "u1", updated_at: "2026-12-01", name: "Bollo", category: "altro", conto_generale_id: null, amount: 10, vat_rate: 0, documento_data: "2026-12-01", due_date: "2026-12-01", documento_riferimento: null, mese_competenza: null, is_paid: false, notes: null, allocations: null, supplier_id: null, order_id: "o1", mezzo_id: null, suppliers: null, orders: { order_code: "C-1" }, mezzi: null }],
    orders: [{ id: "o1", order_code: "C-1", description: "Villa", protocollo_sigla: "Che", workflow_kind: "generale" }, { id: "o2", order_code: "C-2", description: "Scuola", protocollo_sigla: "Cal", workflow_kind: "generale" }],
  };
  const da = (tabella: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "order", "in", "not", "or"]) q[m] = () => q;
    q.range = q.limit = async () => ({ data: righe[tabella] ?? [], error: null as unknown });
    q.single = async () => ({ data: tabella === "uscite_protocolli" ? { cartella: "o1", numero_cartella: 3 } : { contabilita_generale_attiva: false }, error: null as unknown });
    return q;
  };
  return { supabase: { from: da, rpc: async (nome: string, p: Record<string, unknown>) => {
    if (nome === "uscita_protocolla_cantiere") { stato.chiamate.push(p); return { data: {}, error: null as unknown }; }
    return { data: [{ costo: "u1", cantiere: "Che-USF-3", saldo: null as unknown, allegati: 0, letta: true, protocollo: "USF-2026-00001", netto: 0, movimenti: 0, contabile: true, mancanti: 0, anomalie: 0, scritture: null as unknown, autorizzato: stato.autorizzato }], error: null as unknown };
  } } };
});
import { UsciteSenzaFattura } from "@/components/fatturazione/UsciteSenzaFattura";

(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
beforeEach(() => { localStorage.clear(); stato.chiamate = []; stato.autorizzato = true; });
afterEach(cleanup);
const elenco = async () => {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><UsciteSenzaFattura companyId="c1" puoModificare /></QueryClientProvider></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: /Uscite senza fattura · 1/ }));
  return await screen.findByText("Che-USF-3");
};

it("la colonna si vede senza accenderla, e il clic apre il protocollo e non l'uscita", async () => {
  const cella = await elenco();
  expect(cella).toBeVisible();
  fireEvent.click(cella);
  expect(await screen.findByRole("dialog", { name: "Protocollo Che-USF-3" })).toBeVisible();
  const numero = await screen.findByLabelText("Numero");
  expect(numero).toHaveValue("3");
  expect(screen.getByRole("button", { name: "Cambia protocollo" })).toBeDisabled();
  fireEvent.change(numero, { target: { value: "12" } });
  fireEvent.click(screen.getByRole("button", { name: "Cambia protocollo" }));
  await waitFor(() => expect(stato.chiamate).toEqual([{ p_company: "c1", p_costo: "u1", p_cartella: "o1", p_numero: 12 }]));
  await waitFor(() => expect(screen.queryByLabelText("Numero")).toBeNull());
});

it("cambiando cantiere il numero si svuota e si prende il prossimo", async () => {
  fireEvent.click(await elenco());
  await screen.findByLabelText("Numero");
  // UniformSelect mette id e nome sul suo pulsante: gli eventi li porta il <select> nascosto.
  fireEvent.change(document.querySelector("[role=dialog] form select")!, { target: { value: "o2" } });
  expect(screen.getByLabelText("Numero")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Cambia protocollo" }));
  await waitFor(() => expect(stato.chiamate).toEqual([{ p_company: "c1", p_costo: "u1", p_cartella: "o2", p_numero: null }]));
});

it("senza il permesso di contabilità il numero si legge e basta", async () => {
  stato.autorizzato = false;
  expect(await elenco()).not.toHaveAttribute("role", "button");
});
