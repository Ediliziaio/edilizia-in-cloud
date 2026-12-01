import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
type TestStatus = {
  enabled: boolean;
  record_only?: boolean;
  sessions: { id: string; state: string; phone: string }[];
};
const api = vi.hoisted(() => ({
  status: {
    enabled: true,
    sessions: [{ id: "session-a", state: "connected", phone: "393331111111" }],
  } as TestStatus,
  permission: true,
  invoke: vi.fn(async (
    _action: string,
    _company: string,
    _params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> => ({ ok: true })),
}));
vi.mock(
  "@/hooks/useCompanyWhatsappLocale",
  () => ({
    useCompanyWhatsappLocale: () => ({ data: api.status }),
    companyWaInvoke: api.invoke,
  }),
);
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({
    isLoading: false,
    solaLettura: false,
    canEditCustomers: api.permission,
    canEditMarketingOpportunities: api.permission,
    canEditOrders: api.permission,
    canEditPreventivi: api.permission,
    canManageSuppliers: api.permission,
    canEditOperai: api.permission,
    canEditPersone: api.permission,
    canEditSettingsOrders: api.permission,
  }),
}));
import { CompanyWhatsappAction } from "@/components/whatsapp-locale/CompanyWhatsappAction";
beforeEach(() => {
  api.status = {
    enabled: true,
    sessions: [{ id: "session-a", state: "connected", phone: "393331111111" }],
  };
  api.permission = true;
  api.invoke.mockReset();
  api.invoke.mockImplementation(async (action) =>
    action === "context_messages"
      ? { messages: [], next_cursor: null }
      : { ok: true }
  );
});
afterEach(cleanup);
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    {children}
  </QueryClientProvider>
);
const renderAction = () =>
  render(
    <CompanyWhatsappAction
      companyId="company-a"
      context={{ type: "customer", id: "customer-a" }}
      recipientLabel="Cliente A"
      recipientPhone="+393332222222"
    />,
    { wrapper },
  );
describe("Native business context WhatsApp action", () => {
  it("hides the action for a disabled company and for a read-only role", () => {
    api.status.enabled = false;
    const view = renderAction();
    expect(screen.queryByRole("button", { name: "WhatsApp Locale" }))
      .toBeNull();
    view.unmount();
    api.status.enabled = true;
    api.permission = false;
    renderAction();
    expect(screen.queryByRole("button", { name: "WhatsApp Locale" }))
      .toBeNull();
  });
  it("sends context identity and explicit session without trusting the displayed phone as an override", async () => {
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp Locale" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Confermiamo il sopralluogo" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Invia con WhatsApp Locale" }),
    );
    await waitFor(() =>
      expect(
        api.invoke.mock.calls.filter(([action]) => action === "send_context"),
      ).toHaveLength(1)
    );
    const [action, company, payload] = api.invoke.mock.calls.find(([action]) =>
      action === "send_context"
    )!;
    expect(action).toBe("send_context");
    expect(company).toBe("company-a");
    expect(payload).toMatchObject({
      context: { type: "customer", id: "customer-a" },
      session_id: "session-a",
      text: "Confermiamo il sopralluogo",
    });
    expect(payload).not.toHaveProperty("to");
    expect(payload.request_id).toMatch(/^[a-f0-9-]{36}$/);
  });
  it("keeps authorized native record actions available for record-only operators", async () => {
    api.status.record_only = true;
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp Locale" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Aggiornamento della scheda" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Invia con WhatsApp Locale" }),
    );
    await waitFor(() =>
      expect(
        api.invoke.mock.calls.filter(([action]) => action === "send_context"),
      ).toHaveLength(1)
    );
  });
  it("requires a sender choice when multiple company sessions are connected", () => {
    api.status.sessions.push({
      id: "session-b",
      state: "connected",
      phone: "393333333333",
    });
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp Locale" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Ciao" },
    });
    expect(screen.getByRole("button", { name: "Invia con WhatsApp Locale" }))
      .toBeDisabled();
    fireEvent.change(screen.getByLabelText("Numero mittente"), {
      target: { value: "session-b" },
    });
    expect(screen.getByRole("button", { name: "Invia con WhatsApp Locale" }))
      .toBeEnabled();
  });
  it("reuses an unchanged request identity after an uncertain error", async () => {
    let failed = false;
    api.invoke.mockImplementation(async (action) => {
      if (action === "context_messages") {
        return { messages: [], next_cursor: null };
      }
      if (!failed) {
        failed = true;
        throw new Error("Esito incerto");
      }
      return { ok: true };
    });
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp Locale" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Ciao" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Invia con WhatsApp Locale" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Invia con WhatsApp Locale" }))
        .toBeEnabled()
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Invia con WhatsApp Locale" }),
    );
    await waitFor(() =>
      expect(
        api.invoke.mock.calls.filter(([action]) => action === "send_context"),
      ).toHaveLength(2)
    );
    const sends = api.invoke.mock.calls.filter(([action]) =>
      action === "send_context"
    );
    expect(sends[0][2].request_id).toBe(sends[1][2].request_id);
  });
  it("clears the draft and request state when navigating to another company or record", () => {
    const view = renderAction();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp Locale" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Private A" },
    });
    view.rerender(
      <CompanyWhatsappAction
        companyId="company-b"
        context={{ type: "customer", id: "customer-b" }}
        recipientLabel="Cliente B"
      />,
    );
    expect(screen.queryByLabelText("Messaggio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp Locale" }));
    expect(screen.getByLabelText("Messaggio")).toHaveValue("");
  });
});

describe("Native context message history", () => {
  it("loads previous context pages and signs attachments using the same scope", async () => {
    const context = { type: "customer", id: "customer-a" };
    api.invoke.mockImplementation(async (action, _company, params) => {
      if (action === "media") {
        return { url: "https://storage.example/scoped?signature=1" };
      }
      if (action !== "context_messages") return { ok: true };
      const older = !!params.before;
      return {
        messages: [{
          id: older ? "old" : "new",
          session_id: "session-a",
          chat_id: "393331111111@c.us",
          body: older ? "Messaggio precedente" : "Preventivo allegato",
          direction: "outbound",
          status: older ? "sent" : "read",
          media_path: older ? null : "company-a/customer-a/preventivo.pdf",
          media_type: older ? null : "application/pdf",
          created_at: older ? "2026-12-01T10:00:00Z" : "2026-12-01T11:00:00Z",
        }],
        next_cursor: older ? null : {
          before: "2026-12-01T11:00:00Z",
          before_id: "11111111-1111-4111-8111-111111111111",
        },
      };
    });
    vi.spyOn(window, "open").mockReturnValue(null);
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp Locale" }));
    expect(await screen.findByText("Preventivo allegato")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Carica messaggi precedenti della scheda",
      }),
    );
    expect(await screen.findByText("Messaggio precedente")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Apri allegato della scheda" }),
    );
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith("media", "company-a", {
        message_id: "new",
        context,
      })
    );
    expect(api.invoke).toHaveBeenCalledWith(
      "context_messages",
      "company-a",
      expect.objectContaining({
        context,
        before_id: "11111111-1111-4111-8111-111111111111",
      }),
    );
  });
});
