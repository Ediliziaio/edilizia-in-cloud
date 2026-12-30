import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import StoricoImpianto from "@/pages/azienda/StoricoImpianto";

const prova = vi.hoisted(() => ({ leggi: vi.fn(), mobile: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => prova.mobile }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "azienda" }, user: { id: "operatore" } }),
}));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ solaLettura: true }) }));
vi.mock("@/components/orders/TestataScheda", () => ({ TestataScheda: (): null => null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({
  useT: () => (s: string, v?: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k])),
  dateFnsCampo: (): undefined => undefined,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      is: vi.fn().mockReturnThis(),
      in: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      single: () => Promise.resolve({ data: { id: "i", marca: "Caldaia prova" } }),
      range(da: number, a: number) { return prova.leggi(tabella, da, a, this); },
    }),
  },
}));

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={["/impianto/i"]}><Routes>
      <Route path="/impianto/:impiantoId" element={<StoricoImpianto />} />
    </Routes></MemoryRouter>
  </QueryClientProvider>);
  return client;
}
afterEach(() => {
  cleanup();
  prova.leggi.mockReset();
  prova.mobile = false;
});

const errore = { error: new Error("dettagli privati") };
const ticket = { id: "t", subject: "Controllo", created_at: "2025-01-15T12:00:00Z", status: "risolto" };
const rapporto = { id: "r", ticket_id: "t", created_at: ticket.created_at, ore_lavoro: 2, firma_tecnico_url: "firma" };
const vuota = { data: [] as unknown[] };
function senzaNumeri() {
  for (const nome of ["Interventi totali", "Ore lavorate", "% Firmati", "Ultima attività", "Nessun intervento registrato", "Crea il primo intervento"]) {
    expect(screen.queryByText(nome)).toBeNull();
  }
  expect(screen.queryByText(/^\d+ record$/)).toBeNull();
  expect(screen.queryByText("dettagli privati")).toBeNull();
}

it.each([false, true])("non mostra zeri dopo errore e recupera lo storico vuoto (telefono %s)", async mobile => {
  prova.mobile = mobile;
  prova.leggi.mockResolvedValueOnce(errore).mockResolvedValue(vuota);
  apri();
  await screen.findByRole("alert");
  expect(screen.getAllByText("Caldaia prova").length).toBeGreaterThan(0);
  senzaNumeri();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await screen.findByText("Nessun intervento registrato");
  expect(screen.getByText("0 record")).toBeTruthy();
  expect(screen.getByText("Interventi totali")).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(prova.leggi.mock.calls[2][3].eq).toHaveBeenCalledWith("company_id", "azienda");
  expect(prova.leggi.mock.calls[2][3].eq).toHaveBeenCalledWith("impianto_id", "i");
});

it("scarta la prima pagina se la successiva fallisce", async () => {
  prova.leggi.mockResolvedValueOnce(vuota)
    .mockResolvedValueOnce({ data: Array.from({ length: 250 }, (_, i) => ({ ...rapporto, id: String(i) })) })
    .mockResolvedValueOnce(errore);
  apri();
  await screen.findByRole("alert");
  expect(prova.leggi.mock.calls[2].slice(0, 3)).toEqual(["rapportini_intervento", 250, 499]);
  senzaNumeri();
});

it("non calcola valori parziali se mancano i rapportini collegati tramite ticket", async () => {
  prova.leggi.mockResolvedValueOnce({ data: [ticket] }).mockResolvedValueOnce(vuota).mockResolvedValueOnce(errore);
  apri();
  await screen.findByRole("alert");
  expect(prova.leggi.mock.calls[2][3].in).toHaveBeenCalledWith("ticket_id", ["t"]);
  senzaNumeri();
});

it("calcola la percentuale sui rapportini e ritira i dati se l'aggiornamento fallisce", async () => {
  prova.leggi.mockResolvedValueOnce({ data: [ticket, { ...ticket, id: "t2", subject: "Altro" }] })
    .mockResolvedValueOnce({ data: [rapporto] }).mockResolvedValueOnce(vuota);
  const client = apri();
  await screen.findByText("2 record");
  expect(screen.getByText("100%")).toBeTruthy();
  expect(screen.getByText("Senza rapportino")).toBeTruthy();
  expect(screen.getByText("2.0h")).toBeTruthy();
  prova.leggi.mockResolvedValueOnce(vuota).mockResolvedValueOnce(errore);
  await act(async () => { await client.invalidateQueries({ queryKey: ["storico-rapportini-impianto"] }); });
  await screen.findByRole("alert");
  senzaNumeri();
  expect(screen.queryByText("100%")).toBeNull();
  expect(screen.queryByText("Controllo")).toBeNull();
});

it("non considera vuota una risposta senza righe né conferma di lettura", async () => {
  prova.leggi.mockResolvedValueOnce(vuota).mockResolvedValueOnce({ data: null, error: null });
  apri();
  await screen.findByRole("alert");
  senzaNumeri();
});

it("nasconde il vecchio conteggio mentre è in corso la rilettura", async () => {
  let completa!: (pagina: typeof vuota) => void;
  prova.leggi.mockResolvedValueOnce(vuota).mockResolvedValueOnce(vuota)
    .mockReturnValueOnce(new Promise(resolve => { completa = resolve; })).mockResolvedValueOnce(vuota);
  const client = apri();
  await screen.findByText("0 record");
  act(() => { void client.invalidateQueries({ queryKey: ["storico-rapportini-impianto"] }); });
  await screen.findByText("Caricamento…");
  senzaNumeri();
  completa(vuota);
  await screen.findByText("0 record");
});
