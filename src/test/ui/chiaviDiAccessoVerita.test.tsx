/**
 * Impostazioni → API (chiavi di accesso): dice la verità (09/10/2026).
 *
 *   · Il limite di richieste era scritto a mano («100 richieste/minuto per chiave») ma quello vero è 60: ora il numero
 *     si legge da ogni chiave (`rate_limit_per_minute`), e nel testo non ce n'è nessuno.
 *   · «Utilizzo» conta le chiamate vere (`api_usage_log`) e «Come si usa» descrive il collegamento che esiste (MCP):
 *     fino al 22/12/2026 una leggeva una tabella vuota e l'altra un'API REST mai esistita.
 *   · Il server accetta solo chiavi create da un amministratore non bloccato: la pagina non ne lascia creare di morte e
 *     segna «Ferma» quelle che non rispondono più.
 *   · Un solo h1 (lo mette la testata delle Impostazioni), permessi con un nome per chi usa il lettore di schermo.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Risposta = { data: unknown; error: unknown };

const db = vi.hoisted(() => ({ tabelle: {} as Record<string, { data: unknown; error: unknown }> }));
const sessione = vi.hoisted(() => ({ gestisce: true, admin: true }));
const scritture = vi.hoisted(() => [] as { tabella: string; metodo: string; valore: Record<string, unknown> }[]);

vi.mock("@/integrations/supabase/client", () => {
  const catena = (tabella: string): unknown => {
    const proxy: unknown = new Proxy(
      {},
      {
        get(_t, metodo: string) {
          if (metodo === "then") {
            const risposta = db.tabelle[tabella] ?? { data: null, error: null };
            return (ok: (v: Risposta) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(risposta).then(ok, ko);
          }
          return (valore: Record<string, unknown>) => {
            if (metodo === "insert" || metodo === "update") scritture.push({ tabella, metodo, valore });
            return proxy;
          };
        },
      },
    );
    return proxy;
  };
  return {
    supabase: {
      from: (tabella: string) => catena(tabella),
      functions: { invoke: async (): Promise<Risposta> => ({ data: null as unknown, error: null as unknown }) },
      auth: { getUser: async () => ({ data: { user: { id: "utente-1" } } }) },
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    effectiveCompany: { id: "azienda-1" },
    role: sessione.admin ? "company_admin" : "company_staff",
  }),
}));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ canEditSettingsIntegrations: sessione.gestisce }),
}));
import SettingsApiKeys from "@/pages/azienda/settings/SettingsApiKeys";

const chiave = (extra: Record<string, unknown> = {}) => ({
  id: "k1",
  company_id: "azienda-1",
  name: "Claude Code di Marco",
  key_prefix: "sk_live_ab12",
  scopes: ["contacts:read", "stats:read"],
  is_active: true,
  last_used_at: "2026-10-08T10:00:00Z",
  expires_at: null as string | null,
  created_by: "utente-1",
  created_at: "2026-09-01T10:00:00Z",
  updated_at: "2026-09-01T10:00:00Z",
  revoked_at: null as string | null,
  rate_limit_per_minute: 60,
  rate_limit_per_day: 10000,
  sensitive_actions_per_day: 100,
  ...extra,
});

function monta() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SettingsApiKeys />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const apriScheda = (nome: RegExp) => fireEvent.mouseDown(screen.getByRole("tab", { name: nome }), { button: 0, ctrlKey: false });

beforeEach(() => {
  db.tabelle = { api_keys: { data: [chiave()], error: null } };
  sessione.gestisce = true;
  sessione.admin = true;
  scritture.length = 0;
});

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("il limite di richieste", () => {
  it("si legge da ogni chiave: 60 al minuto, non 100", async () => {
    monta();
    expect(await screen.findByText(/Limite: 60 richieste al minuto, 10\.000 al giorno/)).toBeTruthy();
    expect(screen.queryByText(/100 richieste/)).toBeNull();
  });

  it("segue la chiave: una chiave con un limite diverso lo mostra", async () => {
    db.tabelle.api_keys = { data: [chiave({ rate_limit_per_minute: 30, rate_limit_per_day: 2000 })], error: null };
    monta();
    expect(await screen.findByText(/Limite: 30 richieste al minuto, 2000 al giorno/)).toBeTruthy();
  });

  it("l'introduzione non scrive nessun numero a mano", async () => {
    monta();
    const intro = (await screen.findByText(/Una chiave permette a Claude Code/)).closest("div") as HTMLElement;
    expect(intro.textContent).not.toMatch(/\d+ richieste/);
  });

  it("dice che Claude sul sito e ChatGPT non usano le chiavi", async () => {
    monta();
    expect(await screen.findByText(/Claude sul sito e ChatGPT non usano le chiavi/)).toBeTruthy();
  });
});

describe("le schede dicono quello che succede", () => {
  it("«Utilizzo» conta le chiamate vere e nomina gli strumenti", async () => {
    const ora = new Date().toISOString();
    db.tabelle.api_usage_log = { data: [
      { id: "1", api_key_id: "k1", endpoint: "mcp:cerca_commesse", status_code: 200, created_at: ora },
      { id: "2", api_key_id: "k1", endpoint: "mcp:cerca_commesse", status_code: 422, created_at: ora },
    ], error: null };
    monta();
    await screen.findByText("Claude Code di Marco");
    apriScheda(/Utilizzo/);
    expect((await screen.findAllByText("cerca commesse")).length).toBe(3);
    expect(screen.getByText(/· 1 riuscite/)).toBeTruthy();
    expect(screen.getAllByText(/1 non riuscite/).length).toBeGreaterThan(0);
  });

  it("«Utilizzo»: un errore di lettura non diventa «nessuna chiamata»", async () => {
    db.tabelle.api_usage_log = { data: null, error: new Error("rete") };
    monta();
    await screen.findByText("Claude Code di Marco");
    apriScheda(/Utilizzo/);
    expect(await screen.findByText("Non riesco a leggere l'utilizzo.")).toBeTruthy();
    expect(screen.queryByText("Nessuna chiamata in questo periodo")).toBeNull();
  });

  it("«Come si usa» dà l'indirizzo che esiste, non l'API REST mai nata", async () => {
    monta();
    await screen.findByText("Claude Code di Marco");
    apriScheda(/Come si usa/);
    expect((await screen.findAllByText(/functions\/v1\/platform-mcp/)).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/api\.ediliziaincloud\.com|\/api\/v1\//);
  });

  it("se le chiavi non si leggono non dice che non ce ne sono", async () => {
    db.tabelle.api_keys = { data: null, error: new Error("rete") };
    monta();
    expect(await screen.findByText(/Non riesco a leggere le chiavi/)).toBeTruthy();
    expect(screen.queryByText("Nessuna chiave attiva")).toBeNull();
  });
});

describe("una chiave che non risponde si vede", () => {
  it("chi l'ha creata è bloccato: «Ferma», col nome", async () => {
    db.tabelle.profiles = { data: [{ id: "utente-1", first_name: "Marco", last_name: "Bianchi", is_blocked: true, deleted_at: null }], error: null };
    monta();
    expect(await screen.findByText(/Marco Bianchi, che l'ha creata, non ha più accesso/)).toBeTruthy();
    expect(screen.getByText("Ferma")).toBeTruthy();
  });

  it("collegamenti in pausa: lo dice in cima", async () => {
    db.tabelle.companies = { data: { mcp_collegamenti_in_pausa: true }, error: null };
    monta();
    expect(await screen.findByText(/collegamenti dell'azienda sono in pausa/)).toBeTruthy();
  });

  it("sta per scadere: dice tra quanti giorni", async () => {
    db.tabelle.api_keys = { data: [chiave({ expires_at: new Date(Date.now() + 4.5 * 86_400_000).toISOString() })], error: null };
    monta();
    expect(await screen.findByText("Scade tra 5 giorni")).toBeTruthy();
  });
});

describe("revocare e creare", () => {
  const revoca = async () => {
    monta();
    fireEvent.click(await screen.findByRole("button", { name: "Revoca" }));
    fireEvent.click(await screen.findByRole("button", { name: "Sì, revoca" }));
  };

  it("se il database non aggiorna nessuna riga non dice «revocata»", async () => {
    db.tabelle.api_keys = { data: [chiave()], error: null };
    monta();
    fireEvent.click(await screen.findByRole("button", { name: "Revoca" }));
    db.tabelle.api_keys = { data: [], error: null };
    fireEvent.click(await screen.findByRole("button", { name: "Sì, revoca" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/non è stata revocata/)));
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("se la riga è aggiornata lo conferma", async () => {
    await revoca();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Chiave revocata"));
  });

  it("la chiave nuova nasce in sola lettura e con una scadenza", async () => {
    db.tabelle.api_keys = { data: [], error: null };
    monta();
    fireEvent.click(await screen.findByRole("button", { name: /Nuova chiave/ }));
    fireEvent.change(await screen.findByLabelText("Nome della chiave *"), { target: { value: "Prova" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea chiave" }));
    await waitFor(() => expect(scritture.some((x) => x.metodo === "insert")).toBe(true));
    const { valore } = scritture.find((x) => x.metodo === "insert")!;
    expect((valore.scopes as string[]).every((x) => x.endsWith(":read"))).toBe(true);
    expect(valore.expires_at).toBeTruthy();
  });

  it("un nome già usato è spiegato, non un generico «riprova»", async () => {
    monta();
    fireEvent.click(await screen.findByRole("button", { name: /Nuova chiave/ }));
    fireEvent.change(await screen.findByLabelText("Nome della chiave *"), { target: { value: "claude code di marco" } });
    fireEvent.click(screen.getByRole("button", { name: "Crea chiave" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/Esiste già una chiave/)));
  });
});

describe("titolo e accessibilità", () => {
  it("la pagina non scrive un suo h1 (c'è già quello della testata)", async () => {
    monta();
    await screen.findByText("Claude Code di Marco");
    expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(0);
  });

  it("nella finestra della nuova chiave nome e permessi hanno un nome", async () => {
    monta();
    fireEvent.click(await screen.findByRole("button", { name: /Nuova chiave/ }));
    expect(await screen.findByLabelText("Nome della chiave *")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: /Scegli tu/ }));
    expect(screen.getByRole("checkbox", { name: "CRM: Leggi contatti" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "CRM: tutto" })).toBeTruthy();
  });

  it("i permessi della chiave si leggono in italiano, non come contacts:read", async () => {
    monta();
    expect(await screen.findByText("Leggi contatti")).toBeTruthy();
    expect(screen.queryByText("contacts:read")).toBeNull();
  });
});

describe("chi non è amministratore", () => {
  it("con «Integrazioni & Canali» revoca, ma non crea chiavi che il server rifiuterebbe", async () => {
    sessione.admin = false;
    monta();
    expect(await screen.findByText(/Solo un amministratore può creare o sostituire una chiave/)).toBeTruthy();
    expect((screen.getByRole("button", { name: /Nuova chiave/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(((await screen.findByRole("button", { name: "Sostituisci" })) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Revoca" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("senza il permesso consulta e basta", async () => {
    sessione.admin = false;
    sessione.gestisce = false;
    monta();
    expect((await screen.findByRole("button", { name: "Revoca" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
