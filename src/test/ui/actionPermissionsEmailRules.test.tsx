import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  useApprovaAttivaSequenza,
  useEnrollSequenza,
  useSalvaSequenza,
  useSequenze,
} from "@/lib/email-ai/hooks";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
import EmailAiSettingsPage from "@/pages/azienda/email/EmailAiSettingsPage";
const state = vi.hoisted(() => ({
  user: "owner",
  allowed: true,
  p: {} as Permissions,
  rpc: vi.fn(),
  from: vi.fn(),
}));
vi.mock(
  "@/contexts/AuthContext",
  () => ({
    useAuth: () => ({
      user: { id: state.user },
      effectiveCompany: { id: "company" },
    }),
  }),
);
vi.mock(
  "@/hooks/useEffectiveCompanyId",
  () => ({ useEffectiveCompanyId: () => "company" }),
);
vi.mock(
  "@/hooks/usePermissions",
  async (original) => ({
    ...await original<typeof import("@/hooks/usePermissions")>(),
    usePermissions: () => state.p,
  }),
);
vi.mock(
  "@/contexts/ActionPermissionsContext",
  () => ({
    useActionPermissions: () => ({
      decide: () => ({ allowed: state.allowed, reason: "legacy" }),
    }),
  }),
);
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rest: { rpc: (...args: unknown[]) => state.rpc(...args) },
    rpc(
      this: { rest: { rpc: (...args: unknown[]) => unknown } },
      ...args: unknown[]
    ) {
      return this.rest.rpc(...args);
    },
    from: (...args: unknown[]) => state.from(...args),
  },
}));
vi.mock(
  "@/lib/campo/lingua/LinguaCampo",
  () => ({ useT: () => ((s: string) => s) }),
);
vi.mock(
  "@/components/email-ai/EmailLearningDashboard",
  () => ({ EmailLearningDashboard: (): null => null }),
);
vi.mock(
  "@/components/email-ai/EmailRulesSettings",
  () => ({ EmailRulesSettings: (): null => null }),
);
vi.mock(
  "@/components/email-ai/BonificaPanel",
  () => ({ BonificaPanel: (): null => null }),
);
vi.mock("@/components/email-ai/DigestCard", () => ({ DigestCard: (): null => null }));
vi.mock(
  "@/components/email-ai/DeliverabilityPanel",
  () => ({ DeliverabilityPanel: (): null => null }),
);
vi.mock(
  "@/components/email-ai/SequenzeManager",
  () => ({ SequenzeManager: (): null => null }),
);
vi.mock("@/components/silvio/SilvioHub", () => ({ SilvioHub: (): null => null }));
vi.mock(
  "@/components/email-ai/EmailPipelineStatus",
  () => ({ EmailPipelineStatus: (): null => null }),
);
const wrapper = (
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    );
  };
beforeEach(() => {
  state.user = "owner";
  state.allowed = true;
  state.p = {
    ...mapDbRowToPermissions({ can_view_marketing_email: false }),
    isAdmin: false,
    isLoading: false,
    actionPolicy: {
      version: 1,
      actions: {
        "email_operativa.11": { decision: "allow", scope: "company" },
      },
    },
    actionPermissionsRevision: 1,
  };
  state.rpc.mockReset().mockImplementation((name: string) =>
    Promise.resolve({
      data: name.endsWith("_list")
        ? [{ id: "owned", nome: "Owned sequence" }]
        : { id: "created" },
      error: null,
    })
  );
  state.from.mockReset();
});
afterEach(cleanup);
describe("finite email assistant UI", () => {
  it("uses the true SDK method receiver and source-bound sequence list", async () => {
    const { result } = renderHook(() => useSequenze(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_email_sequence_list",
      { _company: "company", _kind: "sequence" },
    );
    expect(state.from).not.toHaveBeenCalled();
  });
  it("preserves the inherited native sequence reader", async () => {
    state.p.actionPolicy = undefined;
    const b = {
      select: vi.fn(),
      eq: vi.fn(),
      order: vi.fn().mockResolvedValue({
        data: [{ id: "native" }],
        error: null,
      }),
    };
    b.select.mockReturnValue(b);
    b.eq.mockReturnValue(b);
    state.from.mockReturnValue(b);
    const { result } = renderHook(() => useSequenze(), { wrapper: wrapper() });
    await waitFor(() => expect(result.current.data?.[0].id).toBe("native"));
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("saves and approves through finite commands with no actor input", async () => {
    const { result } = renderHook(
      () => ({ save: useSalvaSequenza(), approve: useApprovaAttivaSequenza() }),
      { wrapper: wrapper() },
    );
    await act(async () => {
      await result.current.save.mutateAsync({
        company_id: "company",
        nome: "Synthetic sequence",
        tipo: "altro",
        step: [],
      });
      await result.current.approve.mutateAsync({ id: "created", attiva: true });
    });
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_email_sequence_command",
      {
        _kind: "save",
        _id: null,
        _input: {
          company_id: "company",
          nome: "Synthetic sequence",
          tipo: "altro",
          step: [],
          modalita_invio: undefined,
          limite_invii_giorno: undefined,
          oauth_connection_id: null,
        },
      },
    );
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_email_sequence_command",
      { _kind: "approve", _id: "created", _input: { attiva: true } },
    );
    expect(state.from).not.toHaveBeenCalled();
  });
  it("preserves the actual manual enrollment caller without document permissions", async () => {
    const { result } = renderHook(() => useEnrollSequenza(), {
      wrapper: wrapper(),
    });
    await act(async () => {
      await result.current.mutateAsync({
        sequenza_id: "created",
        destinatario: "recipient@example.test",
        destinatario_nome: "Synthetic",
        variabili: { numero: "PR-1" },
      });
    });
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_email_sequence_command",
      {
        _kind: "enroll",
        _id: "created",
        _input: expect.objectContaining({
          destinatario: "recipient@example.test",
          destinatario_nome: "Synthetic",
          variabili: { numero: "PR-1" },
          thread_id: null,
          entita_tipo: null,
          entita_id: null,
        }),
      },
    );
  });
  it("masks a warm cache when the verified snapshot revokes before the permission row refreshes", async () => {
    const { result, rerender } = renderHook(() => useSequenze(), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    state.allowed = false;
    rerender();
    expect(result.current.data).toBeUndefined();
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
  it("masks a populated cache after a fresh denial", async () => {
    const { result, rerender } = renderHook(() => useSequenze(), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    state.allowed = false;
    state.p = {
      ...state.p,
      actionPermissionsRevision: 2,
      actionPolicy: {
        version: 1,
        actions: {
          "email_operativa.11": { decision: "deny", scope: "company" },
        },
      },
    };
    rerender();
    expect(result.current.data).toBeUndefined();
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
  it("does not reuse another actor's private sequence cache", async () => {
    const { result, rerender } = renderHook(() => useSequenze(), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    state.rpc.mockImplementationOnce(() => new Promise<never>(() => {}));
    state.user = "new-verified-actor";
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
  });
  it("opens the specific rules tabs without granting the wider assistant or system panels", () => {
    render(<EmailAiSettingsPage />, { wrapper: wrapper() });
    expect(screen.getByRole("tab", { name: "Regole" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Sequenze" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Apprendimento" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Bonifica" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Silvio" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Recapito" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Sistema" })).toBeNull();
  });
  it("preserves all native settings tabs", () => {
    state.p.canViewMarketingEmail = true;
    render(<EmailAiSettingsPage />, { wrapper: wrapper() });
    expect(screen.getByRole("tab", { name: "Silvio" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Sistema" })).toBeTruthy();
  });
});
