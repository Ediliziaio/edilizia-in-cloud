/**
 * «Accettala tu, senza documento» (29/11/2026): il lavoro extra concordato a voce entra nel contratto
 * dal primo passo, senza PDF, senza link e senza firma — e solo per chi ha il permesso sulle varianti.
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { OdVSection } from "@/components/orders/OdVSection";

const mock = vi.hoisted(() => ({ request: vi.fn(), open: vi.fn(), refresh: vi.fn(), invoke: vi.fn(), puoApprovare: true, session: vi.fn(), approvalOverride: "inherit" as "inherit" | "allow" | "deny" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true }) }));
vi.mock("@/hooks/useOrderAuthorization", () => ({ useOrderAuthorization: () => ({ read: true }) }));
vi.mock("@/contexts/ActionPermissionsContext", () => ({ useActionPermissions: () => ({ loading: false, decide: (id: string, native: boolean) => ({
  allowed: id === "can_approve_variations.2" && mock.approvalOverride !== "inherit" ? mock.approvalOverride === "allow" : native, reason: "legacy",
}) }) }));
vi.mock("@/hooks/useCondizioniDocumento", () => ({ useCondizioniDocumento: () => ({ disponibile: false, modello: null as null, clausole: [] as unknown[], testo: "", caricamento: false }) }));
vi.mock("@/hooks/useCompanyAnagraficaForTemplate", () => ({ useCompanyAnagraficaForTemplate: (): null => null }));
vi.mock("@/hooks/useVariationTemplates", () => ({ useVariationTemplates: () => ({ data: [] as unknown[], isError: false, refetch: vi.fn() }) }));
vi.mock("@/hooks/useOrderVariations", () => ({ useOrderVariations: () => ({ data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock("@/components/shared/EntityCustomFieldsSection", () => ({ EntityCustomFieldsSection: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async (_f: string, args: { _permission?: string }) => ({ data: args?._permission === "can_approve_variations" ? mock.puoApprovare : true, error: null as null }),
  auth: { getSession: () => mock.session() },
  functions: { invoke: mock.invoke },
  from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ order: async () => ({ data: [] as unknown[], error: null as null }) }) }) }) }),
} }));
vi.mock("@/hooks/useVariationWorkflow", () => ({ useVariationWorkflow: () => ({ request: mock.request, open: mock.open, refresh: mock.refresh }) }));
vi.mock("@/components/shared/PdfBlobLivePreviewPanel", () => ({ PdfBlobLivePreviewPanel: () => <div>PDF conservato</div> }));

const disegna = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <OdVSection orderId="order" companyId="company" context={{ currentNet: 1000, vatRate: 10, customerName: "Mario Rossi", companyName: "Impresa DEMO", orderCode: "ORD-DEMO" }} />
</QueryClientProvider>);
const compila = () => {
  fireEvent.change(screen.getByLabelText("Titolo *"), { target: { value: "Massetto in più" } });
  fireEvent.change(screen.getByLabelText("Descrizione dei lavori *"), { target: { value: "Concordato in cantiere" } });
  fireEvent.change(screen.getByLabelText(/IVA esclusa/), { target: { value: "500" } });
};
beforeEach(() => {
  vi.clearAllMocks();
  mock.puoApprovare = true;
  mock.approvalOverride = "inherit";
  mock.session.mockResolvedValue({ data: { session: { user: { id: "user" } } } });
  mock.request.mockImplementation(async (id: string, action: string, payload: { content?: unknown }) => ({
    success: true,
    variation: { id, status: action === "approve_interno" ? "approvato" : "bozza", numero_odv: 3, approval_channel: action === "approve_interno" ? "interno" : null, firmato_da: action === "approve_interno" ? "Mario Rossi" : null },
    workspace: { revision: 1, content: payload?.content ?? {} },
    document: null,
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("Lavoro extra accettato in azienda, senza documento", () => {
  it("dal primo passo: salva, accetta e non prepara nessun PDF", async () => {
    vi.stubGlobal("confirm", vi.fn(() => true));
    disegna();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro extra" }));
    compila();
    fireEvent.click(await screen.findByRole("button", { name: /Accettala tu, senza documento/ }));
    await waitFor(() => expect(mock.request.mock.calls.map(c => c[1])).toEqual(["save", "approve_interno"]));
    expect(mock.request.mock.calls[1][2]).toEqual({ confirmed: true, signer_name: "Mario Rossi" });
    expect(mock.open).not.toHaveBeenCalled();
    expect(mock.invoke).not.toHaveBeenCalled();
    expect(await screen.findByText(/Accettato in azienda, senza documento/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apri il PDF del lavoro extra" })).not.toBeInTheDocument();
  });

  it("se la conferma viene annullata non succede niente", async () => {
    vi.stubGlobal("confirm", vi.fn(() => false));
    disegna();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro extra" }));
    compila();
    fireEvent.click(await screen.findByRole("button", { name: /Accettala tu, senza documento/ }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Accettala tu, senza documento/ })).not.toBeDisabled());
    expect(mock.request).not.toHaveBeenCalled();
  });

  it("senza il permesso sulle varianti il pulsante non c'è", async () => {
    mock.puoApprovare = false;
    disegna();
    fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro extra" }));
    await screen.findByLabelText("Titolo *");
    await waitFor(() => expect(screen.getByRole("button", { name: "Avanti: guarda il PDF" })).toBeInTheDocument());
    expect(screen.queryByRole("button", { name: /Accettala tu/ })).not.toBeInTheDocument();
  });
  it("il diniego granulare ferma la conferma senza togliere la modifica della bozza", async () => {
    mock.approvalOverride = "deny";
    disegna();fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro extra" }));
    compila();
    expect(await screen.findByRole("button", { name: "Avanti: guarda il PDF" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /Accettala tu/ })).not.toBeInTheDocument();
  });
  it("il permesso granulare verificato permette l'accettazione senza promuovere il flag nativo", async () => {
    mock.puoApprovare = false;mock.approvalOverride = "allow";
    vi.stubGlobal("confirm", vi.fn(() => true));
    disegna();fireEvent.click(screen.getByRole("button", { name: "Nuovo lavoro extra" }));compila();
    fireEvent.click(await screen.findByRole("button", { name: /Accettala tu, senza documento/ }));
    await waitFor(() => expect(mock.request.mock.calls.map(c => c[1])).toEqual(["save", "approve_interno"]));
    expect(mock.puoApprovare).toBe(false);
  });
});
