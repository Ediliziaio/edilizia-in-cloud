// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { TabCandidati } from "@/pages/azienda/personale/tabs/TabCandidati";

const demo = vi.hoisted(() => ({
  stati: [] as string[],
  elimina: vi.fn(),
  solaLettura: false,
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ isAdmin: true, solaLettura: demo.solaLettura }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/components/shared/PaginaAzienda", () => ({
  AccantoPagina: (): null => null,
  ComandiPagina: ({ altre }: { altre: Array<{ etichetta: string; onSelect: () => void }> }) =>
    <button onClick={altre[0].onSelect}>{altre[0].etichetta}</button>,
}));
vi.mock("@/hooks/useHrCandidati", () => ({
  STATI_CANDIDATO: { assunto: { label: "Assunto" }, scartato: { label: "Non idoneo" }, archiviato: { label: "In archivio" } },
  FONTI_CANDIDATO: {},
  useHrCandidati: () => ({ data: demo.stati.map((stato, i) => ({
    id: String(i), nome: "Demo", cognome: "Esempio", stato, fase_id: "fase-a", ruolo: "Tecnico",
    updated_at: "2026-01-02", created_at: "2026-01-01",
  })) }),
  useFasiSelezione: () => ({ data: [{ id: "fase-a", nome: "Colloquio" }] }),
  useDeleteFase: () => ({ mutate: demo.elimina }),
  useCandidaturaForms: () => ({ data: [] as unknown[] }),
  useInizializzaFasi: () => ({}),
  useUpsertCandidato: () => ({}),
  useSpostaFase: () => ({}),
  useUpsertFase: () => ({}),
  useScambiaFasi: () => ({}),
  useUpsertCandidaturaForm: () => ({}),
  useDeleteCandidaturaForm: () => ({}),
}));

function apri(stati: string[]) {
  demo.stati = stati;
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <TabCandidati />
  </MemoryRouter></QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  demo.elimina.mockClear();
  demo.solaLettura = false;
});

it.each([
  { caso: "fase vuota", stati: [] },
  { caso: "solo archiviate", stati: ["archiviato"] },
  { caso: "solo concluse", stati: ["assunto", "scartato"] },
  { caso: "in selezione e archiviate", stati: ["in_valutazione", "archiviato"] },
])("chiede conferma anche con $caso e consente di annullare", async ({ stati }) => {
  apri(stati);
  fireEvent.click(screen.getByRole("button", { name: "Le fasi della tua selezione" }));
  fireEvent.click(await screen.findByRole("button", { name: "Elimina fase Colloquio" }));
  expect(demo.elimina).not.toHaveBeenCalled();
  const conferma = await screen.findByRole("alertdialog", { name: "Eliminare «Colloquio»?" });
  expect(conferma).toHaveTextContent(/candidature concluse o archiviate/i);
  expect(conferma).toHaveTextContent(/esiti non cambiano/i);
  if (stati.includes("in_valutazione")) expect(conferma).toHaveTextContent("Da smistare");
  fireEvent.click(within(conferma).getByRole("button", { name: "Annulla" }));
  expect(demo.elimina).not.toHaveBeenCalled();
});

it("rimuove la fase solo alla conferma esplicita", async () => {
  apri(["archiviato"]);
  fireEvent.click(screen.getByRole("button", { name: "Le fasi della tua selezione" }));
  fireEvent.click(await screen.findByRole("button", { name: "Elimina fase Colloquio" }));
  expect(demo.elimina).not.toHaveBeenCalled();
  const conferma = await screen.findByRole("alertdialog");
  fireEvent.click(within(conferma).getByRole("button", { name: "Elimina" }));
  expect(demo.elimina).toHaveBeenCalledTimes(1);
  expect(demo.elimina).toHaveBeenCalledWith("fase-a");
});

it("non apre la gestione in sola lettura", () => {
  demo.solaLettura = true;
  apri(["archiviato"]);
  expect(screen.queryByRole("button", { name: "Le fasi della tua selezione" })).toBeNull();
});
