import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const api = vi.hoisted(() => ({
  invoke: vi.fn(),
  status: { enabled: true, suspended: false, sessions: [{ id: "s", state: "connected", phone: "393339999999" }] },
}));
vi.mock(
  "@/hooks/useCompanyWhatsappLocale",
  () => ({
    useCompanyWhatsappLocale: () => ({ data: api.status }),
    companyWaInvoke: api.invoke,
  }),
);
import Inbox from "@/components/whatsapp-locale/CompanyWhatsappLocaleInbox";
const messages = [{
  id: "m1",
  session_id: "s",
  chat_id: "393331111111@c.us",
  direction: "inbound",
  body: "A",
  status: "received",
  created_at: "2026-12-01T10:00:00Z",
}, {
  id: "m2",
  session_id: "s",
  chat_id: "393332222222@c.us",
  direction: "inbound",
  body: "B",
  status: "received",
  created_at: "2026-12-01T10:00:00Z",
}];
function readData(action: string, params: Record<string, unknown> = {}):
  | { threads: typeof messages; next_cursor: null }
  | { messages: typeof messages; next_cursor: null }
  | undefined {
  if (action === "threads") return { threads: messages, next_cursor: null };
  if (action === "thread_messages") {
    return {
      messages: messages.filter((m) => m.chat_id === params.chat_id),
      next_cursor: null,
    };
  }
  return undefined;
}
function mount(canSend = true) {
  return render(
    <QueryClientProvider
      client={new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })}
    >
      <Inbox companyId="a" canSend={canSend} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  api.status.suspended = false;
  api.invoke.mockReset();
  api.invoke.mockImplementation(async (
    action: string,
    _company: string,
    params: Record<string, unknown>,
  ) => readData(action, params) ?? { ok: true });
});
afterEach(cleanup);
describe("Company WhatsApp inbox draft and permissions", () => {
  it("shows inbound previews, the Local provider and the receiving company number",async()=>{
    mount();
    const thread=await screen.findByRole("button",{name:messages[0].chat_id});
    expect(thread).toHaveTextContent("Ricevuto: A");
    expect(thread).toHaveTextContent("Locale · +393339999999");
    fireEvent.click(thread);
    expect(screen.getByText("Canale: WhatsApp Locale")).toBeInTheDocument();
    expect(screen.getByText("Numero aziendale: +393339999999")).toBeInTheDocument();
    expect(await screen.findByText(/Ricevuto · WhatsApp Locale/)).toBeInTheDocument();
  });
  it("blocks replies when the provider is suspended even if the caller permits sends",async()=>{
    api.status.suspended=true;
    mount();
    fireEvent.click(await screen.findByRole("button",{name:messages[0].chat_id}));
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp Locale"),{target:{value:"Risposta"}});
    expect(screen.getByRole("button",{name:"Invia con questo numero WhatsApp Locale"})).toBeDisabled();
    expect(api.invoke.mock.calls.filter(([action])=>action==="send_text")).toHaveLength(0);
  });

  it("preserves the draft in another chat when the previous send completes", async () => {
    let finish: () => void = () => {};
    api.invoke.mockImplementation(async (
      action: string,
      _company: string,
      params: Record<string, unknown>,
    ) =>
      readData(action, params) ?? await new Promise((r) => {
        finish = () => r({ ok: true });
      })
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "393331111111@c.us" }),
    );
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp Locale"), {
      target: { value: "Draft A" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Invia con questo numero WhatsApp Locale",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "393332222222@c.us" }));
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp Locale"), {
      target: { value: "Draft B" },
    });
    await act(async () => {
      finish();
    });
    expect(screen.getByLabelText("Risposta WhatsApp Locale")).toHaveValue(
      "Draft B",
    );
  });
  it("preserves edits to the current draft made while an older version was sending", async () => {
    let finish: () => void = () => {};
    api.invoke.mockImplementation(async (
      action: string,
      _company: string,
      params: Record<string, unknown>,
    ) =>
      readData(action, params) ?? await new Promise((r) => {
        finish = () => r({ ok: true });
      })
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "393331111111@c.us" }),
    );
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp Locale"), {
      target: { value: "Original" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Invia con questo numero WhatsApp Locale",
      }),
    );
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp Locale"), {
      target: { value: "Next message" },
    });
    await act(async () => {
      finish();
    });
    expect(screen.getByLabelText("Risposta WhatsApp Locale")).toHaveValue(
      "Next message",
    );
  });
  it("hides send controls from a viewer while keeping conversation history", async () => {
    mount(false);
    fireEvent.click(
      await screen.findByRole("button", { name: "393331111111@c.us" }),
    );
    expect(await screen.findByText("A")).toBeInTheDocument();
    expect(screen.queryByLabelText("Risposta WhatsApp Locale")).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "Invia con questo numero WhatsApp Locale",
      }),
    ).toBeNull();
    expect(screen.getByText(/Stai consultando i messaggi/)).toBeInTheDocument();
  });
  it("clears only the successfully submitted unchanged draft", async () => {
    api.invoke.mockImplementation(async (
      action: string,
      _company: string,
      params: Record<string, unknown>,
    ) => readData(action, params) ?? { ok: true });
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: "393331111111@c.us" }),
    );
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp Locale"), {
      target: { value: "Original" },
    });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Invia con questo numero WhatsApp Locale",
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Risposta WhatsApp Locale")).toHaveValue("")
    );
  });
});

