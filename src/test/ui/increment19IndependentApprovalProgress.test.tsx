import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "actor" }, effectiveCompany: { id: "company" }, role: "admin", isLoading: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canViewAutomazioni: true, isLoading: false, loadError: null as Error | null, solaLettura: false }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (text: string) => text }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: () => {
  const builder = {
    setHeader: () => builder, abortSignal: () => builder,
    then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => Promise.resolve({ data: api.rows, error: null }).then(resolve, reject),
  }; return builder;
} } }));
import { OperationsApprovalsPanel } from "@/components/flow-builder/tabs/OperationsApprovalsPanel";
const first = "d2000000-0000-4000-a000-000000000091";
const second = "d2000000-0000-4000-a000-000000000092";
const row = { proposal_id: "proposal", hash: "frozen-hash", expires_at: "2099-12-05T12:00:00Z", source: {}, preview_verified: false };
const renderPanel = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OperationsApprovalsPanel companyId="company" actorId="actor" flowId="flow" /></QueryClientProvider>);
afterEach(cleanup);
describe("independent multilayer outcome visibility", () => {
  it("keeps an early rejection readable without hiding all outcomes", async () => {
    api.rows = [{ ...row, state: "rejected", summary: "Attività · Controllo rifiutato", approval_progress: {
      total: 2, completed: 0, current: 1, can_decide: false,
      steps: [{ label: "Responsabile", state: "rejected", approver_id: first, approver_name: "Responsabile Demo" }, { label: "Titolare", state: "pending", approver_id: second, approver_name: "Titolare Demo" }],
    } }];
    renderPanel();
    expect(await screen.findByText("Attività · Controllo rifiutato")).toBeTruthy();
    expect(screen.getByText("Rifiutata")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Conferma questa azione" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("accepts a redacted approver name after permission revocation and offers no decision", async () => {
    api.rows = [{ ...row, state: "invalid", summary: "Attività · Riesame necessario", approval_progress: {
      total: 2, completed: 0, current: 1, can_decide: false,
      steps: [{ label: "Responsabile", state: "pending", approver_id: first, approver_name: null }, { label: "Titolare", state: "pending", approver_id: second, approver_name: "Titolare Demo" }],
    } }];
    renderPanel();
    expect(await screen.findByText("Attività · Riesame necessario")).toBeTruthy();
    expect(screen.getByText("Persona non più verificabile")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Conferma questa azione" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
