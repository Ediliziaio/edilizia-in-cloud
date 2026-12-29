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
const rights = vi.hoisted(() => ({ read: true, queueRead: true, queue: true, overlaySend: true, key: "qa" }));
vi.mock("@/hooks/useWhatsAppAccess", () => ({ useWhatsAppAccess: () => rights }));
const draftFiles = vi.hoisted(() => new Map<string, File[]>());
vi.mock("@/lib/conversazioni/bozzaEmail", () => ({
  leggiFileBozza: async (key: string) => draftFiles.get(key) ?? [],
  salvaFileBozza: async (key: string, files: File[]) => { draftFiles.set(key, files); },
}));
const identity = vi.hoisted(() => ({ id: "qa-user" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: identity }) }));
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
function mount(canSend = true, companyId = "a") {
  return render(
    <QueryClientProvider
      client={new QueryClient({
        defaultOptions: { queries: { retry: false } },
      })}
    >
      <Inbox companyId={companyId} canSend={canSend} />
    </QueryClientProvider>,
  );
}
beforeEach(() => {
  rights.read = true;
  identity.id = "qa-user";
  sessionStorage.clear();
  draftFiles.clear();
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
  it("non carica conversazioni dopo una revoca di lettura", () => {
    rights.read = false;
    mount();
    expect(api.invoke).not.toHaveBeenCalled();
    expect(screen.queryByText(messages[0].body)).toBeNull();
  });
  it("restores separate text and attachments after changing chat and reopening the inbox", async () => {
    const view = mount();
    fireEvent.click(await screen.findByRole("button", { name: messages[0].chat_id }));
    await waitFor(() => expect(screen.getByLabelText("Risposta WhatsApp QR Code")).not.toBeDisabled());
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"), { target: { value: "Bozza A" } });
    const file = new File(["PDF dimostrativo"], "bozza-a.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText("Foto o PDF, massimo 8 MB"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: messages[1].chat_id }));
    await waitFor(() => expect(screen.getByLabelText("Risposta WhatsApp QR Code")).not.toBeDisabled());
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("");
    expect(screen.queryByText("bozza-a.pdf")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"), { target: { value: "Bozza B" } });
    fireEvent.click(screen.getByRole("button", { name: messages[0].chat_id }));
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("Bozza A");
    expect(await screen.findByText("Allegato: bozza-a.pdf")).toBeInTheDocument();
    view.unmount();
    mount();
    fireEvent.click(await screen.findByRole("button", { name: messages[1].chat_id }));
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("Bozza B");
    fireEvent.click(screen.getByRole("button", { name: messages[0].chat_id }));
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("Bozza A");
    expect(await screen.findByText("Allegato: bozza-a.pdf")).toBeInTheDocument();
    expect(api.invoke.mock.calls.filter(([action]) => action === "send_text" || action === "send_media")).toHaveLength(0);
  });

  it("isolates drafts across companies and signed-in users", async () => {
    let view = mount();
    fireEvent.click(await screen.findByRole("button", { name: messages[0].chat_id }));
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"), { target: { value: "Solo azienda A" } });
    view.unmount();
    view = mount(true, "b");
    fireEvent.click(await screen.findByRole("button", { name: messages[0].chat_id }));
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("");
    view.unmount();
    identity.id = "another-user";
    view = mount();
    fireEvent.click(await screen.findByRole("button", { name: messages[0].chat_id }));
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("");
    view.unmount();
    rights.read = true;
  identity.id = "qa-user";
    mount();
    fireEvent.click(await screen.findByRole("button", { name: messages[0].chat_id }));
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("Solo azienda A");
  });
  it("shows inbound previews, the Local provider and the receiving company number",async()=>{
    mount();
    const thread=await screen.findByRole("button",{name:messages[0].chat_id});
    expect(thread).toHaveTextContent("Ricevuto: A");
    expect(thread).toHaveTextContent("QR Code · +393339999999");
    fireEvent.click(thread);
    expect(screen.getByText("Canale: WhatsApp QR Code")).toBeInTheDocument();
    // Nella conversazione il numero aziendale non sta sotto il nome del cliente: veniva preso per il suo.
    expect(screen.queryByText(/^Numero aziendale:/)).not.toBeInTheDocument();
    expect(await screen.findByText(/Ricevuto · WhatsApp QR Code/)).toBeInTheDocument();
  });
  it("blocks replies when the provider is suspended even if the caller permits sends",async()=>{
    api.status.suspended=true;
    mount();
    fireEvent.click(await screen.findByRole("button",{name:messages[0].chat_id}));
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"),{target:{value:"Risposta"}});
    expect(screen.getByRole("button",{name:"Invia con questo numero WhatsApp QR Code"})).toBeDisabled();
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
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"), {
      target: { value: "Draft A" },
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Invia con questo numero WhatsApp QR Code" })).toBeEnabled());
    fireEvent.click(
      screen.getByRole("button", {
        name: "Invia con questo numero WhatsApp QR Code",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "393332222222@c.us" }));
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"), {
      target: { value: "Draft B" },
    });
    await act(async () => {
      finish();
    });
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue(
      "Draft B",
    );
    fireEvent.click(screen.getByRole("button", { name: messages[0].chat_id }));
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("");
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
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"), {
      target: { value: "Original" },
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Invia con questo numero WhatsApp QR Code" })).toBeEnabled());
    fireEvent.click(
      screen.getByRole("button", {
        name: "Invia con questo numero WhatsApp QR Code",
      }),
    );
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"), {
      target: { value: "Next message" },
    });
    await act(async () => {
      finish();
    });
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue(
      "Next message",
    );
  });
  it("hides send controls from a viewer while keeping conversation history", async () => {
    mount(false);
    fireEvent.click(
      await screen.findByRole("button", { name: "393331111111@c.us" }),
    );
    expect(await screen.findByText("A")).toBeInTheDocument();
    expect(screen.queryByLabelText("Risposta WhatsApp QR Code")).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: "Invia con questo numero WhatsApp QR Code",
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
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"), {
      target: { value: "Original" },
    });
    await waitFor(() => expect(screen.getByRole("button", { name: "Invia con questo numero WhatsApp QR Code" })).toBeEnabled());
    fireEvent.click(
      screen.getByRole("button", {
        name: "Invia con questo numero WhatsApp QR Code",
      }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("")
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
    fireEvent.change(screen.getByLabelText("Risposta WhatsApp QR Code"),{target:{value:"Conferma sopralluogo"}});
    await waitFor(() => expect(screen.getByRole("button", { name: "Invia con questo numero WhatsApp QR Code" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button",{name:"Invia con questo numero WhatsApp QR Code"}));
    await waitFor(()=>expect(screen.getByRole("log",{name:"Messaggi della conversazione"})).toHaveTextContent("Conferma sopralluogo"));
    await waitFor(()=>expect(screen.getByRole("button",{name:messages[0].chat_id})).toHaveTextContent("In uscita: Conferma sopralluogo"));
    expect(screen.getByLabelText("Risposta WhatsApp QR Code")).toHaveValue("");
    expect(screen.getByText(/Accettato dal provider/)).toBeInTheDocument();
  });
});

it("archivia solo nella scheda e permette il ripristino senza inviare", async()=>{
  const view=mount();
  fireEvent.click(await screen.findByRole("button",{name:messages[0].chat_id}));
  fireEvent.click(screen.getByText("Dettagli"));
  fireEvent.click(screen.getByText("Fissa in alto"));
  fireEvent.click(screen.getByText("Archivia"));
  view.unmount();
  mount();
  await screen.findByRole("button",{name:messages[1].chat_id});
  expect(screen.queryByRole("button",{name:messages[0].chat_id})).toBeNull();
  fireEvent.click(screen.getByText("Archiviate"));
  fireEvent.click(screen.getByRole("button",{name:messages[0].chat_id}));
  fireEvent.click(screen.getByText("Dettagli"));
  fireEvent.click(screen.getByText("Ripristina"));
  fireEvent.click(screen.getByText("Tutte"));
  expect(screen.getByRole("button",{name:messages[0].chat_id})).toHaveTextContent("★");
  expect(api.invoke.mock.calls.every(([action])=>["threads","thread_messages"].includes(action))).toBe(true);
});

it("incolla un allegato e inserisce un testo rapido solo nella bozza", async()=>{
  mount();
  fireEvent.click(await screen.findByRole("button",{name:messages[0].chat_id}));
  const field=screen.getByLabelText("Risposta WhatsApp QR Code");
  await waitFor(()=>expect(field).not.toBeDisabled());
  fireEvent.change(field,{target:{value:"/"}});
  fireEvent.click(screen.getByText("Grazie, abbiamo ricevuto il documento."));
  expect(field).toHaveValue("Grazie, abbiamo ricevuto il documento.");
  fireEvent.paste(field,{clipboardData:{files:[new File(["foto"],"foto.png",{type:"image/png"})]}});
  expect(await screen.findByText("Allegato: foto.png")).toBeInTheDocument();
  expect(api.invoke.mock.calls.some(([action])=>action.startsWith("send_"))).toBe(false);
});

it("cerca anche nelle pagine precedenti solo su richiesta", async()=>{
  api.invoke.mockImplementation(async (action:string,_c:string,params:Record<string,unknown>)=>{
    if(action==="threads") return readData(action,params);
    const old=!!params.before_id;
    return { messages:[old ? {...messages[0],id:"old",body:"Sopralluogo precedente"} : messages[0]],
      next_cursor:old?null:{before:messages[0].created_at,before_id:"m1"} };
  });
  mount();
  fireEvent.click(await screen.findByRole("button",{name:messages[0].chat_id}));
  fireEvent.click(screen.getByText("Dettagli"));
  fireEvent.change(screen.getByLabelText("Cerca nei messaggi caricati"),{target:{value:"sopralluogo"}});
  expect(screen.queryByText("Sopralluogo precedente")).toBeNull();
  fireEvent.click(await screen.findByText("Cerca in tutto lo storico"));
  expect(await screen.findByText("Sopralluogo precedente")).toBeInTheDocument();
  expect(screen.queryByText("Cerca in tutto lo storico")).toBeNull();
});
