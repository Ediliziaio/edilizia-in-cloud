import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import AnagraficaDetail from "@/pages/azienda/fatturazione/AnagraficaDetail";

const leggi = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      range: vi.fn().mockReturnThis(),
      abortSignal() { return leggi(tabella, this); },
    }),
  },
}));
const scheda = vi.hoisted(() => ({ assente: false, refetch: vi.fn() }));
vi.mock("@/hooks/useAnagraficheNative", () => ({
  useAnagraficaNative: () => scheda.assente ? { data: null as unknown, isEnabled: true, isLoading: false, refetch: scheda.refetch } : ({ data: { id: "a", ragione_sociale: "Cliente", fatturato_totale: 1000, numero_fatture: 1 } }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: true }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/hooks/useUfficiPa", () => ({ useUfficiPa: () => ({ tutti: [] as string[] }) }));
vi.mock("@/components/orders/TestataScheda", () => ({ TestataScheda: (): null => null }));
vi.mock("@/components/clients/DatiFiscaliClienteDialog", () => ({ DatiFiscaliClienteDialog: (): null => null }));
vi.mock("@/components/clients/UfficiPaCard", () => ({ UfficiPaCard: (): null => null }));
vi.mock("@/lib/clienti/clienteFiscale", () => ({
  etichettaTipoCliente: () => "Persona", formDaAnagrafica: () => ({}),
}));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, v?: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k])),
}));
vi.mock("@/lib/formatters", () => ({ formatCurrency: (n: number) => "EUR " + n }));

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={["/clienti/a"]}><Routes>
      <Route path="/clienti/:id" element={<AnagraficaDetail />} />
    </Routes></MemoryRouter>
  </QueryClientProvider>);
  return client;
}
afterEach(() => { cleanup(); leggi.mockReset(); scheda.assente = false; });
it("per una scheda non disponibile termina il caricamento e permette di riprovare", () => {
  scheda.assente = true;
  leggi.mockResolvedValue(pagina([]));
  apri();
  expect(screen.getByRole("alert")).toHaveTextContent("Anagrafica non disponibile");
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(scheda.refetch).toHaveBeenCalledOnce();
});
type Pagina = { data: unknown[] | null; count: number | null; error: { message: string } | null };
const pagina = (data: unknown[], count: number | null = data.length): Pagina => ({ data, count, error: null });
const errore: Pagina = { data: null, error: { message: "errore" }, count: null };
const doc = { id: "d", tipo: "fattura" };
const movimento = { id: "m", importo: 40, data_movimento: "2026-01-01" };
const kpi = (nome: string) => screen.getByText(nome).nextElementSibling?.textContent;
function verificaSospesi() {
  expect(kpi("Pagato")).toBe("—");
  expect(kpi("Saldo aperto")).toBe("—");
  expect(screen.queryByText("Posizione finanziaria:")).toBeNull();
  expect(screen.queryByText("Movimenti (0)")).toBeNull();
}

it("mostra zero solo dopo una lettura vuota confermata, anche dopo Riprova", async () => {
  leggi.mockResolvedValueOnce(errore).mockResolvedValueOnce(pagina([]));
  apri();
  expect(screen.getByRole("status")).toBeTruthy();
  verificaSospesi();
  expect((await screen.findByRole("alert")).textContent).toContain("Documenti non disponibili");
  fireEvent.keyDown(screen.getByRole("tab", { name: "Fatture" }), { key: "Enter" });
  expect(screen.queryByText("Nessuna fattura")).toBeNull();
  verificaSospesi();
  fireEvent.click(screen.getByText("Riprova"));
  await screen.findByText("Nessuna fattura");
  expect(screen.getByText("Movimenti (0)")).toBeTruthy();
  expect(kpi("Pagato")).toBe("EUR 0");
  expect(leggi).toHaveBeenCalledTimes(2);
});

