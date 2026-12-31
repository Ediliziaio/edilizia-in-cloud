import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AdminCustomerSuccessHub from "@/pages/admin/cs/AdminCustomerSuccessHub";
import { supportTicketDetails } from "@/components/admin/support/supportInbox";

const fixture = vi.hoisted(() => ({
  canManageTickets: true,
  superAdmin: true,
  replied: false,
  lookups: [] as string[],
  dates: {
    latest: "2026-11-20T10:00:00Z",
    archived: "2026-11-10T10:00:00Z",
    old: "2024-08-01T10:00:00Z",
  },
}));

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "operatore" } }) }));
vi.mock("@/hooks/useSuperAdminPermissions", () => ({
  useSuperAdminPermissions: () => ({
    permissions: { can_manage_companies: true, impersonation: true, super_admin: fixture.superAdmin, can_manage_tickets: fixture.canManageTickets },
  }),
}));
vi.mock("@/pages/admin/cs/CockpitTab", () => ({ CockpitTab: () => <p>Riepilogo clienti AI</p> }));
vi.mock("@/components/admin/support/AdminSupportChatSheet", () => ({
  AdminSupportChatSheet: ({ companyName, requestedTicket }: { companyName: string; requestedTicket?: { id: string } }) => (
    <div role="dialog">Conversazione di {companyName}{requestedTicket && <output>{requestedTicket.id}</output>}</div>
  ),
}));
vi.mock("@/components/admin/tasks/NewTaskDialog", () => ({ NewTaskDialog: (): null => null, useTaskAssignees: () => ({ data: [] as unknown[] }) }));
vi.mock("@/integrations/supabase/client", () => {
  const companies = [
    { id: "alpha", name: "Impresa Alfa" },
    { id: "beta", name: "Impresa Beta" },
    { id: "gamma", name: "Impresa Gamma" },
  ];
  const conversations = [
    { company_id: "alpha", status: "open", priority: "high", resolved_at: null, updated_at: fixture.dates.latest },
    { company_id: "beta", status: "pending", priority: "urgent", resolved_at: null, updated_at: fixture.dates.old },
    { company_id: "gamma", status: "resolved", priority: "normal", resolved_at: fixture.dates.archived, updated_at: fixture.dates.archived },
  ];
  const messages = [
    { id: "nuovo-alfa", company_id: "alpha", sender_role: "company", message: "## 🎫 Ticket #EIC-12 — Importazione allegati\n\nTrascrizione da mostrare solo nella chat.", created_at: fixture.dates.latest },
    { id: "ultimo-gamma", company_id: "gamma", sender_role: "company", message: "Chiarimento fattura", created_at: fixture.dates.archived },
    { id: "vecchio-alfa", company_id: "alpha", sender_role: "company", message: "## 🎫 Ticket #EIC-11 — DDT non visibile", created_at: fixture.dates.old },
  ];
  const archivedTicket = { id: "vecchio-gamma", company_id: "gamma", sender_role: "company", message: "## 🎫 Ticket #EIC-7 — Permessi del tecnico", created_at: fixture.dates.old };
  const read = (data: unknown) => {
    const result: { data: unknown; error: null } = { data, error: null };
    const query = {
      select: () => query, eq: () => query, order: () => query, limit: () => query, abortSignal: () => query,
      in: (field: string, allowed: string[]) => {
        if (Array.isArray(result.data)) result.data = result.data.filter((row: Record<string, string>) => allowed.includes(row[field]));
        return query;
      },
      ilike: (_column: string, pattern: string) => {
        fixture.lookups.push(pattern);
        result.data = pattern === "## 🎫 Ticket #EIC-7 %" ? [archivedTicket] : [];
        return query;
      },
      then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
    };
    return query;
  };
  return {
    supabase: {
      channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
      removeChannel: vi.fn(),
      from: (table: string) => read(
        table === "companies" ? companies : table === "support_conversations" ? conversations : table === "customer_profile" ? [] : fixture.replied
          ? [{ id: "risposta-alfa", company_id: "alpha", sender_role: "super_admin", message: "Grazie, abbiamo preso in carico la richiesta.", created_at: "2026-11-20T11:00:00Z" }, ...messages]
          : messages,
      ),
      rpc: () => Promise.resolve({
        data: [
          { company_id: "beta", sender_role: "company", created_at: fixture.dates.old },
          { company_id: "alpha", sender_role: fixture.replied ? "super_admin" : "company", created_at: fixture.dates.latest },
        ],
        error: null,
      }),
    },
  };
});

