import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OperationalControlPage from "@/pages/azienda/whatsapp/OperationalControlPage";

const scenario = vi.hoisted(() => ({
  others: true, read: true, fail: false, queue: true, signals: false, update: vi.fn(),
  from: vi.fn(), eq: vi.fn(), range: vi.fn(),
}));
vi.mock("@/hooks/useWhatsAppAccess", () => ({ useWhatsAppAccess: () => ({ key: "utente", queue: scenario.queue }) }));
vi.mock("@/hooks/useWorkReportAuthorization", () => ({ useWorkReportAuthorization: () => ({ others: scenario.others }) }));
vi.mock("@/hooks/useOrderAuthorization", () => ({ useOrderAuthorization: () => ({ read: scenario.read }) }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewOrders: true }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" } }) }));
vi.mock("@/hooks/whatsapp/useWhatsAppNumbers", () => ({
  useWhatsAppNumbersByPurpose: () => ({ byPurpose: { bot_operativo: [] as unknown[] } }),
  normalizeWAOperationalSettings: () => ({}),
}));
vi.mock("@/pages/azienda/whatsapp/CarichiDaRegistrareCard", () => ({ default: (): null => null }));
vi.mock("@/components/whatsapp/WhatsAppOperationsReview", () => ({ WhatsAppOperationsReview: (): null => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: scenario.from } }));

function Posizione() {
  const { pathname, search } = useLocation();
  return <output>{pathname}{search}</output>;
}
function monta() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter><OperationalControlPage /><Posizione /></MemoryRouter></QueryClientProvider>);
}

beforeEach(() => {
  vi.clearAllMocks();
  scenario.others = scenario.read = true;
  scenario.fail = scenario.signals = false;
  scenario.queue = true;
  scenario.from.mockImplementation((table: string) => {
    const chain = {
      select: vi.fn().mockReturnThis(), eq: scenario.eq.mockReturnThis(), is: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
      update: scenario.update.mockImplementation(() => ({
        eq: scenario.eq.mockReturnThis(),
        select: async () => ({ data: [{ id: "s1" }] }),
      })),
      limit: () => Promise.resolve({ data: table === "cantiere_segnalazioni" && scenario.signals
        ? ["aperta", "risolta", "archiviata"].map(stato => ({ id: "s1", stato, descrizione: "Caso " + stato }))
        : [] }),
      range: scenario.range.mockImplementation((start: number, end: number) => {
        if (table !== "campo_rapportini" || scenario.fail) return Promise.resolve({ error: new Error("offline") });
        return Promise.resolve({ count: 8, data: Array.from({ length: 8 }, (_, i) => ({
          id: "r" + i, data_lavoro: "2025-12-30", descrizione_lavori: "Posa " + i,
          ore_lavorate: 8, presenze: [{ ore: 8 }, { ore: 6 }],
        })).slice(start, end + 1) });
      }),
    };
    return chain;
  });
});
afterEach(cleanup);

it("filtra prima di paginare e apre il dettaglio del mese corretto senza approvare direttamente", async () => {
  monta();
  expect(await screen.findByText("Posa 0")).toBeTruthy();
  expect(scenario.eq).toHaveBeenCalledWith("company_id", "azienda");
  expect(scenario.eq).toHaveBeenCalledWith("source", "whatsapp");
  expect(scenario.eq).toHaveBeenCalledWith("stato", "inviato");
  expect(scenario.range).toHaveBeenCalledWith(0, 6);
  expect(screen.queryByText("Posa 7")).toBeNull();
  expect(screen.queryByRole("button", { name: "Approva" })).toBeNull();
  fireEvent.click(screen.getByText("Successiva"));
  expect(await screen.findByText("Posa 7")).toBeTruthy();
  expect(scenario.range).toHaveBeenCalledWith(7, 13);
  fireEvent.click(screen.getByText("Apri il rapportino"));
  expect(screen.getByText("/azienda/ordini?tab=rapportini&rap_periodo=mese&rap_mese=2025-12&rap_id=r7")).toBeTruthy();
});

it("limita la query all'autore quando non può vedere i rapportini altrui", async () => {
  scenario.others = false;
  monta();
  await screen.findByText("Posa 0");
  expect(scenario.eq).toHaveBeenCalledWith("user_id", "utente");
});

it("non carica i rapportini se manca l'accesso alle commesse", async () => {
  scenario.read = false;
  monta();
  await screen.findByText("Nessuna segnalazione aperta");
  expect(scenario.from).not.toHaveBeenCalledWith("campo_rapportini");
});

it("un errore non indica una coda vuota", async () => {
  scenario.fail = true;
  monta();
  expect((await screen.findByRole("alert")).textContent).toContain("Dati non disponibili");
  expect(screen.queryByText("Nessun rapportino WhatsApp in attesa di approvazione.")).toBeNull();
});

it("chiude la segnalazione solo nello stato letto e usa il valore previsto dal database", async () => {
  scenario.signals = true;
  monta();
  await screen.findByText("Caso aperta");
  expect(screen.queryByText("Caso risolta")).toBeNull();
  expect(screen.queryByText("Caso archiviata")).toBeNull();
  fireEvent.click(screen.getByText("Chiudi"));
  await waitFor(() => expect(scenario.update).toHaveBeenCalledWith(expect.objectContaining({ stato: "risolta" })));
  expect(scenario.eq).toHaveBeenCalledWith("stato", "aperta");
});

it("chi legge senza gestire la coda non ha il tasto di chiusura", async () => {
  scenario.signals = true;
  scenario.queue = false;
  monta();
  await screen.findByText("Caso aperta");
  expect(screen.queryByText("Chiudi")).toBeNull();
});
