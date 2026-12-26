import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { OdaImpattoCommessaCard } from "@/components/orders/OdaImpattoCommessaCard";

const m = vi.hoisted(() => ({ commessa: { order_code: "DEMO", total_amount: 100 } as Record<string, unknown> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (table: string) => {
    const result = { data: table === "orders" ? m.commessa : [
      { id: "altro", subtotal: 30, total: 36.6, status: "confermato" },
      { id: "corrente", subtotal: 20, total: 24.4, status: "bozza" },
      { id: "bozza", subtotal: 80, total: 97.6, status: "bozza" },
    ], error: null as Error | null };
    const q = { select: () => q, eq: () => q, single: () => Promise.resolve(result), then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve) };
    return q;
  },
} }));

const apri = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><OdaImpattoCommessaCard odaId="corrente" orderId="commessa" imponibileOrdine={20} statoOrdine="bozza" /></MemoryRouter>
  </QueryClientProvider>,
);
afterEach(() => { cleanup(); m.commessa = { order_code: "DEMO", total_amount: 100 }; });

describe("Impatto OdA sulla commessa", () => {
  it("il valore è quello del conto economico: contratto più varianti approvate (23/12/2026)", async () => {
    m.commessa = { order_code: "DEMO", total_amount: 60000, variazioni: [{ status: "approvato", impatto_economico: 3200 }, { status: "in_attesa", impatto_economico: 900 }] };
    apri();
    expect(await screen.findByText(/63\.200,00/)).toBeTruthy();
    expect(screen.getByText("Contratto più lavori extra approvati, IVA esclusa.")).toBeTruthy();
  });
  it("chi non vede gli importi della commessa non legge «0,00 €» (23/12/2026)", async () => {
    m.commessa = { order_code: "DEMO", total_amount: null, variazioni: [{ status: "approvato", impatto_economico: 3200 }] };
    apri();
    expect(await screen.findByText("Impegnato se lo mandi")).toBeTruthy();
    expect(screen.queryByText(/Valore commessa/)).toBeNull();
    expect(screen.queryByText(/3\.200|%/)).toBeNull();
  });
  it("confronta imponibili, esclude altre bozze e non conta due volte l'ordine corrente", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter><OdaImpattoCommessaCard odaId="corrente" orderId="commessa" imponibileOrdine={20} statoOrdine="bozza" /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText(/50,00.*50%/)).toBeTruthy();
    expect(screen.getByText("Importi al netto dell’IVA.")).toBeTruthy();
    expect(screen.getByText(/30,00/)).toBeTruthy();
    expect(screen.queryByText(/36,60|24,40/)).toBeNull();
    client.clear();
  });
});
