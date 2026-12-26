import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({
  invoke: vi.fn(async (
    action: string,
    _company: string | null,
    _params?: Record<string, unknown>,
  ): Promise<Record<string, unknown>> =>
    action === "admin_get"
      ? {
        access: {
          enabled: true,
          suspended: false,
          max_sessions: 1,
          daily_limit: 50,
          min_gap_seconds: 5,
          retention_days: null,
        },
        sessions: [],
        audits: [],
      }
      : {
        capacity: { max_sessions: 2 },
        sessions: [{
          id: "s",
          company_id: "a",
          phone: "393331111111",
          state: "connected",
        }],
        access: [{ company_id: "a", enabled: true, suspended: false }],
        companies: [{ id: "a", name: "Azienda di prova" }],
        counters: { processed: 10, failed: 1, queued: 2, unknown: 0 },
        alerts: [{
          alert_key: "session-error",
          company_id: "a",
          kind: "session_error",
          message: "Una sessione richiede attenzione",
          observed_at: "2026-12-01T10:00:00Z",
        }],
        service: {
          available: null,
          vpn: { state: "unknown" },
          resources: null,
        },
      }
  ),
}));
vi.mock(
  "@/hooks/useCompanyWhatsappLocale",
  () => ({ companyWaInvoke: api.invoke }),
);
import CompanyWhatsappLocaleAdmin from "@/components/whatsapp-locale/CompanyWhatsappLocaleAdmin";
import { CompanyWhatsappLocaleMonitor } from "@/components/admin/whatsapp-locale/MonitorAziende";
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {children}
  </QueryClientProvider>
);
afterEach(cleanup);
beforeEach(() => {
  api.invoke.mockClear();
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
describe("Company WhatsApp administration and monitoring", () => {
  it("persists per-company max sessions and explicitly confirmed retention", async () => {
    render(<CompanyWhatsappLocaleAdmin companyId="a" />, { wrapper });
    const max = await screen.findByLabelText("Massimo sessioni disponibili");
    fireEvent.change(max, { target: { value: "2" } });
    fireEvent.blur(max);
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "admin_access",
        "a",
        expect.objectContaining({ max_sessions: 2 }),
      )
    );
    const retention = screen.getByLabelText(
      "Conservazione messaggi e allegati",
    );
    fireEvent.change(retention, { target: { value: "90" } });
    fireEvent.blur(retention);
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "admin_access",
        "a",
        expect.objectContaining({ retention_days: 90 }),
      )
    );
    expect(window.confirm).toHaveBeenCalled();
  });
  it("does not leave a cancelled retention change displayed as though saved", async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    render(<CompanyWhatsappLocaleAdmin companyId="a" />, { wrapper });
    const retention = await screen.findByLabelText(
      "Conservazione messaggi e allegati",
    );
    fireEvent.change(retention, { target: { value: "90" } });
    fireEvent.blur(retention);
    expect(retention).toHaveValue(0);
    expect(
      api.invoke.mock.calls.filter(([action]) => action === "admin_access"),
    ).toHaveLength(0);
  });
  it("shows readable company names and does not invent VPN or resource health", async () => {
    render(<CompanyWhatsappLocaleMonitor />, { wrapper });
    expect(await screen.findByRole("cell", { name: "Azienda di prova" }))
      .toBeInTheDocument();
    expect(screen.getByText("Non rilevata")).toBeInTheDocument();
    expect(screen.getByText("RAM").parentElement).toHaveTextContent("RAMNon rilevato");
    expect(screen.getByText("Messaggi elaborati").closest(".dato")).toHaveTextContent("10");
    expect(screen.getByText("In coda").closest(".dato")).toHaveTextContent("2");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Una sessione richiede attenzione",
    );
  });
  it("sends company and state filters to the authorized backend", async () => {
    render(<CompanyWhatsappLocaleMonitor />, { wrapper });
    await screen.findByRole("cell", { name: "Azienda di prova" });
    fireEvent.change(screen.getByLabelText("Filtra azienda"), {
      target: { value: "a" },
    });
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "admin_monitor",
        null,
        expect.objectContaining({ filter_company_id: "a" }),
      )
    );
    fireEvent.change(screen.getByLabelText("Filtra stato"), {
      target: { value: "error" },
    });
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith(
        "admin_monitor",
        null,
        expect.objectContaining({ filter_company_id: "a", status: "error" }),
      )
    );
  });
});
