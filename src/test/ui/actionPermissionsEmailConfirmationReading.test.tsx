import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  useAggiornaStatoDocumentoEstratto,
  useDocumentiEstrattiPerEmail,
} from "@/lib/email-ai/hooks";
import { useEmailConfirmationAccess } from "@/hooks/useEmailConfirmationAccess";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
const state = vi.hoisted(() => ({
  p: {} as Permissions,
  rpc: vi.fn(),
  from: vi.fn(),
  read: true,
  confirmReason: "legacy",
}));
vi.mock(
  "@/contexts/AuthContext",
  () => ({
    useAuth: () => ({
      user: { id: "owner" },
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
vi.mock("@/contexts/ActionPermissionsContext", () => ({
  useActionPermissions: () => ({
    decide: (id: string) =>
      id === "email_operativa.10"
        ? {
          allowed: state.confirmReason === "legacy",
          reason: state.confirmReason,
        }
        : {
          allowed: state.read,
          reason: state.read ? "legacy" : "explicit-deny",
        },
  }),
}));
vi.mock(
  "@/integrations/supabase/client",
  () => ({
    supabase: {
      rpc: (...args: unknown[]) => state.rpc(...args),
      from: (...args: unknown[]) => state.from(...args),
    },
  }),
);
const wrapper = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}
    </QueryClientProvider>;
  };
};
beforeEach(() => {
  state.p = {
    ...mapDbRowToPermissions({ can_view_marketing_email: true }),
    isAdmin: false,
    isLoading: false,
  };
  state.read = true;
  state.confirmReason = "legacy";
  state.rpc.mockReset().mockResolvedValue({
    data: [{ id: "owned" }],
    error: null,
  });
  state.from.mockReset();
  const b = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn().mockResolvedValue({ data: [{ id: "native" }], error: null }),
  };
  b.select.mockReturnValue(b);
  b.eq.mockReturnValue(b);
  state.from.mockReturnValue(b);
});
afterEach(cleanup);
describe("confirmation reading stays independent from mutation", () => {
  it("deny10 leaves the actual inherited child query enabled and prevents mutation", async () => {
    state.confirmReason = "explicit-deny";
    state.p.actionPolicy = {
      version: 1,
      actions: { "email_operativa.10": { decision: "deny", scope: "company" } },
    };
    const { result } = renderHook(
      () => ({
        read: useDocumentiEstrattiPerEmail("message"),
        write: useAggiornaStatoDocumentoEstratto(),
      }),
      { wrapper: wrapper() },
    );
    await waitFor(() =>
      expect(result.current.read.data?.[0].id).toBe("native")
    );
    expect(state.from).toHaveBeenCalledWith("email_documento_estratto");
    await act(async () => {
      await expect(
        result.current.write.mutateAsync({ id: "native", stato: "confermato" }),
      ).rejects.toThrow("Operazione email non autorizzata.");
    });
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("readonly/inherit preserves the same native consultation", async () => {
    state.p.solaLettura = true;
    const { result } = renderHook(
      () => useDocumentiEstrattiPerEmail("message"),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.data?.[0].id).toBe("native"));
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("readonly positive10 uses the bounded owned reader while confirmation stays denied", async () => {
    state.p.solaLettura = true;
    state.confirmReason = "read-only";
    state.p.actionPolicy = {
      version: 1,
      actions: {
        "email_operativa.10": { decision: "allow", scope: "company" },
      },
    };
    const { result } = renderHook(
      () => ({
        read: useDocumentiEstrattiPerEmail("message"),
        access: useEmailConfirmationAccess(),
        write: useAggiornaStatoDocumentoEstratto(),
      }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.read.data?.[0].id).toBe("owned"));
    expect(result.current.access.canConfirm).toBe(false);
    expect(state.from).not.toHaveBeenCalled();
    await act(async () => {
      await expect(
        result.current.write.mutateAsync({ id: "owned", stato: "confermato" }),
      ).rejects.toThrow("Operazione email non autorizzata.");
    });
  });
  it("a read1/2 denial still masks the data and makes no lookup", () => {
    state.read = false;
    state.confirmReason = "legacy";
    const { result } = renderHook(
      () => useDocumentiEstrattiPerEmail("message"),
      { wrapper: wrapper() },
    );
    expect(result.current.data).toBeUndefined();
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.from).not.toHaveBeenCalled();
  });
  it("a temporary write-snapshot failure preserves the verified read cache", async () => {
    state.p.actionPolicy = {
      version: 1,
      actions: {
        "email_operativa.10": { decision: "allow", scope: "company" },
      },
    };
    const { result, rerender } = renderHook(
      () => ({
        read: useDocumentiEstrattiPerEmail("message"),
        access: useEmailConfirmationAccess(),
      }),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.read.data?.[0].id).toBe("owned"));
    state.confirmReason = "unavailable-action";
    rerender();
    expect(result.current.read.data?.[0].id).toBe("owned");
    expect(result.current.access.canConfirm).toBe(false);
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });
  it("a fresh mutation denial after readonly revalidates the bounded source without retaining a warm grant cache", async () => {
    state.p.solaLettura = true;
    state.confirmReason = "read-only";
    state.p.actionPolicy = {
      version: 1,
      actions: {
        "email_operativa.10": { decision: "allow", scope: "company" },
      },
    };
    const { result, rerender } = renderHook(
      () => useDocumentiEstrattiPerEmail("message"),
      { wrapper: wrapper() },
    );
    await waitFor(() => expect(result.current.data?.[0].id).toBe("owned"));
    state.rpc.mockImplementationOnce(() => new Promise<never>(() => {}));
    state.confirmReason = "explicit-deny";
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(state.rpc).toHaveBeenCalledTimes(2));
  });
});
