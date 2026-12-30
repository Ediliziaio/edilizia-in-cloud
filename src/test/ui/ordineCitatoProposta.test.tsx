// Fattura che cita un ordine e non si è collegata: proposta con un clic, mai se conterebbe il costo due volte.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrdineCitatoProposta } from "@/components/fatturazione/OrdineCitatoProposta";

const db = vi.hoisted(() => ({ tabelle: {} as Record<string, unknown>, rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: db.rpc,
    from: (tabella: string) => {
      const q: any = { then: (ok: any, no: any) => Promise.resolve({ data: db.tabelle[tabella] ?? [], error: null }).then(ok, no) };
      for (const m of ["select", "eq", "neq", "in", "maybeSingle"]) q[m] = () => q;
      return q;
    },
  },
}));
vi.mock("@/lib/orders/financialRefresh", () => ({ refreshFinancialQueries: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(cleanup);

const onCollegata = vi.fn();
const monta = (costo: string | null) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <OrdineCitatoProposta companyId="c1" onCollegata={onCollegata} fattura={{ id: "f1", company_cost_id: costo, xml_raw: "<DatiOrdineAcquisto/>" }} />
  </QueryClientProvider>,
);

describe("ordine citato dalla fattura", () => {
  beforeEach(() => {
    onCollegata.mockClear();
    db.tabelle = { purchase_orders: { status: "inviato" } };
    db.rpc.mockReset().mockImplementation(async (nome: string) => ({
      data: nome === "acquisti_ordini_dal_numero" ? [{ esito: "collegamento", oda_id: "o1", oda_numero: "ODA-2026-0056" }] : null,
      error: null,
    }));
  });

  it("un clic collega, anche se la fattura è già contabilizzata", async () => {
    monta("costo-fattura");
    fireEvent.click(await screen.findByRole("button", { name: "Collega a ODA-2026-0056" }));
    await waitFor(() => expect(onCollegata).toHaveBeenCalled());
    expect(db.rpc).toHaveBeenCalledWith("collega_fattura_a_ordini", { p_fattura_id: "f1", p_quote: [{ purchase_order_id: "o1" }] });
  });

  it("se l'ordine ha già il suo costo non offre il clic", async () => {
    db.tabelle.company_costs = [{ id: "costo-ordine" }];
    monta("costo-fattura");
    expect(await screen.findByText(/si conterebbe due volte/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("non ripropone un collegamento già rifiutato", async () => {
    db.tabelle.acquisti_collegamenti = [{ id: "k1" }];
    const { container } = monta(null);
    await waitFor(() => expect(db.rpc).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});
