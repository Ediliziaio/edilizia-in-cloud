import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TabSelezioni } from "@/pages/azienda/personale/tabs/TabSelezioni";

const db = vi.hoisted(() => ({ candidati: vi.fn(), report: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from(tabella: string) {
      if (!["hr_talent_candidates", "hr_talent_reports"].includes(tabella)) throw Error(tabella);
      const order = tabella === "hr_talent_candidates" ? db.candidati : db.report;
      return { select: () => ({ eq: () => ({ order }) }) };
    },
  },
}));
// Rende visibili le voci passate alla testata della pagina Candidati.
vi.mock("@/components/shared/PaginaAzienda", () => ({
  ComandiPagina: ({ azioni, altre }: { azioni: ReactNode; altre?: { etichetta: string }[] }) =>
    <>{azioni}{altre?.map(({ etichetta }) => <span key={etichetta}>{etichetta}</span>)}</>,
}));

const candidati = ["completed", "completed", "invited"].map((status, i) => ({
  id: String(i), nome: "Prova", cognome: String(i), status, created_at: "2026-03-01",
}));
const mancanti = /Genera \d+ report mancanti/;
let client: QueryClient;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  db.candidati.mockResolvedValue({ data: candidati });
  db.report.mockResolvedValue({ data: [] });
});
afterEach(() => { cleanup(); client.clear(); vi.resetAllMocks(); });

function apri(embedded: boolean) {
  render(<QueryClientProvider client={client}><TabSelezioni embedded={embedded} /></QueryClientProvider>);
}

it.each([true, false])("non conta i report durante un errore di lettura (embedded=%s)", async (embedded) => {
  db.report.mockResolvedValue({ error: new Error("lettura fallita") });
  apri(embedded);
  await screen.findByText(/Errore nel caricamento delle selezioni/);
  expect(screen.queryByText(mancanti)).not.toBeInTheDocument();
});

it("attende i report e ripristina il conteggio dopo una rilettura riuscita", async () => {
  let rispondi!: () => void;
  db.report.mockImplementationOnce(() => new Promise(resolve => {
    rispondi = () => resolve({ data: [] });
  }));
  client.setQueryData(["hr-talent-candidates", "azienda"], candidati);
  apri(true);
  expect(screen.queryByText(mancanti)).not.toBeInTheDocument();
  rispondi();
  await screen.findByText("Genera 2 report mancanti");

  db.candidati.mockResolvedValueOnce({ error: new Error("lettura fallita") });
  fireEvent.click(screen.getByText("Aggiorna"));
  await screen.findByText(/Errore nel caricamento delle selezioni/);
  expect(screen.queryByText(mancanti)).not.toBeInTheDocument();
  fireEvent.click(screen.getByText("Aggiorna"));
  await screen.findByText("Genera 2 report mancanti");
});

it("nasconde il conteggio in memoria durante un aggiornamento e lo rimuove se non serve più", async () => {
  apri(true);
  await screen.findByText("Genera 2 report mancanti");
  let rispondi!: () => void;
  db.candidati.mockImplementationOnce(() => new Promise(resolve => {
    rispondi = () => resolve({ data: [] });
  }));
  fireEvent.click(screen.getByText("Aggiorna"));
  await waitFor(() => expect(screen.queryByText(mancanti)).not.toBeInTheDocument());
  rispondi();
  await screen.findByText("Nessuna selezione ancora");
  expect(screen.queryByText(mancanti)).not.toBeInTheDocument();
});

it("a letture concluse esclude chi ha già un report e chi è solo invitato", async () => {
  db.candidati.mockResolvedValue({ data: [...candidati, { ...candidati[0], id: "3" }] });
  db.report.mockResolvedValue({ data: [{
    candidate_id: "0", reliability_index: "YES", profile_type: "PROVA", traits_v5: {},
    macro_areas: { essere_pct: 40, fare_pct: 30, avere_pct: 30 },
  }] });
  apri(false);
  await screen.findByText("Genera 2 report mancanti");
});
