/**
 * Profilo → Sicurezza e Posta (22/12/2026): il codice QR non esce dal browser, un errore di rete non diventa
 * «codice sbagliato», e una casella che non si legge non risulta «Collegata».
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Risposta = { data: unknown; error: unknown };
const s = vi.hoisted(() => ({
  invoke: vi.fn(),
  caselle: [] as unknown[],
  toast: vi.fn(),
  sonner: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));
vi.mock("@/integrations/supabase/client", () => {
  const catena: unknown = new Proxy({}, {
    get: (_t, m: string) => m === "then"
      ? (ok: (v: Risposta) => unknown) => Promise.resolve({ data: s.caselle, error: null }).then(ok)
      : () => catena,
  });
  return { supabase: { from: () => catena, functions: { invoke: s.invoke }, auth: { getSession: async () => ({ data: { session: null as unknown } }) } } };
});
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: s.toast }), toast: s.toast }));
vi.mock("sonner", () => ({ toast: s.sonner }));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "a1" }, user: { id: "u1" }, role: "company_admin", profile: { company_id: "a1" } }),
}));

import { TwoFactorSetup } from "@/components/auth/TwoFactorSetup";
import { EmailOAuthConnectionsCard } from "@/components/integrations/EmailOAuthConnectionsCard";

function monta(nodo: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><MemoryRouter>{nodo}</MemoryRouter></QueryClientProvider>);
}
const rifiuto = (status: number) => ({ data: null as unknown, error: Object.assign(new Error("non-2xx"), { context: { status } }) });

beforeEach(() => { vi.clearAllMocks(); s.caselle = []; });
afterEach(() => cleanup());

describe("verifica in due passaggi", () => {
  let verifica: Risposta;
  beforeEach(() => {
    verifica = rifiuto(400);
    s.invoke.mockImplementation(async (_n: string, { body }: { body: { action: string } }): Promise<Risposta> => {
      if (body.action === "status") return { data: { enabled: false }, error: null };
      if (body.action === "setup") return { data: { secret: "ABC", otpauth_uri: "otpauth://totp/x?secret=ABC" }, error: null };
      return verifica;
    });
  });
  const finoAlCodice = async () => {
    fireEvent.click(await screen.findByRole("button", { name: "Attiva" }));
    const qr = await screen.findByAltText("Codice da inquadrare con l'app");
    fireEvent.click(screen.getByRole("button", { name: "Continua" }));
    fireEvent.change(screen.getByLabelText(/2\. Scrivi il codice/), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Verifica" }));
    return qr.getAttribute("src");
  };

  it("disegna il QR nel browser e dice «Codice non accettato» solo se il server lo rifiuta", async () => {
    monta(<TwoFactorSetup />);
    expect(await finoAlCodice()).toMatch(/^data:image\/png/);
    await waitFor(() => expect(s.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Codice non accettato" })));
  });

  it("se cade la rete non incolpa il codice", async () => {
    verifica = { data: null, error: new Error("Failed to fetch") };
    monta(<TwoFactorSetup />);
    await finoAlCodice();
    await waitFor(() => expect(s.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Non siamo riusciti a completare l'operazione" })));
  });

  it("mostra i codici di riserva e li toglie quando l'utente li ha salvati", async () => {
    verifica = { data: { verified: true, backup_codes: ["aaaa-bbbb"] }, error: null };
    monta(<TwoFactorSetup />);
    await finoAlCodice();
    expect(await screen.findByText("aaaa-bbbb")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Ho salvato i codici" }));
    // Lo stato del server qui resta «non attiva»: conta che non ricompaia il codice QR né i codici salvati.
    await waitFor(() => expect(screen.queryByText("aaaa-bbbb")).toBeNull());
    expect(screen.queryByAltText("Codice da inquadrare con l'app")).toBeNull();
  });
});

describe("caselle email", () => {
  const casella = (extra: object) => ({
    id: "c1", provider: "imap", provider_label: "Aruba", email_address: "ufficio@prova.it", status: "active",
    last_synced_at: new Date().toISOString(), last_sync_error: null as string | null, consecutive_errors: 0, emails_fetched_total: 0,
    poll_interval_minutes: 15, expires_at: null as string | null, created_at: "2026-01-01T00:00:00Z", ...extra,
  });

  it("una casella che dà errore non risulta «Collegata»", async () => {
    s.invoke.mockResolvedValue({ data: null, error: null });
    s.caselle = [casella({ consecutive_errors: 2, last_sync_error: "AUTH" })];
    monta(<EmailOAuthConnectionsCard />);
    expect(await screen.findByText("L'ultimo controllo non è riuscito")).toBeTruthy();
    expect(screen.queryByText("Collegata")).toBeNull();
    expect(document.body.textContent).not.toContain("AUTH");
  });

  it("«Controlla adesso» nomina la casella che non si è letta", async () => {
    s.invoke.mockResolvedValue({
      data: null,
      error: Object.assign(new Error("non-2xx"), { context: { status: 502, json: async () => ({ errors: [{ connection_id: "c1", error: "x" }] }) } }),
    });
    s.caselle = [casella({})];
    monta(<EmailOAuthConnectionsCard />);
    fireEvent.click(await screen.findByRole("button", { name: "Controlla adesso" }));
    await waitFor(() => expect(s.sonner.warning).toHaveBeenCalledWith("Non siamo riusciti a leggere la posta",
      expect.objectContaining({ description: expect.stringContaining("ufficio@prova.it") })));
    expect(s.sonner.success).not.toHaveBeenCalled();
  });
});
