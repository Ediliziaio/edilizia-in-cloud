/**
 * Una fonte che non risponde si vede: l'avviso sulla merce non fatturata non sparisce (A14) e
 * il conto economico da stampare non esce con le voci di fase mancanti (A13).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  merce: {} as Record<string, unknown>, rileggi: vi.fn(), dossier: vi.fn(), toast: vi.fn(), anteprima: vi.fn(), importi: true, riservati: undefined as boolean | undefined, stampa: vi.fn((..._dati: unknown[]) => "<p></p>"),
}));
const ok = (data: unknown) => ({ data, isSuccess: true, isError: false, isLoading: false, isFetching: false, isPending: false, isEnabled: true, refetch: vi.fn() });
vi.mock("sonner", () => ({ toast: { error: m.toast, success: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const k of ["select", "eq", "is", "in"]) q[k] = () => q;
  q.maybeSingle = () => Promise.resolve({ data: null, error: null });
  return { supabase: { from: () => q } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "A" }, user: { id: "u" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, canViewCosts: true, canViewMargins: true, canViewOrderAmounts: m.importi }) }));
vi.mock("@/hooks/useOrderEconomicsBase", () => ({ useOrderEconomicsBase: () => ({
  actual: { revenue: 1000, baseRevenue: 1000, approvedVariations: 0, purchases: 300, warehouseMaterials: 0, labor: 0, commissions: 0,
    mileageReimbursements: 0, errors: 0, directCosts: 0, costs: 300, margin: 700, marginPct: 70, pendingMileageReimbursementsCount: 0 },
  quality: { status: "ready", label: "", issues: [] as never[], canShowMargin: true }, vehicleCosts: { vehiclesUsed: 0, vehiclesWithoutCost: 0 },
  vehicleCostsError: false, isPending: false, isError: false, employees: [] as never[] }) }));
vi.mock("@/hooks/useCostoPrevistoCommessa", () => ({ useCostoPrevistoCommessa: () => ({
  fonti: { phases: [] as never[], materials: [] as never[], allAssignments: [] as never[], vociPreviste: [] as never[] }, previsto: { materiali: 800, manodopera: 0, ditte: 0 }, costo: 800,
  lavorazioniSenzaPrevisto: 0, senzaFaseIncompleto: false, isLoading: false, isError: false }) }));
vi.mock("@/hooks/useCostiDirettiPerTipo", () => ({ leggiSalIncluso: vi.fn(), scartoDiretti: () => 0,
  useCostiDirettiPerTipo: () => ok({}), useCostiDirettiPerVoce: () => ({ ...ok({}), personale: [] as never[] }) }));
vi.mock("@/hooks/useMerceDaFatturare", () => ({ useMerceDaFatturare: () => ({ ...m.merce, refetch: m.rileggi }) }));
vi.mock("@/hooks/useImpegniAcquisti", () => ({ useImpegniAcquisti: () => ok({ impegno: 0, registrato: 300, dateOrdini: [], dettaglio: [] }) }));
vi.mock("@/hooks/useOrderControlTasks", () => ({ useOrderControlTasks: () => ({ controls: [] as never[], controlsToCreate: [] as never[], isError: false, isLoading: false }) }));
vi.mock("@/hooks/controlloGestione/useCompanyStructure", () => ({ useCompanyStructure: () => ok(undefined) }));
vi.mock("@/components/orders/QuadroPagamentiCommessa", () => ({ useQuadroPagamenti: () => ok(null) }));
vi.mock("@/lib/orders/dossierEconomico", () => ({ caricaDossierEconomico: m.dossier }));
vi.mock("@/lib/orders/contoEconomicoHtml", () => ({ htmlContoEconomico: m.stampa }));
vi.mock("@/components/shared/PrintPreviewModal", () => ({ PrintPreviewModal: m.anteprima }));
vi.mock("@/components/orders/ContoEconomicoMacroVoci", () => ({ ContoEconomicoMacroVoci: () => null as null }));
vi.mock("@/components/orders/PrevisioneFineLavori", () => ({
  PrevisioneFineLavori: (p: { ricaviRiservati?: boolean; dettagliTotali: { costi: React.ReactNode; ricavi: React.ReactNode } }) => {
    m.riservati = p.ricaviRiservati;
    return <div>{p.dettagliTotali.costi}<section aria-label="Ricavi">{p.dettagliTotali.ricavi}</section></div>;
  } }));
vi.mock("@/components/orders/BarraControlliCommessa", () => ({
  BarraControlliCommessa: (p: { avvisi: string[] }) => <ul aria-label="Avvisi">{p.avvisi.map((a) => <li key={a}>{a}</li>)}</ul> }));

import { OrderEconomicsSummary } from "@/components/orders/OrderEconomicsSummary";

const FRASE = "Controllo merce non fatturata non disponibile";
const apri = () => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <OrderEconomicsSummary orderId="o" totalAmount={1000} vatRate={22} items={[]} collectedAmount={0} avanzamentoPct={20} />
  </MemoryRouter></QueryClientProvider>);
afterEach(() => { cleanup(); vi.clearAllMocks(); m.importi = true; });

it("merce non fatturata: se la lettura fallisce lo dice e permette di riprovare", () => {
  m.merce = { data: undefined, isError: true };
  apri();
  expect(screen.getByRole("list", { name: "Avvisi" }).textContent).toContain(FRASE);
  const avviso = screen.getByRole("alert");
  expect(avviso.textContent).toContain(FRASE);
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(m.rileggi).toHaveBeenCalledOnce();
});
it("merce non fatturata: senza errore nessun avviso di controllo mancante", () => {
  m.merce = { data: { importo: 0, bolle: 0, righeSenzaValore: 0, importoFuori: 0, bolleFuori: 0 }, isError: false };
  const { container } = apri();
  expect(container.textContent).not.toContain(FRASE);
});
it.each([[true, "1.000,00 €"], [false, "—"]])("il contratto iniziale si vede solo con «Venduto e importi» (%s)", async (importi, atteso) => {
  m.importi = importi; m.merce = { data: undefined, isError: false };
  m.dossier.mockResolvedValue({ ordine: { codice: "C-1" } });
  apri();
  expect(screen.getByRole("region", { name: "Ricavi" }).textContent!.replace(/\u00a0/g, " ").replace("1000,00", "1.000,00")).toContain(`Contratto iniziale ${atteso}`);
  expect(m.riservati).toBe(!importi);
  // Il documento da stampare segue la stessa regola.
  const scarica = screen.getByRole("button", { name: "Scarica conto economico" }) as HTMLButtonElement;
  await waitFor(() => expect(scarica.disabled).toBe(false));
  fireEvent.click(scarica);
  await waitFor(() => expect(m.stampa).toHaveBeenCalledOnce());
  expect(m.stampa.mock.calls[0][2]).toMatchObject({ importiRiservati: !importi });
});
it("dati di fase in errore: nessun documento, messaggio con «Riprova» che rilegge", async () => {
  m.merce = { data: undefined, isError: false };
  m.dossier.mockRejectedValue(new Error("errore 500"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  apri();
  const scarica = screen.getByRole("button", { name: "Scarica conto economico" }) as HTMLButtonElement;
  await waitFor(() => expect(scarica.disabled).toBe(false));
  fireEvent.click(scarica);
  await waitFor(() => expect(m.toast).toHaveBeenCalledOnce());
  const [testo, opzioni] = m.toast.mock.calls[0];
  expect(testo).toBe("Conto economico non generato: alcuni dati non sono stati letti.");
  expect(opzioni.action.label).toBe("Riprova");
  expect(m.anteprima).not.toHaveBeenCalled();
  opzioni.action.onClick();
  await waitFor(() => expect(m.dossier).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(2));
  expect(m.anteprima).not.toHaveBeenCalled();
});

it("conserva il conto durante il refresh e lo nasconde se cambiano i permessi", () => {
  const client = new QueryClient();
  const vista = (stato: "attesa" | "pronto") => (
    <QueryClientProvider client={client}><MemoryRouter>
      <OrderEconomicsSummary orderId="o" totalAmount={1000} vatRate={22} items={[]} collectedAmount={0} avanzamentoPct={20}
        letturaConto={{ stato, ambitoEconomico: "A", aggiorna: vi.fn(async () => {}) }} />
    </MemoryRouter></QueryClientProvider>
  );
  const { rerender } = render(vista("pronto"));
  const ricavi = screen.getByRole("region", { name: "Ricavi" });
  rerender(vista("attesa"));
  expect(screen.getByRole("region", { name: "Ricavi" })).toBe(ricavi);
  m.importi = false;
  rerender(vista("attesa"));
  expect(screen.queryByRole("region", { name: "Ricavi" })).toBeNull();
});
