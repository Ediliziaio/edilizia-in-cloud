// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import ChiusuraIntervento from "@/pages/azienda/ChiusuraIntervento";

const leggi = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" }, effectiveCompany: { id: "azienda" } }) }));
vi.mock("@/hooks/useTicketsAuthorization", () => ({ useTicketsAuthorization: () => ({ chiudi: true }) }));
vi.mock("@/hooks/useInterventiAuthorization", () => ({ useInterventiAuthorization: () => ({ chiudi: true }) }));
vi.mock("@/hooks/useManutenzioneAuthorization", () => ({ useManutenzioneAuthorization: () => ({ programma: false }) }));
vi.mock("@/components/firma/FirmaDigitaleCanvas", () => ({ FirmaDigitaleCanvas: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from: (tabella: string) => ({
    select() { return this; },
    eq() { return this; },
    single: async () => ({ data: { id: "t1", tipo: "intervento", subject: "Prova" } }),
    order: () => leggi(tabella),
  }),
} }));

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={["/chiudi/t1"]}><Routes>
      <Route path="/chiudi/:id" element={<ChiusuraIntervento />} />
    </Routes></MemoryRouter>
  </QueryClientProvider>);
  return client;
}
afterEach(() => { cleanup(); leggi.mockReset(); });

it("attende il risultato prima di dichiarare che mancano rapportini", async () => {
  let rispondi!: (risposta: { data: unknown[] }) => void;
  leggi.mockReturnValue(new Promise(resolve => { rispondi = resolve; }));
  apri();
  const avanti = await screen.findByRole("button", { name: "Avanti" });
  expect(avanti).toBeDisabled();
  expect(screen.queryByText(/Nessun rapportino/)).toBeNull();
  expect(screen.getByText(/Caricamento rapportini/)).toBeInTheDocument();
  rispondi({ data: [] });
  expect(await screen.findByText(/Nessun rapportino/)).toBeInTheDocument();
  expect(avanti).toBeEnabled();
});

it.each([{ error: { message: "errore riservato" } }, { data: null }])("distingue l'errore dalla lista vuota e consente di riprovare", async risposta => {
  leggi.mockResolvedValueOnce(risposta).mockResolvedValueOnce({ data: [{ id: "r1", numero: 1, stato: "bozza" }] });
  apri();
  const avanti = await screen.findByRole("button", { name: "Avanti" });
  expect(avanti).toBeDisabled();
  expect(screen.queryByText(/Nessun rapportino|errore riservato/)).toBeNull();
  fireEvent.click(await screen.findByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("1 rapportino esistente")).toBeInTheDocument();
  expect(avanti).toBeEnabled();
  expect(leggi).toHaveBeenCalledTimes(2);
});

it("blocca il passaggio alla firma anche se la rilettura fallisce dopo il riepilogo", async () => {
  leggi.mockResolvedValueOnce({ data: [] }).mockResolvedValueOnce({ error: { message: "errore" } });
  const client = apri();
  await screen.findByText(/Nessun rapportino/);
  fireEvent.click(screen.getByRole("button", { name: "Avanti" }));
  await client.invalidateQueries({ queryKey: ["rapportini-chiusura"] });
  expect(await screen.findByRole("alert")).toHaveTextContent("Rapportini non disponibili");
  expect(screen.getByRole("button", { name: "Avanti — Firma" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Indietro" }));
  expect(screen.queryByText(/Nessun rapportino/)).toBeNull();
});
