/**
 * Registro delle varianti in ufficio: chi non ha «Venduto e importi» riceve l'importo vuoto dal database. La cella resta
 * «—»: uno zero si leggerebbe come «variante gratis», e nel totale delle approvate varrebbe come un numero vero.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OdVSection } from "@/components/orders/OdVSection";

const db = vi.hoisted(() => ({ varianti: [] as unknown[] }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true }) }));
vi.mock("@/hooks/useCondizioniDocumento", () => ({ useCondizioniDocumento: () => ({ disponibile: false, modello: null as null, clausole: [] as unknown[], testo: "", caricamento: false }) }));
vi.mock("@/hooks/useCompanyAnagraficaForTemplate", () => ({ useCompanyAnagraficaForTemplate: (): null => null }));
vi.mock("@/hooks/useVariationTemplates", () => ({ useVariationTemplates: () => ({ data: [] as unknown[], isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useOrderVariations", () => ({ useOrderVariations: () => ({ data: db.varianti, isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useVariationWorkflow", () => ({ useVariationWorkflow: () => ({ request: vi.fn(), open: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/shared/EntityCustomFieldsSection", () => ({ EntityCustomFieldsSection: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async () => ({ data: false, error: null as null }),
  auth: { getSession: async () => ({ data: { session: { user: { id: "user" } } } }) },
  from: () => { const q: Record<string, unknown> = {}; for (const m of ["select", "eq", "in", "is", "not", "order", "limit"]) q[m] = () => q;
    q.then = (si: (v: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: [], error: null as null }).then(si); return q; },
} }));

const variante = (n: number, titolo: string, impatto: number | null) => ({
  id: `variante-${n}`, order_id: "order", company_id: "company", numero_odv: n, titolo, descrizione: "", status: "approvato",
  impatto_economico: impatto, impatto_giorni: 0, richiesto_da: null as null, firmato_il: "2026-12-20T10:00:00Z", firma_token: null as null, created_at: "2026-12-19T10:00:00Z",
});
const registro = (varianti: unknown[]) => {
  db.varianti = varianti;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <OdVSection orderId="order" companyId="company" context={{}} />
  </QueryClientProvider>);
};
const riga = (titolo: string) => within(screen.getByText(titolo).closest("tr") as HTMLElement);

afterEach(cleanup);

describe("Registro varianti: l'importo che non arriva", () => {
  it("resta un trattino, mai zero euro", () => {
    registro([variante(1, "Massetto in più", null), variante(2, "Porta blindata", 850)]);
    expect(riga("Porta blindata").getByText(/850,00/)).toBeInTheDocument();
    expect(riga("Massetto in più").queryByText(/0,00/)).not.toBeInTheDocument();
    expect(riga("Massetto in più").getAllByText("—").length).toBeGreaterThan(0);
  });

  it("e il totale delle approvate non lo conta come zero", () => {
    registro([variante(1, "Massetto in più", null), variante(2, "Porta blindata", 850)]);
    const totale = screen.getByText("Lavori extra approvati (2)").closest(".dato") as HTMLElement;
    expect(within(totale).getByText("—")).toBeInTheDocument();
  });
});
