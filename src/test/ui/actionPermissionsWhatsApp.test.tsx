import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
import { decideFromSnapshot } from "../../../shared/authorization/snapshot";
import { useWhatsAppAccess } from "@/hooks/useWhatsAppAccess";
import Page from "@/pages/azienda/whatsapp/WhatsAppAuthorizedPage";
import Locale from "@/pages/azienda/whatsapp/CompanyWhatsappLocalePage";
const state = vi.hoisted(() => ({
  user: "actor-a",
  p: {} as Permissions,
  pending: false,
  sessions: [] as { id: string; state: string; phone: string | null }[],
  rpc: vi.fn(),
  invoke: vi.fn(),
  from: vi.fn(),
}));
vi.mock(
  "@/contexts/AuthContext",
  () => ({
    useAuth: () => ({
      user: { id: state.user },
      effectiveCompany: { id: "company", name: "Native company" },
    }),
  }),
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
    loading: state.pending,
    decide: (id: string, native: boolean) =>
      decideFromSnapshot(
        {
          user_id: state.user,
          blocked: false,
          companies: {
            company: {
              policy: state.p.actionPolicy ?? { version: 1, actions: {} },
              read_only: state.p.solaLettura,
              branch_users: [],
            },
          },
          actions: Object.fromEntries(
            [1, 2, 3, 4].map(
              (n) => ["can_view_marketing_whatsapp." + n, {
                ready: true,
                read_only_blocked: n > 1,
                scopes: ["legacy", "company"] as ("legacy" | "company")[],
              }],
            ),
          ),
        },
        id,
        {
          companyId: "company",
          domainAllowed: true,
          legacyScopeAllowed: true,
          ownerUserId: state.user,
        },
        native,
      ),
  }),
}));
vi.mock(
  "@/integrations/supabase/client",
  () => ({
    supabase: {
      from: (...a: unknown[]) => state.from(...a),
      rpc: (...a: unknown[]) => state.rpc(...a),
      functions: { invoke: (...a: unknown[]) => state.invoke(...a) },
    },
  }),
);
vi.mock(
  "@/hooks/whatsapp/useWhatsAppNumbers",
  () => ({ useWhatsAppNumbers: () => ({ data: [] as import("@/hooks/whatsapp/useWhatsAppNumbers").WANumber[] }) }),
);
vi.mock(
  "@/hooks/whatsapp/useWhatsAppCompliance",
  () => ({
    useWhatsAppWindow: () => ({ data: { open: true }, isLoading: false }),
    useApprovedTemplates: () => ({ data: [] as import("@/hooks/whatsapp/useWhatsAppCompliance").ApprovedTemplate[] }),
  }),
);
vi.mock("@/hooks/useCompanyWhatsappLocale", async (original) => ({
  ...await original<typeof import("@/hooks/useCompanyWhatsappLocale")>(),
  useCompanyWhatsappLocale: () => ({
    data: { enabled: true, sessions: state.sessions },
    isLoading: false,
  }),
}));
vi.mock(
  "@/components/whatsapp-locale/CompanyWhatsappLocalePanel",
  () => ({
    default: ({ canManage }: { canManage: boolean }) => (
      <button disabled={!canManage}>Native configuration</button>
    ),
  }),
);
vi.mock(
  "@/components/whatsapp-locale/CompanyWhatsappLocaleInbox",
  () => ({
    default: ({ canSend }: { canSend: boolean }) => (
      <p>{canSend ? "Source inbox/send" : "Source inbox/read"}</p>
    ),
  }),
);
vi.mock(
  "@/components/whatsapp-locale/CompanyWhatsappLocaleQueue",
  () => ({
    CompanyWhatsappLocaleQueue: ({ canCancel }: { canCancel: boolean }) => (
      <button disabled={!canCancel}>Native cancellation</button>
    ),
  }),
);
vi.mock(
  "@/lib/campo/lingua/LinguaCampo",
  () => ({ useT: () => ((s: string) => s) }),
);
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>
    <MemoryRouter>{children}</MemoryRouter>
  </QueryClientProvider>
);
const rule = (n: number, decision: "allow" | "deny" = "allow") => {
  state.p.actionPolicy = {
    version: 1,
    actions: {
      ...state.p.actionPolicy?.actions,
      ["can_view_marketing_whatsapp." + n]: { decision, scope: "company" },
    },
  };
};
beforeEach(() => {
  state.user = "actor-a";
  state.pending = false;
  state.sessions = [];
  state.p = {
    ...mapDbRowToPermissions({
      permessi_dettagliati: true,
      can_view_marketing_contacts: false,
      can_view_marketing: false,
      can_view_marketing_whatsapp: false,
    }),
    isLoading: false,
    isAdmin: false,
  };
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  state.rpc.mockReset().mockImplementation(async (name: string) => ({
    data: name === "authorization_whatsapp_senders"
      ? [{
        id: "sender",
        stato: "active",
        webhook_verified: true,
        display_name: "Finite sender",
        numero: "+39021234567",
      }]
      : [{
        id: "message",
        from_phone: "+393331234567",
        direction: "inbound",
        content_text: "Private " + state.user,
        created_at: "2026-12-05",
      }],
    error: null as null,
  }));
  state.invoke.mockReset().mockResolvedValue({
    data: { success: true, ok: true },
    error: null as null,
  });
  state.from.mockReset();
});
afterEach(() => {
  cleanup();
  client.clear();
});
it("contacts/opportunities aggregate cannot grant whole WhatsApp channel", () => {
  state.p.canViewMarketing = true;
  const { result } = renderHook(useWhatsAppAccess, { wrapper });
  expect(result.current.read).toBe(false);
  expect(result.current.send).toBe(false);
});
it("four leaves stay independent", () => {
  rule(3);
  const { result } = renderHook(useWhatsAppAccess, { wrapper });
  expect(result.current).toMatchObject({
    read: false,
    send: false,
    queue: true,
    configure: false,
  });
});
it("readonly3 retains queue source and disables cancellation", () => {
  rule(3);
  state.p.solaLettura = true;
  render(<Locale />, { wrapper });
  expect(screen.getByRole("button", { name: "Native cancellation" }))
    .toBeDisabled();
  expect(screen.queryByText("Source inbox/read")).toBeNull();
});
it("positive4 opens only native OpenWA configuration", () => {
  rule(4);
  render(<Locale />, { wrapper });
  expect(screen.getByRole("button", { name: "Native configuration" })).not
    .toBeDisabled();
  expect(screen.queryByRole("button", { name: "Native cancellation" }))
    .toBeNull();
});
it("snapshot pending shows initial loading instead of a denial", () => {
  rule(1);
  state.pending = true;
  render(<Page />, { wrapper });
  expect(screen.getByRole("status")).toHaveTextContent("Caricamento");
  expect(state.rpc).not.toHaveBeenCalled();
});
it("positive1 loads finite API and denies warm cached conversation after revoke", async () => {
  rule(1);
  const ui = render(<Page />, { wrapper });
  expect(await screen.findByText("Private actor-a")).toBeVisible();
  expect(state.rpc).toHaveBeenCalledWith("authorization_whatsapp_messages", {
    _company: "company",
  });
  expect(state.from).not.toHaveBeenCalled();
  rule(1, "deny");
  ui.rerender(<Page />);
  expect(screen.queryByText("Private actor-a")).toBeNull();
});
it("actor change in the same company never shows previous cached messages", async () => {
  rule(1);
  const ui = render(<Page />, { wrapper });
  await screen.findByText("Private actor-a");
  state.user = "actor-b";
  ui.rerender(<Page />);
  expect(screen.queryByText("Private actor-a")).toBeNull();
  expect(await screen.findByText("Private actor-b")).toBeVisible();
});
it("positive2 can compose without granting conversations or marketing", async () => {
  rule(2);
  render(<Page />, { wrapper });
  await waitFor(() =>
    expect(screen.getByRole("textbox", { name: "Telefono" })).toBeEnabled()
  );
  fireEvent.change(screen.getByRole("textbox", { name: "Telefono" }), {
    target: { value: "+393331234567" },
  });
  fireEvent.change(
    screen.getByPlaceholderText("Scrivi il messaggio WhatsApp…"),
    { target: { value: "Native test body" } },
  );
  fireEvent.click(screen.getByRole("button", { name: "Invia WhatsApp" }));
  await waitFor(() =>
    expect(state.invoke).toHaveBeenCalledWith(
      "whatsapp-send",
      expect.objectContaining({
        body: expect.objectContaining({
          company_id: "company",
          wa_number_id: "sender",
          text: "Native test body",
        }),
      }),
    )
  );
  expect(
    state.rpc.mock.calls.some((c) =>
      c[0] === "authorization_whatsapp_messages"
    ),
  ).toBe(false);
});
it("readonly2 retains minimal source consultation and cannot send", async () => {
  rule(2);
  state.p.solaLettura = true;
  render(<Page />, { wrapper });
  expect(screen.getByRole("textbox", { name: "Telefono" })).toBeDisabled();
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Invia WhatsApp" }))
      .toBeDisabled()
  );
  expect(state.invoke).not.toHaveBeenCalled();
});
it("deny2 blocks native composer while preserving independent read1", () => {
  state.p.canSendCompanyWhatsapp = true;
  rule(1);
  rule(2, "deny");
  const { result } = renderHook(useWhatsAppAccess, { wrapper });
  expect(result.current).toMatchObject({
    read: true,
    send: false,
    overlaySend: false,
  });
});

it("positive2 can also send through the existing Locale editor/session without read1", async () => {
  rule(2);
  state.sessions = [{
    id: "actual-session",
    state: "connected",
    phone: "39021234567",
  }];
  render(<Page />, { wrapper });
  fireEvent.change(screen.getByRole("textbox", { name: "Telefono" }), {
    target: { value: "+393331234567" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "WhatsApp Locale" }), {
    target: { value: "Local source body" },
  });
  fireEvent.click(
    screen.getAllByRole("button", { name: "Invia WhatsApp" }).at(-1)!,
  );
  await waitFor(() =>
    expect(state.invoke).toHaveBeenCalledWith(
      "company-openwa",
      expect.objectContaining({
        body: expect.objectContaining({
          company_id: "company",
          session_id: "actual-session",
          action: "send_text",
          text: "Local source body",
        }),
      }),
    )
  );
  expect(
    state.rpc.mock.calls.some((c) =>
      c[0] === "authorization_whatsapp_messages"
    ),
  ).toBe(false);
});
