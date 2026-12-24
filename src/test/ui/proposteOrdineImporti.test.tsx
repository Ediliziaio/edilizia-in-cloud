/**
 * Il totale degli ordini nelle due finestre dei documenti: chi importa un DDT e chi riapre l'archivio delle analisi.
 * Quello che resta salvato lo legge tutta l'azienda, quindi è senza importi: chi vede i costi li rilegge dal vivo.
 */
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { propostaSenzaImporti, SPIEGAZIONE_SENZA_IMPORTI } from "../../../shared/documenti/proposteOrdine";

const m = vi.hoisted(() => ({ invoke: vi.fn(), allega: vi.fn(), letture: vi.fn(), costi: true, righe: {} as Record<string, unknown[]> }));
vi.mock("@/lib/files/qualitaDocumento", () => ({ copiaLeggibileDocumento: async (f: File) => f, controllaFotoPrimaInvio: async (): Promise<unknown[]> => [] }));
vi.mock("@/components/documenti/QualitaDocumento", () => ({ QualitaDocumento: (): null => null }));
vi.mock("@/components/computo/AIProcessingStage", () => ({ AIProcessingStage: (): null => null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => {
  const t = (s: string, p: Record<string, unknown> = {}) => s.replace(/\{([^}]+)\}/g, (tutto, k) => (k in p ? String(p[k]) : tutto));
  return { useT: () => t, intlCampo: () => "it-IT" };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "utente" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: m.costi }) }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  storage: { from: () => ({ upload: async () => ({ error: null as null }) }) },
  functions: { invoke: m.invoke },
  from: (tabella: string) => {
    const q = {
      select: (colonne: string) => { m.letture(tabella, colonne); return q; }, eq: () => q, order: () => q, limit: () => q, in: () => q,
      insert: (riga: unknown) => { m.allega(tabella, riga); return q; },
      single: async () => ({ data: { id: "allegato" }, error: null as null }),
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: m.righe[tabella] ?? [], error: null }).then(ok),
    };
    return q;
  },
} }));
import { SmartDocumentImportModal } from "@/components/documenti/SmartDocumentImportModal";
import { SmartDocumentInboxDialog } from "@/components/documenti/SmartDocumentInboxDialog";

const SPIEGAZIONE = "L'ordine vale €2005,05, come il documento.";
const proposta = {
  entity_table: "purchase_orders", entity_id: "ordine-1", label: "OdA PO-1 · Fornitore · €2005,05", reasoning: SPIEGAZIONE, rank: 1,
  summary: { oda_number: "PO-1", supplier_name: "Fornitore", total_eur: 2005.05 },
  scores: { layer1_supplier: 1, layer2_heuristic: 0.8, layer3_ai: 0.9, combined: 0.88 },
};
beforeEach(() => { URL.createObjectURL = vi.fn(() => "blob:documento"); URL.revokeObjectURL = vi.fn(); });
afterEach(() => { cleanup(); vi.clearAllMocks(); m.costi = true; m.righe = {}; });

/** Il database dà gli ordini solo a chi vede i costi: qui ci sono comunque, per vedere se la pagina li chiede. */
async function apriArchivio(costi: boolean, ordini: unknown[] = [{ id: "ordine-1", total: 2005.05 }]) {
  m.costi = costi;
  m.righe = {
    document_analysis_results: [{ id: "analisi", doc_type: "ddt", status: "success", file_name: "bolla.pdf", created_at: null, related_entities: [propostaSenzaImporti(proposta)] }],
    purchase_orders: ordini,
  };
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><SmartDocumentInboxDialog open onOpenChange={vi.fn()} /></QueryClientProvider>);
  await screen.findByText("Collegamenti suggeriti");
}

it("l'archivio mostra il totale dell'ordine a chi vede i costi", async () => {
  await apriArchivio(true);
  expect(await screen.findByText("OdA PO-1 · Fornitore · €2005,05")).toBeInTheDocument();
  expect(screen.getByText("88%")).toBeInTheDocument();
  expect(m.letture).toHaveBeenCalledWith("purchase_orders", "id,total");
});

it("agli altri mostra la stessa proposta senza importo, e il totale non lo chiede nemmeno", async () => {
  await apriArchivio(false);
  expect(screen.getByText("OdA PO-1 · Fornitore")).toBeInTheDocument();
  expect(screen.getByText("88%")).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(/€|2005/);
  expect(m.letture.mock.calls.map(([tabella]) => tabella)).not.toContain("purchase_orders");
});

it("un ordine che nel frattempo non si legge più resta con l'etichetta senza importo, mai con «€0»", async () => {
  await apriArchivio(true, []);
  await waitFor(() => expect(m.letture).toHaveBeenCalledWith("purchase_orders", "id,total"));
  expect(screen.getByText("OdA PO-1 · Fornitore")).toBeInTheDocument();
  expect(document.body).not.toHaveTextContent("€");
});

it("chi allega vede la spiegazione dell'AI, ma sull'allegato resta scritta quella senza importi", async () => {
  m.invoke.mockImplementation(async (funzione: string) => ({ error: null, data: funzione === "document-ai-linker"
    ? { success: true, doc_type: "ddt", suggestions: [proposta], best_reasoning: SPIEGAZIONE, auto_executable: false, policy: { auto_execute_threshold: 0.9, always_confirm: true } }
    : { analysis_id: "analisi", doc_type: "ddt", classification_confidence: 0.9, parser_used: "ddt-ai-extract", next_action: { kind: "autoflow" }, status: "success", structured_fields: { mittente: "Fornitore" }, file: {} } }));
  render(<SmartDocumentImportModal open initialFile={new File(["pdf"], "bolla.pdf", { type: "application/pdf" })} onOpenChange={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Analizza e prepara importazione" }));
  fireEvent.click(await screen.findByRole("button", { name: "Vedi dati estratti" }));
  expect(await screen.findByText("OdA PO-1 · Fornitore · €2005,05")).toBeInTheDocument();
  expect(screen.getAllByText(SPIEGAZIONE)).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Allega" }));
  await waitFor(() => expect(m.allega).toHaveBeenCalledOnce());
  expect(m.allega).toHaveBeenCalledWith("entity_attachments", expect.objectContaining({ entity_id: "ordine-1", link_confidence: 0.88, user_confirmed: true, link_reasoning: SPIEGAZIONE_SENZA_IMPORTI }));
  // I collegamenti li legge tutta l'azienda: dei dati letti nel documento, prezzi compresi, non ci va niente.
  expect(JSON.stringify(m.allega.mock.calls)).not.toMatch(/ai_payload|2005|€/);
});
