import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const stato = vi.hoisted(() => ({
  documenti: [] as Record<string, unknown>[],
  commesse: [] as { id: string; order_code: string | null; description: string | null }[],
  erroreCommesse: false,
  permessi: { canViewCosts: true, canViewBilling: false } as Record<string, boolean>,
}));

vi.mock("@/integrations/supabase/client", () => {
  const lettura = (tabella: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "order", "in"]) q[m] = () => q;
    q.then = (ok: (r: { data: unknown; error: unknown }) => unknown) => ok(tabella === "orders"
      ? { data: stato.erroreCommesse ? null : stato.commesse, error: stato.erroreCommesse ? { message: "rete" } : null }
      : { data: [], error: null });
    return q;
  };
  return { supabase: { from: lettura, rpc: async () => ({ data: [] as unknown[], error: null as unknown }) } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => stato.permessi }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => ({ isNative: true }) }));
vi.mock("@/hooks/useShipmentDDTPDF", () => ({ useShipmentDDTPDF: () => ({ generate: vi.fn(), isGenerating: false }) }));
vi.mock("@/hooks/useDocumentiFiscali", () => ({
  useDocumentiFiscali: () => ({ data: { documenti: stato.documenti }, isLoading: false, error: null as unknown, refetch: vi.fn(), isRefetching: false }),
}));
vi.mock("@/components/ddt/BolleInBloccoDialog", () => ({ BolleInBloccoDialog: (): null => null }));

import { WarehouseDDTTab } from "@/components/warehouse/WarehouseDDTTab";

/** Il DDT com'è quando nasce da un'uscita: righe col prezzo, totali del documento ancora a zero. */
const DDT = {
  id: "d1", numero: "DDT-2026-0001", stato: "bozza", data_emissione: "2026-12-23", totale_documento: 0, ordine_id: "o1",
  cliente_snapshot: { ragione_sociale: "Famiglia Demo" },
  righe: [{ descrizione: "Profilo di chiusura", quantita: 20.5, unita_misura: "m", prezzo_unitario: 6.4, imponibile: 131.2 }],
};

function apri() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><WarehouseDDTTab warehouseFilter={null} /></MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.mouseDown(screen.getByRole("tab", { name: /DDT emessi/ }), { button: 0, ctrlKey: false });
}
const riga = async (numero: string) => (await screen.findByText(numero)).closest("tr")!;

beforeEach(() => {
  stato.documenti = [DDT];
  stato.commesse = [{ id: "o1", order_code: "C-2026-01", description: "Villa" }];
  stato.erroreCommesse = false;
  stato.permessi = { canViewCosts: true, canViewBilling: false };
});
afterEach(cleanup);

describe("DDT emessi dal magazzino", () => {
  it("dice la commessa collegata e quanto vale la merce, anche se il documento non ha ancora i totali", async () => {
    apri();
    const r = await riga("DDT-2026-0001");
    expect(await within(r).findByRole("link", { name: "C-2026-01" })).toHaveAttribute("href", "/azienda/ordini/o1");
    expect(r).toHaveTextContent(/131,20/);
    expect(r).not.toHaveTextContent(/0,00/);
    expect(screen.getByRole("columnheader", { name: /Valore merce/ })).toBeInTheDocument();
  });

  it("senza prezzi non scrive zero euro, senza commessa mette la lineetta", async () => {
    stato.documenti = [{ ...DDT, ordine_id: undefined, righe: [{ descrizione: "Colla", quantita: 3, unita_misura: "kg" }] }];
    apri();
    const r = await riga("DDT-2026-0001");
    expect(r).not.toHaveTextContent(/€/);
    expect(within(r).getAllByText("—")).toHaveLength(2);
  });

  it("se le commesse non si leggono, il collegamento resta", async () => {
    stato.erroreCommesse = true;
    apri();
    expect(await within(await riga("DDT-2026-0001")).findByRole("link", { name: "Commessa collegata" })).toHaveAttribute("href", "/azienda/ordini/o1");
  });

  it("il valore è il costo d'acquisto: chi non vede né costi né fatture non lo legge", async () => {
    stato.permessi = { canViewCosts: false, canViewBilling: false };
    apri();
    const r = await riga("DDT-2026-0001");
    expect(r).not.toHaveTextContent(/131,20/);
    expect(screen.queryByRole("columnheader", { name: /Valore merce/ })).not.toBeInTheDocument();
  });
});
