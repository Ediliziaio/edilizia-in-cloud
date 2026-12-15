import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { AdminSupportChatSheet } from "@/components/admin/support/AdminSupportChatSheet";
import { SupportChatSheet } from "@/components/layouts/SupportChatSheet";

const db = vi.hoisted(() => ({
  invoke: vi.fn(), owner: null as string | null, insert: vi.fn(), subscribe: vi.fn(), where: vi.fn(),
  rows: [{ id: "1", company_id: "demo", sender_id: "team", sender_role: "super_admin", message: "Prima risposta", created_at: "2026-12-15T10:00:00Z" }],
}));
vi.mock("@/components/admin/support/CannedResponsesPicker", () => ({ CannedResponsesPicker: (): null => null }));
vi.mock("@/components/admin/support/ConversationActions", () => ({ ConversationActions: (): null => null }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" }, effectiveCompany: { id: "demo" } }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (key:string) => key, dateFnsCampo: (): undefined => undefined }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: db.invoke },
    from: () => {
      const q = { maybeSingle: async () => ({ data: { assigned_to: db.owner, status: "open", priority: "normal" } }), select: () => q, eq: db.where.mockReturnThis(), order: () => q, limit: () => q,
        abortSignal: () => Promise.resolve({ data: [...db.rows], error: null }), insert: db.insert };
      return q;
    },
    channel: () => ({ on: db.subscribe.mockReturnValue({ subscribe: () => ({}) }) }), removeChannel: vi.fn(),
  },
}));
it("riceve la risposta, conserva la bozza se fallisce e invia una volta sola nella stessa azienda", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const original = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal("IntersectionObserver", class { observe() {} disconnect() {} });
  const requested = vi.fn();
  const view = render(<QueryClientProvider client={client}><SupportChatSheet onRequested={requested} open onOpenChange={vi.fn()} /></QueryClientProvider>);
  try {
    expect(await screen.findByText("Prima risposta")).toBeVisible();
    expect(db.where).toHaveBeenCalledWith("company_id", "demo");
    const next = { ...db.rows[0], id: "2", message: "https://meet.google.com/abc-defg-hij" };
    db.rows.unshift(next);
    db.subscribe.mock.calls[0][2]({ new: next });
    expect(await screen.findByRole("link")).toHaveAttribute("href", next.message);
    const input = screen.getByRole("textbox");
    const button = screen.getByRole("button", { name: "Invia" });
    fireEvent.change(input, { target: { value: "Confermo" } });
    db.insert.mockResolvedValueOnce({ error: new Error("offline") }).mockResolvedValueOnce({ error: null });
    fireEvent.click(button);
    await waitFor(() => expect(button).toBeEnabled());
    expect(input).toHaveValue("Confermo");
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(input).toHaveValue(""));
    expect(requested).toHaveBeenCalledTimes(1);
    expect(db.insert).toHaveBeenCalledTimes(2);
    expect(db.insert).toHaveBeenLastCalledWith({ company_id: "demo", sender_role: "company", sender_id: "utente", message: "Confermo" });
  } finally {
    view.unmount();
    client.clear();
    HTMLElement.prototype.scrollIntoView = original;
    vi.unstubAllGlobals();
  }
});

it("nella SuperAdmin prepara la videochiamata senza inviarla e attende la conferma", async () => {
  db.insert.mockReset();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<QueryClientProvider client={client}><AdminSupportChatSheet companyId="demo" companyName="Prova" open onOpenChange={vi.fn()} /></QueryClientProvider>);
  try {
    await screen.findByText("Prima risposta");
    fireEvent.click(screen.getByText("+ Videochiamata"));
    fireEvent.change(screen.getByLabelText(/Incolla il link/), { target: { value: "https://meet.google.com/xyz-defg-hij" } });
    fireEvent.click(screen.getByText("Inserisci nella bozza"));
    expect(db.insert).not.toHaveBeenCalled();
    const row = { ...db.rows[0], id: "3", sender_role: "super_admin", message: "Entra in videochiamata\nhttps://meet.google.com/xyz-defg-hij" };
    db.insert.mockReturnValueOnce({ select: () => ({ single: async () => ({ data: row }) }) });
    fireEvent.click(screen.getByRole("button", { name: "Invia risposta" }));
    await waitFor(() => expect(screen.getByLabelText("Risposta")).toHaveValue(""));
    expect(db.insert).toHaveBeenCalledWith(expect.objectContaining({ company_id: "demo", sender_role: "super_admin", message: row.message }));
  } finally { view.unmount(); client.clear(); }
});

it("Silvio riceve solo il testo rivisto e il suggerimento resta una bozza", async () => {
  db.insert.mockReset();
  db.invoke.mockResolvedValueOnce({ data: { reply: "Chiedi il formato" } });
  db.rows.unshift({ ...db.rows[0], id: "cliente", sender_role: "company", message: "Domanda iniziale", created_at: "2026-12-15T12:00:00Z" });
  const client = new QueryClient();
  const view = render(<QueryClientProvider client={client}><AdminSupportChatSheet companyId="demo" companyName="Prova" open onOpenChange={vi.fn()} /></QueryClientProvider>);
  try {
    fireEvent.click(await screen.findByText("Suggerisci risposta"));
    expect(db.invoke).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Testo per Silvio"), { target: { value: "Importazione" } });
    fireEvent.click(screen.getByText("Genera"));
    fireEvent.click(await screen.findByText("Aggiungi alla bozza"));
    expect(db.invoke).toHaveBeenCalledWith("support-ai-chat", { body: { action: "admin_draft", company_id: "demo", question: "Importazione" } });
    expect(screen.getByLabelText("Risposta")).toHaveValue("Chiedi il formato");
    expect(db.insert).not.toHaveBeenCalled();
    db.owner = "collega";
    fireEvent.click(screen.getByRole("button", { name: "Invia risposta" }));
    await waitFor(() => expect(screen.getByLabelText("Risposta")).toHaveAttribute("placeholder", "In carico a un collega"));
    expect(db.insert).not.toHaveBeenCalled();
  } finally { db.owner = null; db.rows.shift(); view.unmount(); client.clear(); }
});
