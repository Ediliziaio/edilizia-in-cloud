import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import ControlloGestione from "@/pages/azienda/ControlloGestione";

const stato = vi.hoisted(() => ({ loading: false, failed: false, retry: vi.fn(), bank: true, mobile: false }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({
  canViewControlloGestione: true, canViewBankBalances: stato.bank, isLoading: stato.loading,
}) }));
vi.mock("@/hooks/useFeatureFlags", () => ({ useFeatureFlags: () => ({
  isFeatureEnabled: () => true, isLoading: false, featureLoadFailed: stato.failed, retryFeatures: stato.retry,
}) }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => stato.mobile }));
vi.mock("@/components/dashboard/DashboardSelectorBar", () => ({ DashboardSelectorBar: (): null => null }));
vi.mock("@/components/controllo-gestione/ui/EsportaMenu", () => ({ EsportaMenu: (): null => null }));
vi.mock("@/components/controllo-gestione/FilterBar", () => ({ FilterBar: (): null => null }));
vi.mock("@/components/controllo-gestione/tabs/TabDashboard", () => ({ TabDashboard: () => <div>TabDashboard</div> }));
// Carica i moduli veri ma non esegue le loro query. Il test copre URL, export e permessi.
vi.mock("@/lib/lazyWithRetry", async (original) => {
  const {lazyWithRetry} = await original<typeof import("@/lib/lazyWithRetry")>();
  return {lazyWithRetry: (load: () => Promise<{ default: { name: string } }>) => lazyWithRetry(async () => {
    const mod = await load();
    return { default: () => <div>{mod.default.name}</div> };
  })};
});
afterEach(() => {
  cleanup();
  Object.assign(stato, { loading: false, failed: false, bank: true, mobile: false });
});
function apri(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><MemoryRouter initialEntries={["/azienda/controllo-gestione/" + path]}><ControlloGestione /></MemoryRouter></QueryClientProvider>);
}
it.each([
  ["dashboard", "TabDashboard"], ["ce", "TabCERiclassificato"], ["sp", "TabStatoPatrimoniale"],
  ["cash-flow", "TabCashFlow"], ["pfn-debiti", "TabPFNDebiti"], ["commesse", "TabCommesse"],
  ["prodotti", "TabProdotti"], ["budget", "TabBudget"], ["indici", "TabIndiciAvanzati"],
  ["health", "TabHealthCheck"], ["piano", "TabPianoIndustriale"], ["rating", "TabRatingBancario"],
  ["pacchetto-banca", "TabPacchettoBanca"], ["configurazione", "CategorieCassaConfig"],
])("apre il percorso %s", async (path, nome) => {
  apri(path);
  expect(await screen.findByText(nome, {}, {timeout: 20000})).toBeInTheDocument();
}, 25000);
it("segnala il caricamento mentre verifica i permessi", () => {
  stato.loading = true;
  apri("ce");
  expect(screen.getByRole("status")).toHaveTextContent("Caricamento");
});
it("permette di riprovare la lettura delle funzionalità", () => {
  stato.failed = true;
  apri("ce");
  fireEvent.click(screen.getByRole("button", {name:/riprova/i}));
  expect(stato.retry).toHaveBeenCalledOnce();
});
it("applica il permesso sui saldi anche al PDF", () => {
  stato.bank = false;
  apri("pacchetto-banca");
  expect(screen.getByText(/Saldi bancari/)).toBeInTheDocument();
});
it("conserva il comportamento mobile dei percorsi solo desktop", () => {
  stato.mobile = true;
  apri("sp");
  expect(screen.getByText(/schermi più grandi/)).toBeInTheDocument();
  expect(screen.getByText("TabDashboard")).toBeInTheDocument();
});

it("apre le commesse all’ingresso senza il permesso sui saldi", async () => {
  stato.bank = false;
  apri("");
  expect(await screen.findByText("TabCommesse")).toBeInTheDocument();
});
