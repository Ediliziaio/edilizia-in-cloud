import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  useAggiornaStatoDocumentoEstratto,
  useConfermaScadenza,
  useDocumentiEstrattiPerEmail,
} from "@/lib/email-ai/hooks";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
import {
  canEnterEmailConfirmations,
  canEnterEmailRules,
} from "@/lib/authorization/emailAccess";
const state = vi.hoisted(() => ({
  user: "owner",
  allowed: true,
  p: {} as Permissions,
  rpc: vi.fn(),
  from: vi.fn(),
}));
vi.mock(
  "@/contexts/AuthContext",
  () => ({ useAuth: () => ({ user: { id: state.user } }) }),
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
vi.mock(
  "@/integrations/supabase/client",
  () => ({ supabase: { rpc: state.rpc, from: state.from } }),
);
const wrapper = (
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}
    </QueryClientProvider>;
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
        "email_operativa.10": { decision: "allow", scope: "company" },
      },
    },
    actionPermissionsRevision: 1,
  };
  state.rpc.mockReset().mockResolvedValue({
    data: [{ id: "owned", stato: "da_confermare" }],
    error: null,
  });
  state.from.mockReset();
});
afterEach(cleanup);
describe("bounded confirmation UI", () => {
  it("routes confirmation/rules grants separately without marketing", () => {
    expect(canEnterEmailConfirmations(state.p)).toBe(true);
    expect(canEnterEmailRules(state.p)).toBe(false);
    expect(
      canEnterEmailRules({
        ...state.p,
        actionPolicy: {
          version: 1,
          actions: {
            "email_operativa.11": { decision: "allow", scope: "company" },
          },
        },
      }),
    ).toBe(true);
    expect(
      canEnterEmailConfirmations({
        ...state.p,
        canViewMarketingEmail: true,
        actionPolicy: {
          version: 1,
          actions: {
            "email_operativa.10": { decision: "deny", scope: "company" },
          },
        },
      }),
    ).toBe(false);
  });
  it("uses a source-bound list without body actor fields or raw child access", async () => {
    const { result } = renderHook(
      () => useDocumentiEstrattiPerEmail("message"),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_email_confirmation_list",
      {
        _company: "company",
        _kind: "document",
        _email: "message",
        _document: null,
        _state: null,
        _limit: 200,
      },
    );
    expect(state.from).not.toHaveBeenCalled();
  });
  it("preserves the inherited native reader", async () => {
    state.p.actionPolicy = undefined;
    const builder = {
      select: vi.fn(),
      eq: vi.fn(),
      order: vi.fn().mockResolvedValue({
        data: [{ id: "native" }],
        error: null,
      }),
    };
    builder.select.mockReturnValue(builder);
    builder.eq.mockReturnValue(builder);
    state.from.mockReturnValue(builder);
    const { result } = renderHook(
      () => useDocumentiEstrattiPerEmail("message"),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.data?.[0].id).toBe("native"));
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("masks a warm cache when the verified snapshot denies before the permission row refreshes", async () => {
    const { result, rerender } = renderHook(
      () => useDocumentiEstrattiPerEmail("message"),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    state.allowed = false;
    rerender();
    expect(result.current.data).toBeUndefined();
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
  it("masks a populated cache on a fresh denial", async () => {
    const { result, rerender } = renderHook(
      () => useDocumentiEstrattiPerEmail("message"),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    state.allowed = false;
    state.p = {
      ...state.p,
      actionPermissionsRevision: 2,
      actionPolicy: {
        version: 1,
        actions: {
          "email_operativa.10": { decision: "deny", scope: "company" },
        },
      },
    };
    rerender();
    expect(result.current.data).toBeUndefined();
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
  it("does not reuse the previous verified actor's confirmation cache", async () => {
    const { result, rerender } = renderHook(
      () => useDocumentiEstrattiPerEmail("message"),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    state.rpc.mockImplementationOnce(() => new Promise<never>(() => {}));
    state.user = "other-verified-actor";
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
  });
  it("uses finite status and native-scadenzario commands for positive grants", async () => {
    state.rpc.mockImplementation((name: string) =>
      Promise.resolve({
        data: name.endsWith("commit") ? { scadenza_id: "created" } : null,
        error: null,
      })
    );
    const { result } = renderHook(
      () => ({
        status: useAggiornaStatoDocumentoEstratto(),
        confirm: useConfermaScadenza(),
      }),
      { wrapper: wrapper() },
    );
    await act(async () => {
      await result.current.status.mutateAsync({
        id: "draft",
        stato: "confermato",
      });
      await result.current.confirm.mutateAsync({ id: "deadline" });
    });
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_email_confirmation_status",
      { _kind: "document", _id: "draft", _state: "confermato" },
    );
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_email_confirmation_commit",
      { _kind: "deadline", _id: "deadline" },
    );
    expect(state.from).not.toHaveBeenCalled();
  });
});
