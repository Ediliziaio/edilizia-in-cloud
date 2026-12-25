import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { ConnettoreChatGptPopup, ConnettoreClaudePopup } from "@/components/integrations/ConnettoreAiPopup";

const stato = vi.hoisted(() => ({
  role: "company_admin", data: [] as Record<string, unknown>[], isError: false, isLoading: false, refetch: vi.fn(), revoke: vi.fn(),
}));
const grant = { id: "uno", client_name: "Claude", user_id: "admin", intestatario: "Demo", livello: "operativo", invii: false, last_used_at: new Date().toISOString() };
beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(stato, { role: "company_admin", data: [], isError: false, isLoading: false });
});
function popup(Popup = ConnettoreClaudePopup) {
  return render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <Popup onClose={() => {}} />
  </QueryClientProvider></MemoryRouter>);
}
const insert = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "demo", name: "Demo 2" }, role: stato.role, user: { id: "admin" } }),
}));
vi.mock("@/components/integrations/AssistenteAiDipendenti", () => ({ InterruttoreDipendenti: (): null => null, AssistenteAiPersonale: (): null => null, usePermessoAssistente: () => ({ ammesso: true, negato: false }) }));
vi.mock("@/hooks/useOAuthGrants", () => ({ useOAuthGrants: () => stato, useRevokeOAuthGrant: () => ({ mutateAsync: stato.revoke }) }));
vi.mock("@/lib/apiKeyUtils", () => ({
  generateApiKey: () => "fake", hashApiKey: async () => "hash", getKeyPrefix: () => "fake", computeExpiresAt: (): null => null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "admin" } } }) },
    from() {
      const q = { select: () => q, eq: () => q, ilike: () => q, limit: () => q,
        order: async (): Promise<{ data: never[] }> => ({ data: [] }),
        maybeSingle: async (): Promise<{ data: null }> => ({ data: null }), insert };
      return q;
    },
  },
}));

it("la chiave Operativo supera la validazione e non conserva il consenso dopo un cambio livello", async () => {
  render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
    <ConnettoreClaudePopup onClose={() => {}} />
  </QueryClientProvider></MemoryRouter>);
  fireEvent.click(screen.getByText(/Configurazione manuale con chiave/));
  expect(screen.queryByRole("button", { name: /Propone/ })).toBeNull();
  const operativo = screen.getByRole("button", { name: /^Operativo/ });
  fireEvent.click(operativo);
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: /^Consulente/ }));
  fireEvent.click(operativo);
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  await waitFor(() => expect(screen.getByRole("button", { name: "Crea la chiave" }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByRole("button", { name: "Crea la chiave" }));
  await waitFor(() => expect(insert).toHaveBeenCalledWith(expect.objectContaining({
    company_id: "demo", key_hash: "hash", scopes: expect.arrayContaining(["quotes:write"]),
  })));
  expect(insert).not.toHaveBeenCalledWith(expect.objectContaining({
    scopes: expect.arrayContaining(["actions:sensitive"]),
  }));
});

it.each([["Claude", ConnettoreClaudePopup, "https://claude.ai/"], ["ChatGPT", ConnettoreChatGptPopup, "https://chatgpt.com/plugins"]] as const)("guida iniziale %s senza scritture", async (_, Popup, url) => {
  popup(Popup);
  expect(screen.getByText("Non collegato")).toBeTruthy();
  expect(screen.getByRole("link").getAttribute("href")).toBe(url);
  expect(screen.queryByText("Crea la chiave")).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: "Verifica collegamento" }).hasAttribute("disabled")).toBe(false));
  fireEvent.click(screen.getByText("Verifica collegamento"));
  expect(await screen.findByText(/Completa il collegamento/)).toBeTruthy();
  expect(stato.refetch).toHaveBeenCalledOnce();
  expect(insert).not.toHaveBeenCalled();
});
it("separa altri utenti e client dalla connessione personale", () => {
  stato.data = [grant, { ...grant, user_id: "altro", client_name: "ChatGPT" }];
  popup(ConnettoreChatGptPopup);
  expect(screen.getByText("Non collegato")).toBeTruthy();
  expect(screen.queryByText(/Configurazione manuale/)).toBeNull();
});
it.each([false, true])("mostra l’accesso e lo stato degli invii %s", invii => {
  stato.data = [{ ...grant, invii }];
  popup();
  expect(screen.getByText("Collegato")).toBeTruthy();
  expect(screen.getByText(invii ? "Invii esterni abilitati" : "Invii esterni disattivati")).toBeTruthy();
  expect(screen.getByText("Copia messaggio")).toBeTruthy();
  expect(screen.getByText("Accessi aziendali e dipendenti").closest("details")?.open).toBe(false);
});
it.each([null, "2020-03-01"])("consenso mai usato o vecchio %s", last_used_at => {
  stato.data = [{ ...grant, last_used_at }];
  popup();
  expect(screen.getByText("Da verificare")).toBeTruthy();
});
it("evita di proporre la configurazione quando il registro non risponde", () => {
  stato.isError = true;
  popup(ConnettoreChatGptPopup);
  expect(screen.getByText(/Impossibile verificare il collegamento/)).toBeTruthy();
  expect(screen.queryByRole("link")).toBeNull();
});
it("non mostra le azioni amministrative ai dipendenti", () => {
  stato.role = "salesperson";
  popup();
  expect(screen.queryByText(/Accessi aziendali|Configurazione manuale/)).toBeNull();
});
it("può annullare una revoca senza cambiare il collegamento", () => {
  stato.data = [grant];
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  popup();
  fireEvent.click(screen.getByText("Accessi aziendali e dipendenti"));
  fireEvent.click(screen.getByText("Revoca"));
  expect(confirm).toHaveBeenCalledOnce();
  expect(stato.revoke).not.toHaveBeenCalled();
  confirm.mockRestore();
});
it("torna al sito senza generare una chiave", () => {
  popup();
  fireEvent.click(screen.getByText(/Configurazione manuale/));
  fireEvent.click(screen.getByText(/Torna al collegamento web/));
  expect(screen.getByText("Copia indirizzo")).toBeTruthy();
  expect(insert).not.toHaveBeenCalled();
});