describe("Company WhatsApp paginated history", () => {
  it("keeps an older conversation reachable when another chat has over 100 messages and loads older messages", async () => {
    const bulk = Array.from(
      { length: 105 },
      (_, i) => ({
        ...messages[0],
        id: `bulk-${104 - i}`,
        body: `History ${104 - i}`,
        created_at: new Date(Date.UTC(2026, 11, 1, 10, 0, 104 - i))
          .toISOString(),
      }),
    );
    api.invoke.mockImplementation(
      async (
        action: string,
        _company: string,
        params: Record<string, unknown>,
      ) => {
        if (action === "threads") {
          return { threads: [bulk[0], messages[1]], next_cursor: null };
        }
        if (action === "thread_messages") {
          if (params.chat_id === messages[1].chat_id) {
            return { messages: [messages[1]], next_cursor: null };
          }
          const offset = params.before_id
            ? bulk.findIndex((m) => m.id === params.before_id) + 1
            : 0;
          const page = bulk.slice(offset, offset + 50), last = page.at(-1);
          return {
            messages: page,
            next_cursor: offset + 50 < bulk.length
              ? { before: last!.created_at, before_id: last!.id }
              : null,
          };
        }
        return { ok: true };
      },
    );
    mount();
    fireEvent.click(
      await screen.findByRole("button", { name: messages[1].chat_id }),
    );
    expect(await screen.findByText("B")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: messages[0].chat_id }));
    expect(await screen.findByText("History 104")).toBeInTheDocument();
    expect(screen.queryByText("History 0")).toBeNull();
    fireEvent.click(
      await screen.findByRole("button", { name: "Carica messaggi precedenti" }),
    );
    expect(await screen.findByText("History 5")).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Carica messaggi precedenti" }),
    );
    expect(await screen.findByText("History 0")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Carica messaggi precedenti" }))
      .toBeNull();
    expect(api.invoke.mock.calls.some(([action]) => action === "inbox")).toBe(
      false,
    );
  });
  it("loads another page of conversations independently from message history", async () => {
    api.invoke.mockImplementation(
      async (
        action: string,
        _company: string,
        params: Record<string, unknown>,
      ) => {
        if (action === "threads") {
          return params.before_id
            ? { threads: [messages[1]], next_cursor: null }
            : {
              threads: [messages[0]],
              next_cursor: {
                before: messages[0].created_at,
                before_id: messages[0].id,
              },
            };
        }
        return readData(action, params) ?? { ok: true };
      },
    );
    mount();
    expect(await screen.findByRole("button", { name: messages[0].chat_id }))
      .toBeInTheDocument();
    expect(screen.queryByRole("button", { name: messages[1].chat_id }))
      .toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: "Carica altre conversazioni" }),
    );
    expect(await screen.findByRole("button", { name: messages[1].chat_id }))
      .toBeInTheDocument();
  });
});

describe("Company WhatsApp conversation refresh", () => {
  it("filters by preview and displays readable phone numbers instead of technical chat IDs",async()=>{
    mount();
    const first=await screen.findByRole("button",{name:messages[0].chat_id});
    expect(first).toHaveTextContent("+393331111111");
    expect(first).not.toHaveTextContent("@c.us");
    fireEvent.change(screen.getByLabelText("Cerca conversazioni"),{target:{value:"111111"}});
    expect(screen.queryByRole("button",{name:messages[1].chat_id})).toBeNull();
    fireEvent.change(screen.getByLabelText("Cerca conversazioni"),{target:{value:"nessuna corrispondenza"}});
    expect(screen.getByText("Nessuna conversazione corrisponde alla ricerca.")).toBeInTheDocument();
  });
  it("reloads the persisted outgoing message in both the chat and the thread list after sending",async()=>{
    let rows=messages.slice();
    api.invoke.mockImplementation(async(action:string,_company:string,params:Record<string,unknown>)=>{
      if(action === "threads") return {threads:[...new Map(rows.map(m=>[m.chat_id,m] as const).reverse()).values()],next_cursor:null};
      if(action === "thread_messages") return {messages:rows.filter(m=>m.chat_id === params.chat_id),next_cursor:null};
      if(action === "send_text") {rows=[{...messages[0],id:"sent-message",body:String(params.text),direction:"outbound",status:"sent",created_at:"2026-12-03T19:00:00Z"},...rows];return {ok:true};}
      return {ok:true};
    });
    mount();
    fireEvent.click(await screen.findByRole("button",{name:messages[0].chat_id}));
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp Locale"),{target:{value:"Conferma sopralluogo"}});
    fireEvent.click(screen.getByRole("button",{name:"Invia con questo numero WhatsApp Locale"}));
    await waitFor(()=>expect(screen.getByRole("log",{name:"Messaggi della conversazione"})).toHaveTextContent("Conferma sopralluogo"));
    await waitFor(()=>expect(screen.getByRole("button",{name:messages[0].chat_id})).toHaveTextContent("In uscita: Conferma sopralluogo"));
    expect(screen.getByLabelText("Risposta WhatsApp Locale")).toHaveValue("");
    expect(screen.getByText(/Accettato dal provider/)).toBeInTheDocument();
  });
});
