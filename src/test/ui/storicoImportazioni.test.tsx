// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SmartDocumentInboxDialog } from "@/components/documenti/SmartDocumentInboxDialog";

const db = vi.hoisted(() => ({ company: "azienda", read: vi.fn() }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: db.company } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewCosts: false }) }));
vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s, intlCampo: () => "it-IT" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select() { return this; },
      eq(key: string, value: string) {
        expect([table, key, value]).toEqual(["document_analysis_results", "company_id", "azienda"]);
        return this;
      },
      order() { return this; },
      limit: db.read,
    }),
  },
}));

beforeEach(() => {
  db.company = "azienda";
  db.read.mockReset();
});

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><SmartDocumentInboxDialog open onOpenChange={vi.fn()} /></QueryClientProvider>);
}

function senzaConteggi() {
  for (const nome of ["Totali", "Pronti", "Da verificare", "In analisi", "Errori", "Nessun documento analizzato"]) {
    expect(screen.queryByText(nome)).not.toBeInTheDocument();
  }
}

it("mostra cinque zeri solo dopo aver ricevuto un elenco vuoto", async () => {
  let rispondi!: () => void;
  db.read.mockReturnValueOnce(new Promise(resolve => { rispondi = () => resolve({ data: [] }); }));
  apri();
  expect(db.read).toHaveBeenCalledWith(30);
  senzaConteggi();
  rispondi();
  await screen.findByText("Nessun documento analizzato");
  expect(screen.getAllByText("0")).toHaveLength(5);
});

it.each([{ error: new Error("Lettura fallita") }, { data: null }])("nasconde i conteggi dopo una lettura non valida e consente di riprovare %j", async risposta => {
  db.read.mockResolvedValueOnce(risposta).mockResolvedValueOnce({ data: [] });
  apri();
  await waitFor(() => expect(db.read).toHaveBeenCalledOnce());
  senzaConteggi();
  fireEvent.click(await screen.findByRole("button", { name: "Riprova" }));
  await screen.findByText("Nessun documento analizzato");
  expect(screen.getAllByText("0")).toHaveLength(5);
});

it("non lascia visibili file e contatori precedenti durante o dopo un aggiornamento fallito", async () => {
  let fallisci!: () => void;
  db.read.mockResolvedValueOnce({ data: [{ id: "doc", doc_type: "ddt", file_name: "prova.pdf", status: "success" }] })
    .mockReturnValueOnce(new Promise(resolve => { fallisci = () => resolve({ error: new Error("offline") }); }));
  apri();
  expect((await screen.findAllByText("prova.pdf")).length).toBeGreaterThan(0);
  expect(screen.getByText("Totali").parentElement).toHaveTextContent("1");
  fireEvent.click(screen.getByRole("button", { name: "Aggiorna" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Aggiorna" })).toBeDisabled());
  senzaConteggi();
  expect(screen.queryByText("prova.pdf")).not.toBeInTheDocument();
  fallisci();
  await screen.findByText("Inbox non caricata");
  senzaConteggi();
});

it("senza azienda non permette l’aggiornamento né suggerisce che lo storico sia vuoto", () => {
  db.company = "";
  apri();
  senzaConteggi();
  expect(screen.getByRole("button", { name: "Aggiorna" })).toBeDisabled();
  expect(db.read).not.toHaveBeenCalled();
});
