import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { ConnettoreClaudePopup } from "@/components/integrations/ConnettoreAiPopup";

const insert = vi.hoisted(() => vi.fn(async () => ({ error: null })));
vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ effectiveCompany: { id: "demo" }, role: "company_admin" }),
}));
vi.mock("@/components/integrations/AssistenteAiDipendenti", () => ({ InterruttoreDipendenti: () => null }));
vi.mock("@/hooks/useOAuthGrants", () => ({ useOAuthGrants: () => ({}), useRevokeOAuthGrant: () => ({}) }));
vi.mock("@/lib/apiKeyUtils", () => ({
  generateApiKey: () => "fake", hashApiKey: async () => "hash", getKeyPrefix: () => "fake", computeExpiresAt: () => null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "admin" } } }) },
    from() {
      const q = { select: () => q, eq: () => q, ilike: () => q, limit: () => q,
        order: async () => ({ data: [] }), maybeSingle: async () => ({ data: null }), insert };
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
  fireEvent.click(screen.getByRole("button", { name: "Crea la chiave" }));
  await waitFor(() => expect(insert).toHaveBeenCalledWith(expect.objectContaining({
    company_id: "demo", key_hash: "hash", scopes: expect.arrayContaining(["quotes:write"]),
  })));
  expect(insert).not.toHaveBeenCalledWith(expect.objectContaining({
    scopes: expect.arrayContaining(["actions:sensitive"]),
  }));
});
