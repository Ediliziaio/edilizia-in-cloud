import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { KnowledgeBaseTab } from "@/components/agenti/KnowledgeBaseTab";

const { leggi } = vi.hoisted(() => ({ leggi: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "demo" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null as null }) }));
vi.mock("@/modules/ai-agents/hooks/useElevenLabsProxy", () => ({ requireAgentProxyV2: vi.fn() }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const query = {
        eq: () => query, order: () => query, select: () => query,
        ilike: () => query, limit: () => query,
        maybeSingle: async () => ({ data: null as null }),
        then: (resolve: (value: unknown) => void) => leggi().then(resolve),
      };
      return query;
    },
  },
}));

const documento = {
  id: "demo", titolo: "Manuale di prova", tipo: "text", sync_status: "synced",
  creato_il: "2026-03-01T10:00:00Z", updated_at: "2026-03-01T10:00:00Z",
};
const errore = { error: { message: "errore simulato" } };
beforeEach(() => { leggi.mockReset(); });

function apri(cache?: "vuota" | "popolata") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cache) client.setQueryData(["kb-docs-v2", "demo", "tutti", ""], cache === "vuota" ? [] : [documento]);
  render(<QueryClientProvider client={client}><KnowledgeBaseTab /></QueryClientProvider>);
  return client;
}

function senzaTotali() {
  expect(screen.queryByText("Documenti trovati")).toBeNull();
  expect(screen.queryByText(/^Nessun documento/)).toBeNull();
  expect(screen.queryAllByText("0")).toHaveLength(0);
}

it("mostra quattro zeri solo dopo una risposta vuota riuscita", async () => {
  leggi.mockResolvedValue({ data: [] });
  apri();
  senzaTotali();
  expect(await screen.findByText("Nessun documento")).toBeInTheDocument();
  expect(screen.getAllByText("0")).toHaveLength(4);
});

it("in errore non mostra zeri e Riprova ripristina i contatori", async () => {
  leggi.mockResolvedValueOnce(errore).mockResolvedValueOnce({ data: [documento] });
  apri();
  expect(await screen.findByRole("alert")).toHaveTextContent("Documenti non disponibili.");
  senzaTotali();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText(documento.titolo)).toBeInTheDocument();
  expect(screen.getAllByText("1")).toHaveLength(2);
  expect(screen.getAllByText("0")).toHaveLength(2);
});

it("se fallisce la rilettura nasconde anche i conteggi della cache", async () => {
  leggi.mockResolvedValue(errore);
  apri("popolata");
  senzaTotali();
  await screen.findByRole("alert");
  senzaTotali();
  expect(screen.queryByText(documento.titolo)).toBeNull();
});

it("non mostra una vecchia lista vuota come esito della rilettura", async () => {
  leggi.mockResolvedValue({ data: [documento] });
  apri("vuota");
  senzaTotali();
  expect(screen.getByRole("status", { name: "Caricamento…" })).toBeInTheDocument();
  expect(await screen.findByText(documento.titolo)).toBeInTheDocument();
  expect(screen.getByText("Documenti trovati")).toBeInTheDocument();
});

it("durante la ricerca non anticipa che il filtro non abbia risultati", async () => {
  leggi.mockResolvedValueOnce({ data: [documento] }).mockResolvedValueOnce({ data: [] });
  apri();
  await screen.findByText(documento.titolo);
  fireEvent.change(screen.getByPlaceholderText("Cerca documento..."), { target: { value: "manuale assente" } });
  senzaTotali();
  await waitFor(() => expect(screen.getByText("Nessun documento corrisponde ai filtri")).toBeInTheDocument());
  expect(screen.getAllByText("0")).toHaveLength(4);
});

it("conserva i contatori verificati fino alla risposta successiva", async () => {
  let termina!: (risposta: unknown) => void;
  leggi.mockResolvedValueOnce({ data: [documento] }).mockReturnValueOnce(new Promise(resolve => { termina = resolve; }));
  const client = apri();
  const titolo = await screen.findByText("Documenti trovati");
  const rinnovo = client.invalidateQueries({ queryKey: ["kb-docs-v2"] });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(screen.getByText("Documenti trovati")).toBe(titolo);
  await act(async () => { termina({ data: [] }); await rinnovo; });
  expect(await screen.findByText("Nessun documento")).toBeInTheDocument();
});