it.each([
  [pagina([doc], 2), errore],
  [pagina([doc], 2), pagina([], 2)],
  [pagina([doc], 2), pagina([doc], 2)],
  [pagina([doc], 2), pagina([{ id: "b" }], 3)],
  [pagina([], null), null],
])("rifiuta pagine di documenti incomplete o incoerenti %#", async (prima, seconda) => {
  leggi.mockResolvedValueOnce(prima).mockResolvedValueOnce(seconda);
  apri();
  await screen.findByText("Documenti non disponibili");
  verificaSospesi();
  expect(screen.getByText("Fatture")).toBeTruthy();
  expect(leggi.mock.calls.every(([nome]) => nome === "documenti_fiscali_elenco")).toBe(true);
});

it.each([errore, pagina([movimento], 2), pagina([{ id: "altro", importo: null }], 2)])(
  "conserva i documenti senza sommare movimenti incompleti %#", async (ultima) => {
    leggi.mockResolvedValueOnce(pagina([doc, { id: "b", tipo: "ddt" }]))
      .mockResolvedValueOnce(pagina([movimento], 2)).mockResolvedValueOnce(ultima);
    apri();
    await screen.findByText("Movimenti non disponibili");
    expect(screen.getByText("Fatture (1)")).toBeTruthy();
    expect(screen.getByText("DDT (1)")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Movimenti" }), { key: "Enter" });
    expect(screen.queryByText("Nessun movimento")).toBeNull();
    verificaSospesi();
  },
);

it("legge oltre 50 documenti e 500 movimenti, ripartendo dalle righe effettivamente ricevute", async () => {
  const docs = Array.from({ length: 101 }, (_, i) => ({ ...doc, id: "d" + i }));
  const mov = Array.from({ length: 501 }, (_, i) => ({ ...movimento, id: "m" + i, importo: 1 }));
  leggi.mockResolvedValueOnce(pagina(docs.slice(0, 50), 101)).mockResolvedValueOnce(pagina(docs.slice(50), 101))
    .mockResolvedValueOnce(pagina(mov.slice(0, 500), 501)).mockResolvedValueOnce(pagina(mov.slice(500), 501))
    .mockResolvedValueOnce(pagina([movimento]));
  apri();
  await screen.findByText("Movimenti (502)");
  expect(screen.getByText("Fatture (101)")).toBeTruthy();
  expect(kpi("Pagato")).toBe("EUR 541");
  expect(kpi("Saldo aperto")).toBe("EUR 459");
  const richieste = leggi.mock.calls.map(([, q]) => q);
  for (const q of richieste) {
    expect(q.eq).toHaveBeenCalledWith("company_id", "azienda");
    expect(q.select).toHaveBeenCalledWith(expect.any(String), { count: "exact" });
    expect(q.order).toHaveBeenLastCalledWith("id", { ascending: false });
  }
  expect(richieste[0].is).toHaveBeenCalledWith("deleted_at", null);
  expect(richieste[0].eq).toHaveBeenCalledWith("anagrafica_id", "a");
  expect(richieste[1].range).toHaveBeenCalledWith(50, 549);
  expect(richieste[2].in).toHaveBeenCalledWith("documento_id", docs.slice(0, 100).map(d => d.id));
  expect(richieste[3].range).toHaveBeenCalledWith(500, 999);
  expect(richieste[4].in).toHaveBeenCalledWith("documento_id", ["d100"]);
});

it("nasconde il vecchio saldo durante e dopo un aggiornamento fallito", async () => {
  let termina!: (v: typeof errore) => void;
  leggi.mockResolvedValueOnce(pagina([doc])).mockResolvedValueOnce(pagina([movimento]))
    .mockReturnValueOnce(new Promise(resolve => { termina = resolve; }));
  const client = apri();
  await screen.findByText("Movimenti (1)");
  expect(kpi("Saldo aperto")).toBe("EUR 960");
  act(() => { void client.invalidateQueries({ queryKey: ["movimenti-cassa"] }); });
  await screen.findByRole("status");
  verificaSospesi();
  termina(errore);
  await screen.findByRole("alert");
  verificaSospesi();
});
