import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { FiscalSourceViewer } from "@/components/fatturazione/FiscalSourceViewer";
import { fiscalDocumentIssues, fiscalRows, type FiscalDocument } from "@/lib/fatturazione/fiscalWorkspace";

const mock = vi.hoisted(() => ({ read: vi.fn(), from: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/lib/fatturazione/leggiDocumentiIva", () => ({ leggiDocumentiIva: mock.read }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mock.from } }));
const documenti: FiscalDocument[] = [
  { id: "comune", origine: "nativa", numero: "DEMO-42", data_emissione: "2026-12-01", tipo: "fattura", stato: "emessa", imponibile_totale: 100, iva_totale: 22, totale_documento: 122, riepilogo_iva: [] },
  { id: "comune", origine: "importata", numero: "42", data_emissione: "2026-12-01", tipo: "fattura", stato: "emessa", imponibile_totale: 200, iva_totale: 44, totale_documento: 244, riepilogo_iva: [] },
];
beforeEach(() => { mock.read.mockReset().mockResolvedValue(documenti); mock.from.mockReset(); });
afterEach(cleanup);
function apri(origin?: "nativa" | "importata") {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter><FiscalSourceViewer id="comune" label="Apri sorgente" type="vendite" date="2026-12-01" origin={origin} /></MemoryRouter>
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Apri sorgente" }));
}
describe("Sorgenti IVA con lo stesso UUID in archivi diversi", () => {
  it("conserva due chiavi di riga distinte", () => {
    const righe = fiscalRows(documenti, []);
    expect(righe).toHaveLength(2); expect(new Set(righe.map(r => r.id)).size).toBe(2);
    expect(righe.map(r => r.origin)).toEqual(["nativa", "importata"]);
    expect(fiscalDocumentIssues(righe)).toHaveLength(2);
  });
  it.each(["nativa", "importata"] as const)("apre la fonte %s dalla lettura protetta", async origin => {
    apri(origin);
    const link = await screen.findByRole("link", { name: "Apri documento completo" });
    expect(link.getAttribute("href")).toBe(origin === "nativa" ? "/azienda/documenti/comune/dettaglio" : "/azienda/documenti/importata/comune");
    expect(screen.getByText("Totale documento").parentElement).toHaveTextContent(origin === "nativa" ? "122,00" : "244,00");
    expect(mock.from).not.toHaveBeenCalled();
  });
  it("non sceglie una fonte quando manca l'origine e l'UUID è ambiguo", async () => {
    apri();
    await screen.findByRole("button", { name: "Riprova caricamento" });
    expect(screen.queryByText("Totale documento")).toBeNull();
    expect(screen.queryByRole("link", { name: "Apri documento completo" })).toBeNull();
  });
});
