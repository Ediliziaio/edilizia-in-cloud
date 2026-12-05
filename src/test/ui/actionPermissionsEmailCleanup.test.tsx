import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { BonificaPanel } from "@/components/email-ai/BonificaPanel";
import EmailCleanupPage from "@/pages/azienda/email/EmailCleanupPage";
import { RequireCompanyPermission } from "@/components/auth/RequireCompanyPermission";
import { canEnterEmailCleanup } from "@/lib/authorization/emailAccess";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
const state = vi.hoisted(() => ({
  user: "owner",
  p: {} as Permissions,
  read: true,
  archive: true,
  flags: true,
  groups: [] as Array<{ categoria: string; n: number }>,
  rpc: vi.fn(),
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
vi.mock("@/contexts/ActionPermissionsContext", () => ({
  useActionPermissions: () => ({
    decide: (id: string) => ({
      allowed: id === "email_operativa.8"
        ? state.archive
        : id === "email_operativa.7"
        ? state.flags
        : state.read,
      reason: "legacy",
    }),
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rest: { rpc: (...args: unknown[]) => state.rpc(...args) },
    rpc(
      this: { rest: { rpc: (...args: unknown[]) => unknown } },
      ...args: unknown[]
    ) {
      return this.rest.rpc(...args);
    },
  },
}));
vi.mock(
  "@/lib/campo/lingua/LinguaCampo",
  () => ({ useT: () => ((s: string) => s) }),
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
  state.user = "owner";
  state.read = true;
  state.archive = true;
  state.flags = true;
  state.groups = [{ categoria: "fattura", n: 2 }];
  state.p = {
    ...mapDbRowToPermissions({ can_view_marketing_email: false }),
    isAdmin: false,
    isLoading: false,
    actionPolicy: {
      version: 1,
      actions: { "email_operativa.8": { decision: "allow", scope: "company" } },
    },
  };
  state.rpc.mockReset().mockImplementation((name: string) => {
    if (name.endsWith("overview")) {
      return Promise.resolve({ data: state.groups, error: null });
    }
    if (name.endsWith("archive")) {
      state.groups = [];
      return Promise.resolve({
        data: { count: 2, azione_id: "owned-action" },
        error: null,
      });
    }
    if (name.endsWith("undo")) {
      state.groups = [{ categoria: "fattura", n: 2 }];
      return Promise.resolve({
        data: { count: 2, annullata: true },
        error: null,
      });
    }
    return Promise.resolve({
      data: null,
      error: { message: "Unexpected RPC" },
    });
  });
});
afterEach(cleanup);
describe("finite own-mail cleanup UI", () => {
  it("reaches the real cleanup page with only its grant and preserves native marketing access", async () => {
    render(
      <MemoryRouter>
        <RequireCompanyPermission permission="canViewMarketingEmail" consenti={canEnterEmailCleanup}>
          <EmailCleanupPage />
        </RequireCompanyPermission>
      </MemoryRouter>,
      { wrapper: wrapper() },
    );
    expect(await screen.findByRole("heading", { name: "Bonifica" })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Archivia" }));
    expect(await screen.findByRole("button", { name: "Annulla" })).toBeTruthy();
    expect(state.p.canViewMarketingEmail).toBe(false);
    expect(screen.queryByRole("link", { name: "Torna alla casella" })).toBeNull();
  });
  it("archives through the receiver-safe SDK and retains undo after the last group disappears", async () => {
    render(<BonificaPanel />, { wrapper: wrapper() });
    fireEvent.click(await screen.findByRole("button", { name: "Archivia" }));
    const undo = await screen.findByRole("button", { name: "Annulla" });
    await waitFor(() => expect(state.groups).toHaveLength(0));
    expect(undo).toBeTruthy();
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_email_cleanup_archive",
      { _company: "company", _category: "fattura" },
    );
    fireEvent.click(undo);
    await waitFor(() =>
      expect(state.rpc).toHaveBeenCalledWith(
        "authorization_email_cleanup_undo",
        { _company: "company", _action: "owned-action" },
      )
    );
  });
  it.each(["archive", "flags"] as const)(
    "keeps %s denial visible on the real button",
    async (field) => {
      state[field] = false;
      render(<BonificaPanel />, { wrapper: wrapper() });
      expect(await screen.findByRole("button", { name: "Archivia" }))
        .toBeDisabled();
      expect(state.rpc.mock.calls.every(([name]) => name.endsWith("overview")))
        .toBe(true);
    },
  );
  it("preserves the native bulk path and label for inherited callers", async () => {
    state.p.actionPolicy = undefined;
    state.p.isAdmin = true;
    state.rpc.mockImplementation((name: string) =>
      Promise.resolve({
        data: name === "bonifica_overview"
          ? [{ categoria: "fattura", n: 2 }]
          : { count: 2, azione_id: "native" },
        error: null,
      })
    );
    render(<BonificaPanel />, { wrapper: wrapper() });
    fireEvent.click(
      await screen.findByRole("button", { name: "Archivia tutte" }),
    );
    await waitFor(() =>
      expect(state.rpc).toHaveBeenCalledWith("bonifica_archivia_categoria", {
        p_categoria: "fattura",
      })
    );
    expect(
      state.rpc.mock.calls.some(([name]) =>
        name.startsWith("authorization_email_cleanup")
      ),
    ).toBe(false);
  });
  it("does not keep another actor's undo state or mailbox cache", async () => {
    const view = render(<BonificaPanel />, { wrapper: wrapper() });
    fireEvent.click(await screen.findByRole("button", { name: "Archivia" }));
    expect(await screen.findByRole("button", { name: "Annulla" })).toBeTruthy();
    state.user = "new-verified-actor";
    state.groups = [];
    view.rerender(<BonificaPanel />);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Annulla" })).toBeNull()
    );
    expect(screen.queryByText("Fatture")).toBeNull();
  });
  it("a read denial gives a finite permission state and performs no lookup", () => {
    state.read = false;
    render(<BonificaPanel />, { wrapper: wrapper() });
    expect(screen.getByRole("status")).toHaveTextContent(
      "Non hai il permesso di consultare questa sezione.",
    );
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("an unavailable reader does not claim that the mailbox is in order", async () => {
    state.rpc.mockResolvedValue({
      data: null,
      error: { message: "database unavailable" },
    });
    render(<BonificaPanel />, { wrapper: wrapper() });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Non riesco a leggere i dati. Riprova tra poco.",
    );
    expect(screen.queryByText("Casella in ordine")).toBeNull();
  });
});