function LocationDisplay() {
  const location = useLocation();
  return <><output aria-label="Percorso">{location.pathname}</output><output aria-label="URL della vista">{location.search}</output></>;
}

function openInbox(url = "/admin/cs") {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <AdminCustomerSuccessHub />
        <LocationDisplay />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);
beforeEach(() => { fixture.superAdmin = true; fixture.canManageTickets = true; fixture.replied = false; fixture.lookups.length = 0; });

describe("Assistenza Clienti", () => {
  it("converge sullo stesso elenco clienti per il superadmin conservando i filtri storici", async () => {
    openInbox("/admin/cs?tab=lifecycle&q=Alfa&status=trial");
    expect(await screen.findByLabelText("Percorso")).toHaveTextContent("/admin/aziende");
    expect(screen.getByLabelText("URL della vista")).toHaveTextContent("q=Alfa&status=trial");
  });
  it("conserva l'ingresso aziende per l'assistenza senza privilegi superadmin", async () => {
    fixture.superAdmin = false;
    openInbox();
    expect(await screen.findByRole("tab", { name: "Aziende" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "Apri elenco clienti" })).not.toBeInTheDocument();
  });
  it("apre i ticket attivi, mostra il titolo e mantiene visibile una conversazione fuori dalla finestra dei messaggi", async () => {
    openInbox();
    expect(await screen.findByRole("button", { name: /Apri ticket di Impresa Alfa/ }, { timeout: 5_000 })).toBeVisible();
    expect(screen.getByRole("tab", { name: "Ticket", selected: true })).toBeInTheDocument();
    expect(within(screen.getByRole("tablist", { name: "Sezioni assistenza clienti" })).getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "Ticket", "Priorità clienti", "Domande alle guide", "Indicatori", "Avvio clienti", "Automazioni",
    ]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Assistenza Clienti");
    expect(screen.getByText("Importazione allegati")).toBeVisible();
    expect(screen.getAllByRole("button", { name: /Apri ticket di/ })[0]).toHaveAccessibleName(/Beta/);
    expect(screen.queryByText(/Trascrizione da mostrare/)).not.toBeInTheDocument();
    expect(await screen.findByRole("option", { name: "Da rispondere (2)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Apri ticket di Impresa Beta/ })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Apri ticket di Impresa Gamma/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Attesa media")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Statistiche" }));
    expect(screen.getByText("Attesa media")).toBeVisible();
  }, 8_000);

  it("cambia densità e chiude la chat selezionata passando alle demo", async () => {
    openInbox("/admin/cs");
    const alfa = await screen.findByRole("button", { name: /Apri ticket di Impresa Alfa/ });
    fireEvent.click(screen.getByRole("button", { name: "1 riga" }));
    expect(alfa).toHaveClass("h-11");
    fireEvent.click(screen.getByRole("button", { name: "2 righe" }));
    expect(alfa).toHaveClass("h-16");
    fireEvent.click(alfa);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Impresa Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Demo" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Impresa Alfa")).not.toBeInTheDocument();
  });

  it("permette di ritrovare chiusi e risolti, cercare per codice e aprire il dettaglio originale", async () => {
    fixture.replied = true;
    openInbox("/admin/cs?tab=assistenza");
    await screen.findByRole("option", { name: "Tutti (3)" });
    fireEvent.change(screen.getByRole("combobox", { name: "Vista ticket" }), { target: { value: "all" } });
    expect(screen.getByRole("button", { name: /Apri ticket di Impresa Gamma/ })).toBeVisible();
    fireEvent.change(screen.getByRole("textbox", { name: "Cerca ticket" }), { target: { value: "EIC-12" } });
    expect(screen.queryByRole("button", { name: /Apri ticket di Impresa Gamma/ })).not.toBeInTheDocument();
    expect(screen.getByText("Importazione allegati")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /Apri ticket di Impresa Alfa/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Conversazione di Impresa Alfa");
  });

  it("apre la specifica richiesta storica e trova un codice oltre la finestra dei messaggi", async () => {
    openInbox();
    const search = await screen.findByRole("textbox", { name: "Cerca ticket" });
    fireEvent.change(search, { target: { value: "eic-7" } });
    const archived = await screen.findByRole("button", { name: /Apri ticket di Impresa Gamma · Permessi del tecnico/ });
    expect(fixture.lookups).toEqual(["## 🎫 Ticket #EIC-7 %"]);
    expect(screen.getByRole("combobox", { name: "Vista ticket" })).toHaveDisplayValue("Tutti (3)");
    expect(screen.queryByRole("button", { name: "Azioni ticket di Impresa Gamma" })).not.toBeInTheDocument();
    fireEvent.click(archived);
    expect(await screen.findByRole("dialog")).toHaveTextContent("vecchio-gamma");
  });

  it("usa il titolo storico anche se la stessa azienda ha aperto una richiesta più recente", async () => {
    openInbox();
    const search = await screen.findByRole("textbox", { name: "Cerca ticket" });
    fireEvent.change(search, { target: { value: "DDT non visibile" } });
    fireEvent.click(await screen.findByRole("button", { name: /Apri ticket di Impresa Alfa · DDT non visibile/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("vecchio-alfa");
    expect(fixture.lookups).toEqual([]);
  });

  it("mantiene il collegamento al cockpit con il nuovo nome e conserva gli altri parametri", async () => {
    openInbox("/admin/cs?tab=cockpit&origine=dashboard");
    expect(await screen.findByText("Riepilogo clienti AI")).toBeVisible();
    expect(screen.getByRole("tab", { name: "Priorità clienti", selected: true })).toBeVisible();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Ticket" }), { button: 0 });
    expect(await screen.findByRole("textbox", { name: "Cerca ticket" })).toBeVisible();
    expect(screen.getByLabelText("URL della vista")).toHaveTextContent("?origine=dashboard");
  });

  it("permette di passare dai ticket alle priorità con la tastiera", async () => {
    openInbox();
    fireEvent.keyDown(screen.getByRole("tab", { name: "Ticket" }), { key: "ArrowRight" });
    expect(await screen.findByText("Riepilogo clienti AI")).toBeVisible();
    expect(screen.getByRole("tab", { name: "Priorità clienti", selected: true })).toHaveFocus();
  });

  it("Indicatori conta i ticket in attesa senza attribuire ritardi ai ticket con risposta", async () => {
    fixture.replied = true;
    openInbox("/admin/cs?tab=dashboard");
    const numero = (nome: string) => screen.getByText(nome).closest("a");
    await screen.findByText("Oltre 4 ore", {}, { timeout: 5000 });
    await waitFor(() => expect(numero("Da gestire")).toHaveTextContent("Da gestire 2"));
    expect(numero("Da rispondere")).toHaveTextContent("Da rispondere 1");
    expect(numero("Oltre 4 ore")).toHaveTextContent("Oltre 4 ore 1");
  });

  it("apre un'altra vista disponibile quando il profilo non può gestire i ticket", async () => {
    fixture.canManageTickets = false;
    openInbox();
    expect(await screen.findByText("Riepilogo clienti AI")).toBeVisible();
    expect(screen.queryByRole("tab", { name: "Ticket" })).not.toBeInTheDocument();
  });
});

describe("Formato richieste di assistenza", () => {
  it("separa i dettagli del ticket e conserva il testo libero dei messaggi storici", () => {
    const ticket = supportTicketDetails(
      "## 🎫 Ticket #ABCDEF01 — Modulo di collaudo\r\n\r\n**Aperto da**: Giulia\r\n\r\n### 📝 Descrizione\r\nPrima riga.\r\nSeconda riga.\r\n\r\n### 🤖 Conversazione con Silvio Assistente (per contesto)\r\nChat precedente.\r\n\r\n---\r\n_Ticket aperto via AI Assistant. Rispondi qui per gestirlo._",
    );
    expect(ticket).toEqual({ code: "#ABCDEF01", title: "Modulo di collaudo", author: "Giulia", description: "Prima riga.\nSeconda riga.", transcript: "Chat precedente." });
    expect(supportTicketDetails("## 🎫 Ticket #EIC-7 — Permessi\n\nTesto precedente")).toMatchObject({ description: "Testo precedente", transcript: null });
    expect(supportTicketDetails("Messaggio diretto")).toBeNull();
  });
});
