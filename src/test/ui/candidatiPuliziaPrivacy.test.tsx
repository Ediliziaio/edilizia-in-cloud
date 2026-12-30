import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabCandidati } from "@/pages/azienda/personale/tabs/TabCandidati";

const stato = vi.hoisted(() => ({
  candidati: {} as Record<string, unknown>,
  fasi: {} as Record<string, unknown>,
  solaLettura: false,
  scrittura: vi.fn(),
}));

vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ isAdmin: true, solaLettura: stato.solaLettura }),
}));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: (): string | null => null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: stato.scrittura, storage: { from: stato.scrittura } },
}));
vi.mock("@/hooks/useHrCandidati", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/hooks/useHrCandidati")>(),
  useHrCandidati: () => stato.candidati,
  useFasiSelezione: () => stato.fasi,
  useCandidaturaForms: () => ({ data: [] as never[] }),
}));

const pronta = { data: [] as never[], isSuccess: true, fetchStatus: "idle" };
const caricamento = { isLoading: true, isSuccess: false, fetchStatus: "fetching" };
const errore = { isError: true, isSuccess: false, fetchStatus: "idle" };
const chiuso = { id: "uno", nome: "Prova", cognome: "Demo", ruolo: "Tecnico", stato: "archiviato", updated_at: "2001-01-01" };
const privacy = "Pulizia privacy — candidati chiusi";

function monta() {
  const client = new QueryClient();
  const pagina = () => (
    <QueryClientProvider client={client}>
      <MemoryRouter><TabCandidati /></MemoryRouter>
    </QueryClientProvider>
  );
  const { rerender } = render(pagina());
  return () => rerender(pagina());
}

async function vocePrivacy() {
  fireEvent.keyDown(screen.getByRole("button", { name: "Altre azioni" }), { key: "Enter" });
  return screen.findByRole("menuitem", { name: privacy });
}

beforeEach(() => {
  stato.candidati = pronta;
  stato.fasi = pronta;
  stato.solaLettura = false;
  stato.scrittura.mockClear();
});
afterEach(() => {
  cleanup();
  expect(stato.scrittura).not.toHaveBeenCalled();
});

describe("Candidati · pulizia privacy", () => {
  it.each([
    ["caricamento candidati", caricamento, pronta],
    ["caricamento fasi", pronta, caricamento],
    ["errore candidati con dati precedenti", { ...errore, data: [chiuso] }, pronta],
    ["errore fasi", pronta, errore],
    ["lettura sospesa", { isSuccess: false, fetchStatus: "paused" }, pronta],
    ["aggiornamento candidati", { ...pronta, fetchStatus: "fetching" }, pronta],
    ["aggiornamento fasi", pronta, { ...pronta, fetchStatus: "fetching" }],
    ["elenco provvisorio", { ...pronta, isPlaceholderData: true }, pronta],
    ["fasi provvisorie", pronta, { ...pronta, isPlaceholderData: true }],
  ] as const)("blocca il comando durante %s", async (_, candidati, fasi) => {
    stato.candidati = candidati;
    stato.fasi = fasi;
    monta();
    const voce = await vocePrivacy();
    expect(voce).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(voce);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/Nessun candidato chiuso/)).toBeNull();
  });

  it("distingue un errore da un elenco letto correttamente e vuoto", async () => {
    stato.candidati = errore;
    const aggiorna = monta();
    expect(screen.getByRole("alert")).toHaveTextContent("Selezione non disponibile");
    stato.candidati = pronta;
    aggiorna();
    fireEvent.click(await vocePrivacy());
    expect(await screen.findByRole("dialog", { name: privacy })).toBeVisible();
    expect(screen.getByText(/Nessun candidato chiuso/)).toBeVisible();
  });

  it("ritira anche una conferma già aperta e non la riapre alla ripresa", async () => {
    stato.candidati = { ...pronta, data: [chiuso] };
    const aggiorna = monta();
    fireEvent.click(await vocePrivacy());
    fireEvent.click(await screen.findByRole("button", { name: /Elimina 1 candidat/ }));
    expect(await screen.findByRole("alertdialog")).toBeVisible();
    stato.candidati = { ...errore, data: [chiuso] };
    aggiorna();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    stato.candidati = pronta;
    aggiorna();
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(await vocePrivacy());
    expect(await screen.findByText(/Nessun candidato chiuso/)).toBeVisible();
  });

  it("mantiene escluso chi può solo consultare", () => {
    stato.solaLettura = true;
    monta();
    expect(screen.queryByRole("button", { name: "Altre azioni" })).toBeNull();
  });
});
