import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import SettingsBilling from "@/pages/azienda/settings/SettingsBilling";

const db = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: db }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" } }) }));
vi.mock("@/contexts/BillingModeContext", () => ({ useBillingMode: () => ({ isNative: true }) }));
vi.mock("@/components/impostazioni/BarraImpostazioni", () => ({ BarraImpostazioni: (): null => null }));
vi.mock("@/components/billing/ItalaPlatformConnection", () => ({ ItalaPlatformConnection: (): null => null }));
vi.mock("@/components/billing/MassiveImportPanel", () => ({ MassiveImportPanel: (): null => null }));
vi.mock("@/components/billing/StoricoGiaRegistrato", () => ({ StoricoGiaRegistrato: (): null => null }));

type Risposta = { data: unknown[] | null; error: Error | null };
const filtri = vi.fn();
let programmi: Risposta | Promise<Risposta>;
let registro: Risposta;

beforeEach(() => {
  programmi = { data: [], error: null };
  registro = { data: [], error: null };
  filtri.mockClear();
  db.from.mockImplementation((tabella: string) => ({
    select() {
      const catena = {
        eq: () => catena,
        in: (colonna: string, valori: string[]) => { filtri(tabella, colonna, valori); return catena; },
        order: () => (tabella === "billing_integrations" ? programmi : { limit: () => registro }),
      };
      return catena;
    },
  }));
});
afterEach(cleanup);

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter><QueryClientProvider client={client}><SettingsBilling /></QueryClientProvider></MemoryRouter>);
}
const avviso = () => screen.queryByText(/Il programma collegato qui sotto resta collegato/);
const programma = (is_active: boolean) => ({ id: "fic", provider: "fattureincloud", created_at: "2026-01-01", is_active });

it("senza programmi collegati non dice che ce n'è uno", async () => {
  apri();
  await screen.findByText("Nessun log di sincronizzazione.");
  expect(avviso()).toBeNull();
});

it("con un programma attivo lo dice", async () => {
  programmi = { data: [programma(true)], error: null };
  apri();
  expect(await screen.findByText(/Il programma collegato qui sotto resta collegato/)).toBeInTheDocument();
});

it.each([
  ["il programma è disattivato", { data: [programma(false)], error: null }],
  ["la lettura fallisce", { data: null, error: new Error("rete") }],
  ["la lettura è ancora in corso", new Promise<Risposta>(() => {})],
])("non lo dice se %s", async (_caso, risposta) => {
  programmi = risposta as Risposta;
  apri();
  await screen.findByText("Nessun log di sincronizzazione.");
  expect(avviso()).toBeNull();
});

it("il registro chiede solo i programmi di fatturazione e parla in parole semplici", async () => {
  registro = { error: null, data: [{ id: "1", provider: "fattureincloud", action: "mark_paid", direction: "push", status: "error", executed_at: "2026-12-28T10:00:00Z" }] };
  apri();
  expect(await screen.findByText("Invio del saldo di una fattura")).toBeInTheDocument();
  expect(screen.getByText("Non riuscita")).toBeInTheDocument();
  expect(screen.queryByText(/mark_paid|push/)).toBeNull();
  const [, colonna, valori] = filtri.mock.calls.find(([tabella]) => tabella === "billing_sync_log")!;
  expect(colonna).toBe("provider");
  expect(valori).toContain("itala");
  expect(valori).not.toContain("email");
});

it("se il registro non si legge non dice che è vuoto", async () => {
  registro = { data: null, error: new Error("rete") };
  apri();
  expect(await screen.findByText("Non sono riuscito a leggere il registro. Riprova tra poco.")).toBeInTheDocument();
  expect(screen.queryByText("Nessun log di sincronizzazione.")).toBeNull();
});
