import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
import { useMarketingEmailAccess } from "@/hooks/useMarketingEmailAccess";
import { useEmailCampaignsPaginated } from "@/hooks/useEmailCampaignsPaginated";
import CampaignSendSettings from "@/pages/azienda/marketing/CampaignSendSettings";
import EmailMarketing from "@/pages/azienda/marketing/EmailMarketing";
import { CampaignCreateDropdown } from "@/components/email-marketing/CampaignCreateDropdown";
import { TemplateDialog } from "@/components/email-marketing/TemplateDialog";
const state = vi.hoisted(() => ({
  user: "actor-a",
  p: {} as Permissions,
  loading: false,
  rpc: vi.fn(),
  from: vi.fn(),
  update: vi.fn(),
  invoke: vi.fn(),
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
      loading: state.loading,
      decide: (id: string, native: boolean) => {
        const rule = state.p.actionPolicy?.actions[id];
        return {
          allowed: rule?.decision === "deny"
            ? false
            : rule?.decision === "allow"
            ? !state.p.solaLettura ||
              ["can_view_marketing_email.1", "can_view_marketing_email.4"]
                .includes(id)
            : native,
          reason: rule?.decision === "allow" && state.p.solaLettura &&
              ["can_view_marketing_email.2", "can_view_marketing_email.3"]
                .includes(id)
            ? "read-only"
            : rule?.decision ?? "legacy",
        };
      },
    }),
  }),
);
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: (...args: unknown[]) => state.invoke(...args) },
    from: (...args: unknown[]) => state.from(...args),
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
  () => ({ useT: () => ((s: string) => s), intlCampo: () => "it-IT" }),
);
vi.mock(
  "react-router-dom",
  async (original) => ({
    ...await original<typeof import("react-router-dom")>(),
    useParams: () => ({ id: "campaign" }),
  }),
);
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock(
  "@/hooks/useSubscriptionLimits",
  () => ({ useSubscriptionLimits: () => ({ isScopriPlan: false }) }),
);
vi.mock(
  "@/hooks/useMarketingDomainGate",
  () => ({
    useMarketingDomainGate: () => ({ isLoading: false, allowed: true }),
  }),
);
vi.mock(
  "@/components/email-marketing/EmailCampaignsTab",
  () => ({ EmailCampaignsTab: () => <p>Native campaign list</p> }),
);
vi.mock(
  "@/components/email-marketing/EmailTemplatesTab",
  () => ({ EmailTemplatesTab: () => <p>Native template list</p> }),
);
vi.mock(
  "@/components/email-marketing/EmailStatsTab",
  () => ({ EmailStatsTab: () => <p>Source-bound statistics</p> }),
);
vi.mock(
  "@/components/email-marketing/EmailCreditsBanner",
  () => ({ EmailCreditsBanner: (): null => null }),
);
vi.mock(
  "@/components/marketing/ApiHealthBanner",
  () => ({ ApiHealthBanner: (): null => null }),
);
vi.mock(
  "@/components/email-marketing/TemplateEditor",
  () => ({ TemplateEditor: () => <p>Native template content</p> }),
);
function wrapper(
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    );
  };
}
function rule(n: number, decision: "allow" | "deny" = "allow") {
  state.p.actionPolicy = {
    version: 1,
    actions: {
      ...state.p.actionPolicy?.actions,
      [`can_view_marketing_email.${n}`]: { decision, scope: "company" },
    },
  };
}
beforeEach(() => {
  state.user = "actor-a";
  state.loading = false;
  state.p = {
    ...mapDbRowToPermissions({
      can_view_marketing_email: false,
      can_view_marketing_contacts: true,
      permessi_dettagliati: true,
    }),
    isLoading: false,
    isAdmin: false,
  };
  state.rpc.mockReset().mockResolvedValue({
    data: { id: "saved" },
    error: null,
  });
  state.update.mockReset();
  state.invoke.mockReset().mockResolvedValue({
    data: { sent: 1, failed: 0 },
    error: null,
  });
  const campaign: Record<string, unknown> = {
    id: "campaign",
    name: "Persisted campaign",
    subject: "Real subject",
    html_content: "<p>Body</p>{{unsubscribe_url}}",
    sender_email: "sender@example.test",
    sender_name: "Source",
    send_mode: "immediate",
    status: "draft",
    ab_test_enabled: false,
  };
  const query: Record<string, unknown> = {};
  for (const name of ["select", "eq", "order", "is", "range", "ilike", "not"]) {
    query[name] = () => query;
  }
  query.update = (...args: unknown[]) => {
    state.update(...args);
    return query;
  };
  query.single = async () => ({ data: campaign, error: null as null });
  query.maybeSingle = async () => ({
    data: { balance: 100 },
    error: null as null,
  });
  query.then = async (
    resolve: (
      v: { data: Array<{ id: string }>; error: null; count: number },
    ) => unknown,
  ) => resolve({ data: [{ id: state.user }], error: null, count: 1 });
  state.from.mockReset().mockReturnValue(query);
});
afterEach(cleanup);
describe("independent marketing UI actions", () => {
  it("contacts/opportunities aggregate and positive4 open only statistics, not campaigns/editor", () => {
    rule(4);
    expect(state.p.canViewMarketing).toBe(true);
    expect(state.p.canViewMarketingEmail).toBe(false);
    render(<EmailMarketing />, { wrapper: wrapper() });
    expect(screen.getByText("Source-bound statistics")).toBeTruthy();
    expect(screen.queryByText("Native campaign list")).toBeNull();
    expect(screen.getByRole("tab", { name: "Campagne" })).toBeDisabled();
    expect(screen.getByRole("tab", { name: "Modelli" })).toBeDisabled();
    const { result } = renderHook(() => useMarketingEmailAccess(), {
      wrapper: wrapper(),
    });
    expect(result.current).toMatchObject({
      list: false,
      edit: false,
      send: false,
      results: true,
    });
  });
  it("new2 creates a real campaign preparation path without coarse marketing", () => {
    rule(2);
    const { result } = renderHook(() => useMarketingEmailAccess(), {
      wrapper: wrapper(),
    });
    expect(result.current).toMatchObject({
      list: true,
      edit: true,
      send: false,
      results: false,
    });
    render(<CampaignCreateDropdown />, { wrapper: wrapper() });
    expect(screen.getByRole("button", { name: "Crea campagna" })).not
      .toBeDisabled();
  });
  it("explicit1 denial closes the read dependency while4 remains independent", () => {
    rule(2);
    rule(1, "deny");
    rule(4);
    const { result } = renderHook(() => useMarketingEmailAccess(), {
      wrapper: wrapper(),
    });
    expect(result.current).toMatchObject({
      list: false,
      edit: false,
      send: false,
      results: true,
    });
  });
  it("inherited specific email access retains native campaign preparation and result tabs", () => {
    state.p.canViewMarketingEmail = true;
    const { result } = renderHook(() => useMarketingEmailAccess(), {
      wrapper: wrapper(),
    });
    expect(result.current).toMatchObject({
      list: true,
      edit: true,
      send: true,
      results: true,
      positiveMutation: false,
    });
  });
  it("a fresh2 denial disables an already mounted create command", () => {
    state.p.canViewMarketingEmail = true;
    const { rerender } = render(<CampaignCreateDropdown />, {
      wrapper: wrapper(),
    });
    expect(screen.getByRole("button", { name: "Crea campagna" })).not
      .toBeDisabled();
    rule(2, "deny");
    rerender(<CampaignCreateDropdown />);
    expect(screen.getByRole("button", { name: "Crea campagna" }))
      .toBeDisabled();
    expect(state.rpc).not.toHaveBeenCalled();
  });
  it("real campaign query cache partitions actor and policy, with no inherited placeholder leak", async () => {
    rule(1);
    const { result, rerender } = renderHook(
      () =>
        useEmailCampaignsPaginated("company", {
          search: "",
          category: "all",
          folderId: null,
        }, { page: 0, perPage: 10 }),
      { wrapper: wrapper() },
    );
    await waitFor(() =>
      expect(result.current.data?.data[0].id).toBe("actor-a")
    );
    state.user = "actor-b";
    rerender();
    expect(result.current.data).toBeUndefined();
    await waitFor(() =>
      expect(result.current.data?.data[0].id).toBe("actor-b")
    );
    rule(1, "deny");
    rerender();
    expect(result.current.data).toBeUndefined();
  });
  it("marketing template edit uses finite source API and true SDK method receiver", async () => {
    rule(2);
    render(
      <TemplateDialog
        open
        onOpenChange={() => undefined}
        template={{
          id: "template",
          name: "Existing",
          subject: "Subject",
          html_content: "<p>Body</p>",
        }}
      />,
      { wrapper: wrapper() },
    );
    fireEvent.click(screen.getByRole("button", { name: "Salva" }));
    await waitFor(() =>
      expect(state.rpc).toHaveBeenCalledWith(
        "authorization_marketing_template_command",
        expect.objectContaining({
          _company: "company",
          _kind: "update",
          _id: "template",
          _input: expect.objectContaining({ name: "Existing" }),
        }),
      )
    );
  });
  it("initial positive snapshot shows loading and does not start out-of-scope queries", () => {
    rule(4);
    state.loading = true;
    render(<EmailMarketing />, { wrapper: wrapper() });
    expect(screen.getByText("Caricamento...")).toBeTruthy();
    expect(screen.queryByText("Accesso negato")).toBeNull();
    expect(state.from).not.toHaveBeenCalled();
  });
  it("read-only keeps a new mutation grant's source reader while every mutation stays denied", () => {
    rule(2);
    state.p.solaLettura = true;
    const { result } = renderHook(() => useMarketingEmailAccess(), {
      wrapper: wrapper(),
    });
    expect(result.current).toMatchObject({
      list: true,
      edit: false,
      send: false,
    });
  });
  it("new3 alone reaches the real send page through finite count and sends persisted content without an edit", async () => {
    rule(3);
    state.invoke.mockImplementation(async (name: string) => ({
      data: name === "preview-email-audience" ? { candidates: 3, eligible: 3, invalid: 0, duplicates: 0, suppressed: 0, alreadySent: 0 } : { sent: 3, failed: 0 },
      error: null,
    }));
    state.rpc.mockImplementation(async (name: string) => ({
      data: name === "authorization_marketing_campaign_recipient_count"
        ? 3
        : { company_id: "company", is_free: true, remaining: -1, wallet_sends_blocked: false, wallet_balance_eur: 0, effective_price_eur: 0 },
      error: null as null,
    }));
    render(<CampaignSendSettings />, { wrapper: wrapper() });
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Rivedi e invia" })).not
        .toBeDisabled()
    );
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_marketing_campaign_recipient_count",
      expect.objectContaining({
        _company: "company",
        _campaign: "campaign",
        _override: false,
      }),
    );
    expect(state.from).not.toHaveBeenCalledWith("marketing_contacts");
    expect(screen.getByRole("button", { name: "Salva" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Rivedi e invia" }));
    const confirm = await screen.findByRole("button", { name: "Invia adesso" });
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(state.invoke).toHaveBeenCalledWith("preview-email-audience", expect.anything());
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(state.invoke).toHaveBeenCalledWith("send-email-campaign", {
        body: { campaignId: "campaign" },
      })
    );
    expect(state.update).not.toHaveBeenCalled();
  });
  it("new campaign grants explicitly disable the historical non-operative attachment option", async () => {
    rule(2);
    const { container } = render(<CampaignSendSettings />, {
      wrapper: wrapper(),
    });
    expect(
      await screen.findByText(
        "Gli allegati non sono disponibili per questa operazione.",
      ),
    ).toBeTruthy();
    expect(container.querySelector('input[type="file"]')).toBeDisabled();
  });
});
