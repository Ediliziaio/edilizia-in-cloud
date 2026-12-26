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
import SmsPage from "@/pages/azienda/sms";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  mapDbRowToPermissions,
  type Permissions,
} from "@/hooks/usePermissions";
import { useSmsMarketingAccess } from "@/hooks/useSmsMarketingAccess";
import { useSmsCampagne } from "@/hooks/useSmsCampagne";
import { useSmsLog } from "@/hooks/useSmsLog";
import { useSendSms } from "@/hooks/useSendSms";
const state = vi.hoisted(() => ({
  user: "actor-a",
  p: {} as Permissions,
  loading: false,
  from: vi.fn(),
  rpc: vi.fn(),
  invoke: vi.fn(),
  writes: vi.fn(),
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
vi.mock("@/contexts/ActionPermissionsContext", () => ({
  useActionPermissions: () => ({
    loading: state.loading,
    decide: (id: string, native: boolean) => {
      const rule = state.p.actionPolicy?.actions[id];
      const readonly = rule?.decision === "allow" && state.p.solaLettura &&
        id !== "can_view_sms_marketing.3";
      return {
        allowed: rule?.decision === "deny"
          ? false
          : rule?.decision === "allow"
          ? !readonly
          : native,
        reason: readonly ? "read-only" : rule?.decision ?? "legacy",
      };
    },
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
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock(
  "@/hooks/useSubscriptionLimits",
  () => ({ useSubscriptionLimits: () => ({ isScopriPlan: false }) }),
);
vi.mock(
  "@/hooks/useSmsProviderConfig",
  () => ({
    useSmsProviderConfig: () => ({
      config: { onboarding_completato: false },
      isLoading: false,
    }),
  }),
);
vi.mock(
  "@/hooks/useTelnyxSetup",
  () => ({
    useTelnyxSetup: () => ({ isOnboardingCompleto: false, isLoading: false }),
  }),
);
vi.mock(
  "@/hooks/useSmsWallet",
  () => ({ useSmsRicaricaEsito: () => ({ data: null as null }) }),
);
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock(
  "@/lib/campo/lingua/LinguaCampo",
  () => ({ useT: () => ((s: string) => s) }),
);
vi.mock(
  "@/pages/azienda/sms-marketing/components/SmsDashboard",
  () => ({ SmsDashboard: () => <p>Source SMS results</p> }),
);
vi.mock(
  "@/pages/azienda/sms-marketing/components/SmsCampagneList",
  () => ({ SmsCampagneList: () => <p>Source SMS campaigns</p> }),
);
vi.mock(
  "@/pages/azienda/sms-marketing/components/SmsContattiList",
  () => ({ SmsContattiList: () => <p>Source SMS contacts</p> }),
);
vi.mock(
  "@/pages/azienda/sms-marketing/components/SmsTemplateList",
  () => ({ SmsTemplateList: () => <p>Source SMS templates</p> }),
);
vi.mock(
  "@/pages/azienda/sms-marketing/components/SmsOnboarding",
  () => ({ SmsOnboarding: () => <p>Native paid activation</p> }),
);
vi.mock(
  "@/pages/azienda/sms-marketing/components/SmsWalletBadge",
  () => ({ SmsWalletBadge: () => <p>Native wallet</p> }),
);
vi.mock(
  "@/pages/azienda/sms-marketing/components/SmsRicaricaModal",
  () => ({ SmsRicaricaModal: () => <p>Native topup</p> }),
);
vi.mock(
  "@/pages/azienda/sms/PlatformSmsActivationCard",
  () => ({
    PlatformSmsActivationCard: () => <p>Native platform activation</p>,
  }),
);
vi.mock(
  "@/pages/azienda/sms/SmsCompose",
  () => ({ SmsCompose: () => <p>Authorized SMS composer</p> }),
);
vi.mock(
  "@/pages/azienda/sms/SmsHistory",
  () => ({ SmsHistory: () => <p>Source SMS history</p> }),
);
vi.mock(
  "@/pages/azienda/sms/SmsAutomations",
  () => ({ SmsAutomations: () => <p>Native SMS automations</p> }),
);
function wrapper(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
}
function rule(n: number, decision: "allow" | "deny" = "allow") {
  state.p.actionPolicy = {
    version: 1,
    actions: {
      ...state.p.actionPolicy?.actions,
      ["can_view_sms_marketing." + n]: { decision, scope: "company" },
    },
  };
}
beforeEach(() => {
  state.user = "actor-a";
  state.loading = false;
  state.p = {
    ...mapDbRowToPermissions({
      can_view_sms_marketing: false,
      can_view_marketing_contacts: true,
      permessi_dettagliati: true,
    }),
    isLoading: false,
    isAdmin: false,
  };
  state.rpc.mockReset().mockResolvedValue({
    data: [{ id: "receipt" }],
    error: null as null,
  });
  state.invoke.mockReset().mockResolvedValue({
    data: { ok: true, success: true, inviati: 1, errori: 0 },
    error: null as null,
  });
  state.writes.mockReset();
  const query: Record<string, unknown> = {};
  for (const k of ["select", "eq", "order", "overlaps"]) query[k] = () => query;
  query.insert = (v: unknown) => {
    state.writes(v);
    return query;
  };
  query.update = (v: unknown) => {
    state.writes(v);
    return query;
  };
  query.single = async () => ({
    data: { id: "campaign" },
    error: null as null,
  });
  query.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({
      data: [{ id: state.user, nome: "Native SMS" }],
      error: null as null,
    }).then(resolve);
  state.from.mockReset().mockReturnValue(query);
});
afterEach(cleanup);
describe("SMS UI and API hook capabilities", () => {
  it("contacts aggregate and result3 do not enable preparation or delivery", () => {
    rule(3);
    const { result } = renderHook(useSmsMarketingAccess, {
      wrapper: wrapper(),
    });
    expect(state.p.canViewMarketing).toBe(true);
    expect(result.current).toMatchObject({
      prepare: false,
      send: false,
      results: true,
      readSources: true,
      native: false,
    });
  });
  it("preparation and delivery are independent, including read-only sources", () => {
    rule(1);
    const { result, rerender } = renderHook(useSmsMarketingAccess, {
      wrapper: wrapper(),
    });
    expect(result.current).toMatchObject({ prepare: true, send: false });
    state.p.solaLettura = true;
    rerender();
    expect(result.current).toMatchObject({
      prepare: false,
      send: false,
      readSources: true,
    });
  });
  it("initial snapshot loading suspends queries without granting access", () => {
    rule(3);
    state.loading = true;
    const { result } = renderHook(() => useSmsLog("campaign"), {
      wrapper: wrapper(),
    });
    expect(result.current.logs).toEqual([]);
    expect(state.rpc).not.toHaveBeenCalled();
    expect(state.from).not.toHaveBeenCalled();
  });
  it("prepare1 creates a real persisted draft and never invokes the sender", async () => {
    rule(1);
    const { result } = renderHook(useSmsCampagne, { wrapper: wrapper() });
    await act(async () => {
      await result.current.create({
        nome: "Prepared",
        messaggio: "Body",
        mittente: "Company",
        tipo: "immediata",
        programmata_per: null,
        filtro_tags: [],
      });
    });
    expect(state.writes).toHaveBeenCalledWith(
      expect.objectContaining({ company_id: "company", stato: "bozza" }),
    );
    expect(state.invoke).not.toHaveBeenCalled();
    await expect(result.current.avvia("campaign")).rejects.toThrow(
      "Operazione non autorizzata",
    );
  });
  it("pure delivery2 invokes the existing persisted campaign endpoint without draft writes", async () => {
    rule(2);
    const { result } = renderHook(useSmsCampagne, { wrapper: wrapper() });
    await act(async () => {
      await result.current.avvia("persisted-campaign");
    });
    expect(state.invoke).toHaveBeenCalledWith("invia-sms", {
      body: { company_id: "company", campagna_id: "persisted-campaign" },
    });
    expect(state.writes).not.toHaveBeenCalled();
  });
  it("CRM manual SMS retains its native route without a coarse SMS prerequisite", async () => {
    const { result } = renderHook(useSendSms, { wrapper: wrapper() });
    await act(async () => {
      await result.current.sendSmsAsync({
        to_number: "+393331234567",
        body: "Native contact body",
      });
    });
    expect(state.invoke).toHaveBeenCalledWith(
      "telnyx-send-sms",
      expect.objectContaining({
        body: expect.objectContaining({ body: "Native contact body" }),
      }),
    );
  });
  it("explicit deny2 prevents the manual source hook before any provider endpoint", async () => {
    rule(2, "deny");
    const { result } = renderHook(useSendSms, { wrapper: wrapper() });
    await expect(
      result.current.sendSmsAsync({
        to_number: "+393331234567",
        body: "Denied",
      }),
    ).rejects.toThrow("Operazione non autorizzata");
    expect(state.invoke).not.toHaveBeenCalled();
  });
  it("positive results use the finite API and immediately mask a warm cache after deny", async () => {
    rule(3);
    const { result, rerender } = renderHook(() => useSmsLog("campaign"), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.logs).toHaveLength(1));
    expect(state.rpc).toHaveBeenCalledWith(
      "authorization_sms_campaign_receipts",
      { _company: "company", _campaign: "campaign" },
    );
    expect(state.from).not.toHaveBeenCalled();
    rule(3, "deny");
    rerender();
    expect(result.current.logs).toEqual([]);
    expect(result.current.stats.inviati).toBe(0);
  });
  it("same-company actor change cannot reuse another actor receipt cache", async () => {
    rule(3);
    state.rpc.mockImplementation(async () => ({
      data: [{ id: state.user }],
      error: null as null,
    }));
    const { result, rerender } = renderHook(() => useSmsLog("campaign"), {
      wrapper: wrapper(),
    });
    await waitFor(() => expect(result.current.logs[0]?.id).toBe("actor-a"));
    state.user = "actor-b";
    rerender();
    expect(result.current.logs).toEqual([]);
    await waitFor(() => expect(result.current.logs[0]?.id).toBe("actor-b"));
  });
  it("result3 opens the actual hub without paid activation, manual send or automations", () => {
    rule(3);
    render(
      <MemoryRouter>
        <SmsPage />
      </MemoryRouter>,
      { wrapper: wrapper() },
    );
    expect(screen.getByText("Source SMS results")).toBeTruthy();
    expect(screen.queryByText("Native paid activation")).toBeNull();
    expect(screen.queryByText("Native topup")).toBeNull();
    expect(screen.queryByRole("tab", { name: "Invia ora" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Automazioni" })).toBeNull();
  });
  it("send2 lands on the actual composer without requiring preparation1 or native coarse SMS", () => {
    rule(2);
    render(
      <MemoryRouter>
        <SmsPage />
      </MemoryRouter>,
      { wrapper: wrapper() },
    );
    expect(screen.getByText("Authorized SMS composer")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Panoramica" })).toBeNull();
    expect(screen.queryByText("Native paid activation")).toBeNull();
  });
  it("native setup remains on its original paid activation path", () => {
    state.p.canViewSmsMarketing = true;
    render(
      <MemoryRouter>
        <SmsPage />
      </MemoryRouter>,
      { wrapper: wrapper() },
    );
    expect(screen.getByText("Native paid activation")).toBeTruthy();
  });
});
