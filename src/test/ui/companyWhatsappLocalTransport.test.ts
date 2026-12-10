import { afterEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({ getSession: vi.fn(), invoke: vi.fn() }));
vi.mock(
  "@/integrations/supabase/client",
  () => ({
    supabase: {
      auth: { getSession: api.getSession },
      functions: { invoke: api.invoke },
    },
  }),
);
import { companyWaInvoke } from "@/hooks/useCompanyWhatsappLocale";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
describe("Local WhatsApp transport", () => {
  it("keeps hosted invocation as default", async () => {
    vi.stubEnv("VITE_COMPANY_OPENWA_LOCAL", "");
    api.invoke.mockResolvedValue({ data: { enabled: false }, error: null });
    expect(await companyWaInvoke("status", "a")).toEqual({ enabled: false });
    expect(api.invoke).toHaveBeenCalledWith("company-openwa", {
      body: { action: "status", company_id: "a" },
    });
  });
  it("sends authenticated requests only to the same-origin local proxy", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_COMPANY_OPENWA_LOCAL", "1");
    api.getSession.mockResolvedValue({
      data: { session: { access_token: "test-session" } },
    });
    const fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ enabled: true })),
    );
    vi.stubGlobal("fetch", fetch);
    expect(
      await companyWaInvoke("status", "a", {
        company_id: "b",
        action: "disconnect",
      }),
    ).toEqual({ enabled: true });
    expect(fetch).toHaveBeenCalledWith(
      "/__company-openwa-local/functions/v1/company-openwa",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer test-session",
        }),
        body: JSON.stringify({ company_id: "a", action: "status" }),
      }),
    );
    expect(api.invoke).not.toHaveBeenCalled();
  });
  it("does not enable local transport in a production build", async () => {
    vi.stubEnv("DEV", false);
    vi.stubEnv("VITE_COMPANY_OPENWA_LOCAL", "1");
    api.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    await companyWaInvoke("status", "a");
    expect(api.invoke).toHaveBeenCalledOnce();
    expect(api.getSession).not.toHaveBeenCalled();
  });
  it("requires an authenticated session and propagates server denial", async () => {
    vi.stubEnv("DEV", true);
    vi.stubEnv("VITE_COMPANY_OPENWA_LOCAL", "1");
    api.getSession.mockResolvedValue({ data: { session: null } });
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(companyWaInvoke("status", "a")).rejects.toThrow("Accedi");
    expect(fetch).not.toHaveBeenCalled();
    api.getSession.mockResolvedValue({
      data: { session: { access_token: "test" } },
    });
    fetch.mockResolvedValue(
      new Response(JSON.stringify({ error: "Non autorizzato" }), {
        status: 403,
      }),
    );
    await expect(companyWaInvoke("status", "a")).rejects.toThrow(
      "Non autorizzato",
    );
  });
});
