// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Registro from "@/pages/azienda/admin/ActionProposalsAuditLog";

const db = vi.hoisted(() => ({ from: vi.fn(), leggi: vi.fn(), ilike: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: db.from } }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda" }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/components/orders/TestataScheda", () => ({ TestataScheda: (): null => null }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));

afterEach(() => { cleanup(); vi.resetAllMocks(); });
function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const q = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), gte: vi.fn().mockReturnThis(), ilike: db.ilike.mockReturnThis(),
    then: (resolve: (v: unknown) => void) => resolve(db.leggi()),
  };
  db.from.mockReturnValue(q);
  render(<QueryClientProvider client={client}><Registro /></QueryClientProvider>);
  return { client, q };
}

it("filtra sul codice testuale senza perdere azienda, periodo e limite", async () => {
  db.leggi.mockReturnValue({ data: [], error: null });
  const { q } = apri();
  await screen.findByText(/Nessun evento/);
  const input = screen.getByPlaceholderText(/UUID/);
  fireEvent.change(input, { target: { value: " A1b2 " } });
  await waitFor(() => expect(db.ilike).toHaveBeenCalledWith("proposal_id", "%A1b2%"));
  expect(db.from).toHaveBeenLastCalledWith("action_proposals_audit_search");
  expect(q.eq).toHaveBeenLastCalledWith("company_id", "azienda");
  expect(q.gte).toHaveBeenLastCalledWith("created_at", expect.any(String));
  expect(q.limit).toHaveBeenLastCalledWith(500);
  fireEvent.change(input, { target: { value: "%" } });
  expect(await screen.findByRole("alert")).toHaveTextContent("Codice non valido");
  expect(db.from).toHaveBeenCalledTimes(2);
});

it("distingue errore e assenza di eventi, bloccando anche l'export dei dati precedenti", async () => {
  db.leggi.mockReturnValueOnce({ data: [{ id: "1", proposal_id: "abcd1234", event_type: "created", created_at: "2026-01-03" }] })
    .mockReturnValueOnce({ error: { message: "errore riservato" } })
    .mockReturnValue({ data: [], error: null });
  const { client } = apri();
  await screen.findByText("abcd1234…");
  const csv = screen.getByRole("button", { name: /Esporta CSV/ });
  expect(csv).toBeEnabled();
  await client.invalidateQueries();
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare i dati");
  expect(csv).toBeDisabled();
  expect(screen.queryByText("abcd1234…")).toBeNull();
  expect(screen.queryByText(/Nessun evento|0 risultati|errore riservato/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText(/Nessun evento/)).toBeInTheDocument();
});
