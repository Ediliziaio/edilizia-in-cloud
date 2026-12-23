/**
 * «Ricollega» dagli elenchi di caselle e calendari (22/12/2026): parte subito, senza passare dal profilo.
 *
 * Tiene fermo:
 *   · l'elenco della piattaforma arriva dalla funzione riservata, quello di un'azienda dalla tabella;
 *   · il pulsante c'è solo sui propri collegamenti;
 *   · Google/Microsoft si aprono e si torna al popup; IMAP chiede solo la password;
 *   · la finestra del calendario ascolta solo il nostro indirizzo.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";

const h = vi.hoisted(() => ({
  azienda: "", invoke: vi.fn(), rpc: vi.fn(), tabelle: [] as string[],
  righe: [] as Array<Record<string, unknown>>, imap: null as unknown,
  success: vi.fn(), error: vi.fn(), warning: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { success: h.success, error: h.error, warning: h.warning } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "super_admin", user: { id: "io" }, effectiveCompany: { id: h.azienda } }) }));
vi.mock("@/components/integrations/ImapCustomDialog", () => ({
  ImapCustomDialog: ({ open, daRicollegare }: { open: boolean; daRicollegare: { imap_host: string } | null }) => open ? <div>Password per {daRicollegare?.imap_host}</div> : null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => h.rpc(...a),
    functions: { invoke: (...a: unknown[]) => h.invoke(...a) },
    from: (tabella: string) => {
      h.tabelle.push(tabella);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order"]) b[m] = () => b;
      b.maybeSingle = () => Promise.resolve({ data: h.imap, error: null });
      b.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: tabella === "email_oauth_connections" ? h.righe : [], error: null }).then(ok);
      return b;
    },
  },
}));
import { CaselleDelTeam } from "@/components/integrations/CompanyEmailsOverview";
import { CalendariDelTeam } from "@/components/integrations/CompanyCalendarsOverview";

const casella = (id: string, user_id: string | null, provider: string, altro = {}) => ({
  id, user_id, provider, provider_label: null as string | null, email_address: `${id}@marchio.it`, status: "expired", last_synced_at: null as string | null,
  last_sync_error: null as string | null, consecutive_errors: 1, emails_fetched_total: 0, poll_enabled: true, ...altro,
});
const disegna = (cosa: React.ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{cosa}</MemoryRouter></QueryClientProvider>,
);

beforeEach(() => {
  h.azienda = PLATFORM_ADMIN_COMPANY_ID; h.tabelle = []; h.righe = []; h.imap = null;
  for (const f of [h.invoke, h.rpc, h.success, h.error, h.warning]) f.mockReset();
  h.rpc.mockResolvedValue({ data: [], error: null });
  sessionStorage.clear();
  window.history.replaceState(null, "", "/admin/impostazioni/integrazioni");
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("caselle", () => {
  it("piattaforma: tutto il team dalla funzione riservata, «Riconnetti» solo sulla propria", async () => {
    h.rpc.mockResolvedValue({ data: [
      casella("mia", "io", "gmail", { first_name: "Flo", last_name: null, email: null }),
      casella("collega", "altro", "gmail", { first_name: "Anna", last_name: "Neri", email: null }),
      casella("orfana", null, "gmail", { first_name: null, last_name: null, email: null }),
    ], error: null });
    disegna(<CaselleDelTeam />);
    await screen.findByText("Anna Neri");
    expect(screen.getByText("Utente eliminato")).toBeTruthy();
    expect(h.rpc).toHaveBeenCalledWith("admin_caselle_piattaforma");
    expect(h.tabelle).not.toContain("email_oauth_connections");
    expect(screen.getAllByRole("button", { name: "Riconnetti" })).toHaveLength(1);
    expect(screen.getByText(/Privacy dei dati Google/)).toBeTruthy();
  });

  it("un'azienda resta sulla tabella, con le sue regole", async () => {
    h.azienda = "azienda-1"; h.righe = [casella("mia", "io", "outlook")];
    disegna(<CaselleDelTeam />);
    await screen.findByText("mia@marchio.it");
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("Gmail: apre l'accesso e segna il ritorno al popup; se non parte lo dice", async () => {
    h.rpc.mockResolvedValue({ data: [casella("mia", "io", "gmail")], error: null });
    h.invoke.mockResolvedValueOnce({ data: null, error: { message: "giù" } })
      .mockResolvedValueOnce({ data: { auth_url: "#accesso", state: "s1" }, error: null });
    disegna(<CaselleDelTeam />);
    fireEvent.click(await screen.findByRole("button", { name: "Riconnetti" }));
    await waitFor(() => expect(h.error).toHaveBeenCalled());
    expect(sessionStorage.getItem("oauth_state")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Riconnetti" }));
    await waitFor(() => expect(sessionStorage.getItem("oauth_state")).toBe("s1"));
    expect(sessionStorage.getItem("email_oauth_return_to")).toBe("/admin/impostazioni/integrazioni?apri=email");
    expect(h.invoke.mock.calls[1]).toEqual(["email-oauth-start", { body: {
      provider: "gmail", company_id: PLATFORM_ADMIN_COMPANY_ID, login_hint: "mia@marchio.it",
      redirect_uri: `${window.location.origin}/admin/impostazioni/integrazioni/email-callback`,
    } }]);
  });

  it("IMAP: si apre la richiesta di password coi dati del server", async () => {
    h.rpc.mockResolvedValue({ data: [casella("mia", "io", "imap")], error: null });
    h.imap = { id: "mia", email_address: "mia@marchio.it", imap_host: "imaps.aruba.it" };
    disegna(<CaselleDelTeam />);
    fireEvent.click(await screen.findByRole("button", { name: "Riconnetti" }));
    await screen.findByText("Password per imaps.aruba.it");
    expect(h.invoke).not.toHaveBeenCalled();
  });
});

describe("calendari", () => {
  const conto = (id: string, provider: string, user_id = "io") => ({ id, user_id, provider, account: `${id}@marchio.it`, status: "token_expired", last_sync_at: null as string | null });
  let contoGoogle = "";
  let outlookMio = false;
  let accesso: { url?: string } = { url: "https://accounts.google.test/" };
  const finestra = { closed: false, close: vi.fn(), focus: vi.fn(), location: { href: "" } };
  const messaggio = (data: unknown, origin = window.location.origin) => act(async () => { window.dispatchEvent(new MessageEvent("message", { data, origin })); });
  beforeEach(() => {
    contoGoogle = "g@marchio.it"; outlookMio = false; finestra.closed = false; finestra.location.href = ""; finestra.close.mockReset(); accesso = { url: "https://accounts.google.test/" };
    vi.stubGlobal("open", vi.fn(() => finestra));
    h.invoke.mockImplementation((nome: string, o: { body: { action?: string } }) => Promise.resolve(
      o.body.action === "team-overview" ? { data: { accounts: [{ ...conto("g", "google"), account: contoGoogle }, ...(outlookMio ? [conto("o", "outlook")] : []), conto("a", "apple"), conto("x", "outlook", "altro")], people: [], calendars: [] }, error: null }
        : { data: nome.includes("calendar-auth") ? accesso : {}, error: null },
    ));
  });
  const riga = async (id: string) => (await screen.findByText(`${id}@marchio.it`, { selector: ".text-xs" })).closest<HTMLElement>(".flex.items-start")!;
  const letture = () => h.invoke.mock.calls.filter((c) => c[1].body.action === "team-overview").length;

  it("Google: apre l'accesso, ignora altri siti, aggiorna l'elenco al ritorno", async () => {
    disegna(<CalendariDelTeam ricollegaQui />);
    expect(within(await riga("x")).queryByRole("button")).toBeNull();
    fireEvent.click(within(await riga("g")).getByRole("button", { name: "Ricollega" }));
    await waitFor(() => expect(finestra.location.href).toBe("https://accounts.google.test/"));
    const prima = letture();
    await messaggio({ type: "GOOGLE_OAUTH_RESULT", status: "success" }, "https://altrove.test");
    expect(h.success).not.toHaveBeenCalled();
    await messaggio({ type: "GOOGLE_OAUTH_RESULT", status: "success" });
    await waitFor(() => expect(h.success).toHaveBeenCalledWith("Google Calendar ricollegato"));
    expect(letture()).toBeGreaterThan(prima);
    expect(h.invoke.mock.calls.find((c) => c[1].body.action === "start")![1].body.loginHint).toBe("g@marchio.it");
  });

  it("finestra che risulta chiusa: il pulsante torna attivo e l'esito dal canale vale lo stesso", async () => {
    disegna(<CalendariDelTeam ricollegaQui />);
    const bottone = within(await riga("g")).getByRole<HTMLButtonElement>("button", { name: "Ricollega" });
    fireEvent.click(bottone);
    await waitFor(() => expect(finestra.location.href).toBe("https://accounts.google.test/"));
    finestra.closed = true;
    await waitFor(() => expect(bottone.disabled).toBe(false), { timeout: 2500 });
    contoGoogle = "altro@marchio.it";
    const canale = new BroadcastChannel("google-calendar-oauth");
    canale.postMessage({ type: "GOOGLE_OAUTH_RESULT", status: "success" });
    await waitFor(() => expect(h.warning).toHaveBeenCalledWith("Hai collegato altro@marchio.it al posto di g@marchio.it", expect.anything()));
    expect(h.success).not.toHaveBeenCalled();
    canale.close();
  });

  it("Outlook: dopo l'accesso parte la prima lettura", async () => {
    outlookMio = true;
    disegna(<CalendariDelTeam ricollegaQui />);
    fireEvent.click(within(await riga("o")).getByRole("button", { name: "Ricollega" }));
    await waitFor(() => expect(finestra.location.href).toBe("https://accounts.google.test/"));
    await messaggio({ source: "outlook-calendar-oauth", status: "success" });
    await waitFor(() => expect(h.invoke).toHaveBeenCalledWith("outlook-calendar-sync", { body: { companyId: PLATFORM_ADMIN_COMPANY_ID } }));
    expect(h.success).toHaveBeenCalledWith("Outlook ricollegato");
  });

  it("se il server non risponde la finestra vuota si chiude e il pulsante torna attivo", async () => {
    accesso = {};
    disegna(<CalendariDelTeam ricollegaQui />);
    const bottone = within(await riga("g")).getByRole<HTMLButtonElement>("button", { name: "Ricollega" });
    fireEvent.click(bottone);
    await waitFor(() => expect(finestra.close).toHaveBeenCalled());
    expect(h.error).toHaveBeenCalled();
    expect(bottone.disabled).toBe(false);
  });

  it("Apple non apre finestre: si va al profilo", async () => {
    disegna(<CalendariDelTeam ricollegaQui />);
    fireEvent.click(within(await riga("a")).getByRole("button", { name: "Ricollega" }));
    expect(window.open).not.toHaveBeenCalled();
  });
});
