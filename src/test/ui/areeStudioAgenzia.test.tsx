import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AgenziaCliente from "@/pages/agenzia/AgenziaCliente";
import AgenziaClienti from "@/pages/agenzia/AgenziaClienti";
import AccountantOverview from "@/pages/accountant/AccountantOverview";

const finto = vi.hoisted(() => ({ rpc: vi.fn(), cambia: vi.fn() }));
vi.mock("@/hooks/useSEO", () => ({ useSEO: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" }, switchMultiCompany: finto.cambia }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: finto.rpc } }));
vi.mock("@/hooks/accountant/useAccountantPortalData", () => ({
  useAccountantFirm: () => ({ data: { id: "studio" } }),
  useAccountantCompanies: () => ({ data: [{ company_id: "a", company: { name: "Impresa Alfa" } }], isPending: false, isError: false }),
}));

const base = { logo_url: null as string | null, citta: null as string | null, propria: false, lead: 10, lead_prec: 5, lead_meta: 10, lead_google: 0, lead_sito: 0, lead_altri: 0, opportunita: 10, lavorate: 8, ferme: 2,
  ore_primo_contatto: 2, appuntamenti: 3, vendite: 1, vendite_prec: 1, valore_vendite: 5000, valore_vendite_prec: 5000, trattative_aperte: 4, spesa_meta: 100, spesa_google: 0, spesa_altro: 0,
  giorni_senza_lead: 0, meta_stato: "connected", lead_giorni: [{ giorno: "2026-12-01", lead: 4 }, { giorno: "2026-12-02", lead: 6 }] };
const clienti = [{ ...base, company_id: "a", nome: "Impresa Alfa", livello: "completo" }, { ...base, company_id: "b", nome: "Impresa Beta", livello: "senza_permesso" }, { ...base, company_id: "c", nome: "Impresa Gamma", livello: "completo" }];

function Dove() { return <><output aria-label="dove">{useLocation().pathname}</output><Link to="/agenzia/clienti/c">Passa a Gamma</Link></>; }
function apri(percorso: string) {
  return render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[percorso]}><Dove /><Routes>
    <Route path="/agenzia" element={<AgenziaClienti />} /><Route path="/agenzia/clienti/:companyId" element={<AgenziaCliente />} />
    <Route path="/commercialista/quadro" element={<AccountantOverview />} /><Route path="*" element={null} />
  </Routes></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => {
  sessionStorage.clear();
  finto.rpc.mockImplementation(async (nome: string) => ({ data: nome === "agenzia_riepilogo_clienti" ? clienti : [], error: null }));
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it("chi non ha dato il permesso compare senza numeri e dice quale permesso manca", async () => {
  apri("/agenzia");
  expect(await screen.findByText(/Dashboard marketing/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Apri il marketing di Impresa Beta" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Report di Impresa Beta" })).toBeNull();
});

it("se il cambio azienda non riesce non si entra nel cliente sbagliato", async () => {
  finto.cambia.mockResolvedValue(undefined);
  apri("/agenzia");
  fireEvent.click(await screen.findByRole("button", { name: "Apri il marketing di Impresa Alfa" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Apri il marketing di Impresa Alfa" })).toHaveProperty("disabled", false));
  expect(screen.getByLabelText("dove").textContent).toBe("/agenzia");

  finto.cambia.mockImplementation(async (id: string) => { sessionStorage.setItem("multi_company_selected", id); });
  fireEvent.click(screen.getByRole("button", { name: "Apri il marketing di Impresa Alfa" }));
  await waitFor(() => expect(screen.getByLabelText("dove").textContent).toBe("/azienda/marketing"));
});

it("il commento scritto per un cliente non passa nel report di un altro", async () => {
  apri("/agenzia/clienti/a");
  fireEvent.change(await screen.findByLabelText("Commento per il cliente"), { target: { value: "Solo per Alfa" } });
  fireEvent.click(screen.getByRole("link", { name: "Passa a Gamma" }));
  await screen.findByRole("heading", { name: "Impresa Gamma" });
  expect(screen.queryByText("Solo per Alfa")).toBeNull();
});

it("il report di un cliente senza permesso non si apre dall'indirizzo", async () => {
  apri("/agenzia/clienti/b");
  expect(await screen.findByText(/non è disponibile col tuo accesso/)).toBeTruthy();
  expect(finto.rpc).not.toHaveBeenCalledWith("agenzia_campagne_cliente", expect.anything());
});

it("lo studio vede cosa sistemare, o perché i numeri non ci sono", async () => {
  finto.rpc.mockResolvedValue({ data: [{ company_id: "a", emesse: 1, emesse_imponibile: 100, emesse_iva: 22, emesse_imponibile_prec: 0, ricevute: 0, ricevute_imponibile: 0, ricevute_iva: 0, bozze: 0, scartate: 1,
    da_contabilizzare: 0, possibili_doppioni: 0, incassi_scaduti: 0, pagamenti_scaduti: 0, iva_periodicita: "mensile", iva_regime: "ordinario" }], error: null });
  apri("/commercialista/quadro");
  const avviso = await screen.findByRole("link", { name: /1 fattura scartata dallo SdI/ });
  expect(avviso.getAttribute("href")).toContain("/azienda/documenti?sdi=scartata&");
  cleanup();
  finto.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "x" } });
  apri("/commercialista/quadro");
  expect(await screen.findByText(/non sono ancora attivi/, undefined, { timeout: 4000 })).toBeTruthy();
});

it("la vista Budget limita anche il CSV e i numeri, il reset mantiene il periodo", async () => {
  const csv = await import("@/components/shared/import-wizard/scaricaRighe");
  const scarica = vi.spyOn(csv, "scaricaCsv").mockImplementation(() => {});
  const senzaSpesa = { ...clienti[2], spesa_meta: 0 };
  finto.rpc.mockImplementation(async (nome: string) => ({ data: nome === "agenzia_riepilogo_clienti" ? [clienti[0], clienti[1], senzaSpesa] : [], error: null }));
  try {
    apri("/agenzia?vista=budget&periodo=mese-scorso");
    const esporta = await screen.findByRole("button", { name: /Esporta per Excel/ });
    await waitFor(() => expect(esporta.hasAttribute("disabled")).toBe(false));
    expect(screen.getByLabelText("Numeri dei clienti filtrati").textContent).toContain("1 cliente");
    fireEvent.click(esporta);
    expect(scarica.mock.calls[0][1]).toContain("Impresa Alfa");
    expect(scarica.mock.calls[0][1]).not.toMatch(/Impresa (Beta|Gamma)/);
    fireEvent.click(screen.getByRole("button", { name: "Azzera filtri" }));
    expect(screen.getByLabelText("Numeri di tutti i clienti").textContent).toContain("2 clienti");
    expect((screen.getByLabelText("Periodo") as HTMLSelectElement).value).toBe("mese-scorso");
    fireEvent.click(esporta);
    expect(scarica.mock.calls[1][1]).toContain("Impresa Gamma");
    expect(scarica.mock.calls[1][1]).not.toContain("Impresa Beta");
  } finally { scarica.mockRestore(); }
});
