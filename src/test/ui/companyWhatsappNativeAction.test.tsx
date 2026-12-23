import { Blob as NodeBlob, File as NodeFile } from "node:buffer";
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
  history_allowed?: boolean;
  suspended?: boolean;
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
  Element.prototype.scrollIntoView = vi.fn();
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
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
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
  it("keeps scoped history without any sending controls when disabled or suspended", async () => {
    api.status.enabled = false;
    api.status.history_allowed = true;
    const view = renderAction();
    fireEvent.click(screen.getByRole("button", { name: "Storico WhatsApp QR Code" }));
    expect(await screen.findByText("Messaggi di questa scheda")).toBeInTheDocument();
    expect(screen.queryByLabelText("Messaggio")).toBeNull();
    expect(screen.queryByRole("button", { name: "Invia con WhatsApp QR Code" })).toBeNull();
    expect(api.invoke).toHaveBeenCalledWith("context_messages", "company-a", expect.objectContaining({context:{type:"customer",id:"customer-a"}}));
    view.unmount();
    api.status.enabled = true;
    api.status.suspended = true;
    renderAction();
    expect(screen.getByRole("button", { name: "Storico WhatsApp QR Code" })).toBeInTheDocument();
  });
  it("honors a history-only native adapter even while the sending channel is enabled",async()=>{
    api.status.history_allowed=true;
    render(<CompanyWhatsappAction companyId="company-a" context={{type:"quote",id:"closed-quote"}} canSend={false}/>,{wrapper});
    fireEvent.click(screen.getByRole("button",{name:"Storico WhatsApp QR Code"}));
    expect(await screen.findByText("Messaggi di questa scheda")).toBeInTheDocument();
    expect(screen.queryByRole("button",{name:"Invia con WhatsApp QR Code"})).toBeNull();
  });
  it("does not extend historical access to a role without context edit permission", () => {
    api.status.history_allowed = true;
    api.status.enabled = false;
    api.permission = false;
    renderAction();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("generates and attaches a verified PDF on request, then sends its bytes with the native scope", async () => {
    vi.stubGlobal("File", NodeFile);
    const generate = vi.fn(async () => new NodeBlob(["%PDF-1.7\nexample"], {type:"application/pdf"}) as unknown as Blob);
    render(<CompanyWhatsappAction companyId="company-a" context={{type:"quote",id:"quote-a"}} recipientPhone="+39 3331234567"
      document={{name:"preventivo.pdf",generate}} />, {wrapper});
    fireEvent.click(screen.getByRole("button", {name:"WhatsApp QR Code"}));
    expect(generate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name:"Prepara PDF della scheda"}));
    expect(await screen.findByText("Allegato: preventivo.pdf")).toBeInTheDocument();
    expect(api.invoke.mock.calls.filter(([action])=>action==="send_context")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", {name:"Invia con WhatsApp QR Code"}));
    await waitFor(()=>expect(api.invoke).toHaveBeenCalledWith("send_context","company-a",expect.objectContaining({
      context:{type:"quote",id:"quote-a"},session_id:"session-a",media_type:"application/pdf",media_base64:btoa("%PDF-1.7\nexample"),expected_recipient_phone:"393331234567"
    })));
  });

  it("freezes the expected phone before the renderer awaits, even if the record phone changes",async()=>{
    vi.stubGlobal("File",NodeFile);
    let resolvePdf!: (blob:Blob)=>void;
    const generate=vi.fn(()=>new Promise<Blob>((resolve)=>{resolvePdf=resolve;}));
    const view=render(<CompanyWhatsappAction companyId="company-a" context={{type:"quote",id:"quote-a"}}
      recipientPhone="+39 3331111111" document={{name:"snapshot.pdf",generate}}/>,{wrapper});
    fireEvent.click(screen.getByRole("button",{name:"WhatsApp QR Code"}));
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF della scheda"}));
    expect(generate).toHaveBeenCalledOnce();
    view.rerender(<CompanyWhatsappAction companyId="company-a" context={{type:"quote",id:"quote-a"}}
      recipientPhone="+39 3332222222" document={{name:"snapshot.pdf",generate}}/>);
    resolvePdf(new NodeBlob(["%PDF-1.7\nsnapshot"]) as unknown as Blob);
    await screen.findByText("Allegato: snapshot.pdf");
    fireEvent.click(screen.getByRole("button",{name:"Invia con WhatsApp QR Code"}));
    await waitFor(()=>expect(api.invoke).toHaveBeenCalledWith("send_context","company-a",expect.objectContaining({expected_recipient_phone:"393331111111"})));
  });
  it("refuses PDF generation if the native record phone is missing or invalid",async()=>{
    const generate=vi.fn(async()=>new NodeBlob(["%PDF-1.7"]) as unknown as Blob);
    render(<CompanyWhatsappAction companyId="company-a" context={{type:"quote",id:"quote-a"}}
      recipientPhone="123" document={{name:"snapshot.pdf",generate}}/>,{wrapper});
    fireEvent.click(screen.getByRole("button",{name:"WhatsApp QR Code"}));
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF della scheda"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Prepara PDF della scheda"})).toBeEnabled());
    expect(generate).not.toHaveBeenCalled();
    expect(screen.getByRole("button",{name:"Invia con WhatsApp QR Code"})).toBeDisabled();
  });
  it("clears the generated recipient precondition when a manual upload replaces the PDF",async()=>{
    vi.stubGlobal("File",NodeFile);
    render(<CompanyWhatsappAction companyId="company-a" context={{type:"quote",id:"quote-a"}}
      recipientPhone="+393331111111" document={{name:"snapshot.pdf",generate:async()=>new NodeBlob(["%PDF-1.7"]) as unknown as Blob}}/>,{wrapper});
    fireEvent.click(screen.getByRole("button",{name:"WhatsApp QR Code"}));
    fireEvent.click(screen.getByRole("button",{name:"Prepara PDF della scheda"}));
    await screen.findByText("Allegato: snapshot.pdf");
    fireEvent.change(screen.getByLabelText("Foto o PDF, massimo 8 MB"),{target:{files:[new NodeFile(["%PDF-1.7 manual"],"manual.pdf",{type:"application/pdf"})]}});
    fireEvent.click(screen.getByRole("button",{name:"Invia con WhatsApp QR Code"}));
    await waitFor(()=>expect(api.invoke.mock.calls.filter(([action])=>action==="send_context")).toHaveLength(1));
    const payload=api.invoke.mock.calls.find(([action])=>action==="send_context")![2];
    expect(payload).not.toHaveProperty("expected_recipient_phone");
  });
  it("rejects an invalid generated PDF without enabling an attachment-only send", async () => {
    render(<CompanyWhatsappAction companyId="company-a" context={{type:"order",id:"order-a"}} recipientPhone="+393331234567"
      document={{name:"commessa.pdf",generate:async()=>new NodeBlob(["<html>error</html>"]) as unknown as Blob}} />, {wrapper});
    fireEvent.click(screen.getByRole("button", {name:"WhatsApp QR Code"}));
    fireEvent.click(screen.getByRole("button", {name:"Prepara PDF della scheda"}));
    await waitFor(()=>expect(screen.getByRole("button",{name:"Prepara PDF della scheda"})).toBeEnabled());
    expect(screen.queryByText("Allegato: commessa.pdf")).toBeNull();
    expect(screen.getByRole("button",{name:"Invia con WhatsApp QR Code"})).toBeDisabled();
  });

  it("hides the action for a disabled company and for a read-only role", () => {
    api.status.enabled = false;
    const view = renderAction();
    expect(screen.queryByRole("button", { name: "WhatsApp QR Code" }))
      .toBeNull();
    view.unmount();
    api.status.enabled = true;
    api.permission = false;
    renderAction();
    expect(screen.queryByRole("button", { name: "WhatsApp QR Code" }))
      .toBeNull();
  });
  it("sends context identity and explicit session without trusting the displayed phone as an override", async () => {
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp QR Code" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Confermiamo il sopralluogo" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Invia con WhatsApp QR Code" }),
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
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp QR Code" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Aggiornamento della scheda" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Invia con WhatsApp QR Code" }),
    );
    await waitFor(() =>
      expect(
        api.invoke.mock.calls.filter(([action]) => action === "send_context"),
      ).toHaveLength(1)
    );
  });
  it("requires a sender choice when multiple company sessions are connected", async () => {
    api.status.sessions.push({
      id: "session-b",
      state: "connected",
      phone: "393333333333",
    });
    renderAction();
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp QR Code" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Ciao" },
    });
    expect(screen.getByRole("button", { name: "Invia con WhatsApp QR Code" }))
      .toBeDisabled();
    fireEvent.click(screen.getByRole("combobox", {name: "Numero mittente"}));
    fireEvent.click(await screen.findByRole("option", {name: "+393333333333"}));
    expect(screen.getByRole("button", { name: "Invia con WhatsApp QR Code" }))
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
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp QR Code" }));
    fireEvent.change(screen.getByLabelText("Messaggio"), {
      target: { value: "Ciao" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Invia con WhatsApp QR Code" }),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Invia con WhatsApp QR Code" }))
        .toBeEnabled()
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Invia con WhatsApp QR Code" }),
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
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp QR Code" }));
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
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp QR Code" }));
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
    fireEvent.click(screen.getByRole("button", { name: "WhatsApp QR Code" }));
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
