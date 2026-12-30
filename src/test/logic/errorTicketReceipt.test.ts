import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), save: vi.fn(), notify: vi.fn(), insert: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null as null } }) } },
}));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityError: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser }, from: () => ({ insert: mocks.insert }) }),
}));
vi.mock("../../../supabase/functions/_shared/sendEmailUnified.ts", () => ({ sendEmailUnified: mocks.notify }));
vi.mock("../../../supabase/functions/_shared/headers.ts", () => ({ getCorsHeaders: () => ({}) }));

type Handler = (request: Request) => Promise<Response>;
let handler: Handler;
beforeAll(async () => {
  vi.stubGlobal("Deno", { env: { get: () => "demo" }, serve: (fn: Handler) => { handler = fn; } });
  const path = "../../../supabase/functions/send-error-ticket/index.ts";
  await import(/* @vite-ignore */ path);
  vi.unstubAllGlobals();
});
beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.insert.mockReturnValue({ select: () => ({ maybeSingle: mocks.save }) });
  mocks.save.mockResolvedValue({ data: { id: "demo" } });
  mocks.notify.mockResolvedValue({ ok: true });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

async function submit(legacy?: object) {
  const boundary = new ErrorBoundary({ children: null });
  boundary.setState = update => { Object.assign(boundary.state, update); };
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    if (legacy) return Response.json(legacy);
    const body = JSON.parse(String(init.body));
    expect(body.url).toBe("Non condivisa");
    expect(body).not.toHaveProperty("stack");
    Object.assign(body, { url: "/azienda/ordini/123?secret=test#id", error_name: "secret=test",
      error_message: "secret=test", stack: "secret=test", extra_note: "secret=test" });
    return handler(new Request("https://demo.invalid", { ...init, body: JSON.stringify(body) }));
  });
  await boundary.handleSendTicket();
  return boundary.state.ticketState;
}

it.each([{ data: null }, { data: { id: " " } }, { data: { id: "demo" }, error: { code: "failed" } }])(
  "non notifica senza registrazione confermata %j", async result => {
    mocks.save.mockResolvedValue(result);
    expect(await submit()).toBe("error");
    expect(mocks.notify).not.toHaveBeenCalled();
  },
);
it("gestisce eccezioni di scrittura", async () => {
  mocks.save.mockRejectedValue(Error("demo"));
  expect(await submit()).toBe("error");
  expect(mocks.notify).not.toHaveBeenCalled();
});
it("rifiuta il vecchio successo HTTP privo di riferimento", async () => {
  expect(await submit({ ok: true, ticket_id: null, emailed: true })).toBe("error");
});
it("distingue la mancata notifica e non ripete la scrittura", async () => {
  mocks.notify.mockResolvedValue({ ok: false });
  expect(await submit()).toBe("saved");
  expect(mocks.insert).toHaveBeenCalledTimes(1);
});
it("conserva la conferma se il servizio email solleva un errore", async () => {
  mocks.notify.mockRejectedValue(Error("demo"));
  expect(await submit()).toBe("saved");
});
it("conferma entrambi gli esiti e scarta query e frammento", async () => {
  expect(await submit()).toBe("success");
  expect(mocks.insert.mock.calls[0][0].metadata.url).toBe("/azienda/ordini");
  expect(JSON.stringify(mocks.insert.mock.calls)).not.toContain("secret=test");
  expect(mocks.notify.mock.calls[0][0].html).not.toContain("secret=test");
});

it("invia dal browser alla mail solo messaggio, pagina e cinque frame filtrati", async () => {
  const prior = window.location.href;
  try {
    window.history.replaceState(null, "", "/azienda/ordini/123?token=segreto#demo");
    const error = new TypeError("Cannot read properties of undefined (reading 'map') demo@example.com");
    error.stack = [error.message, " at segreto (https://demo.invalid/assets/Orders-abc.js:15:24)",
      " at demo@example.com (https://demo.invalid/segreto.js:23:44)",
      ...Array(6).fill(" at https://demo.invalid/index.js:2:3")].join("\n");
    const boundary = new ErrorBoundary({ children: null });
    boundary.setState = update => { Object.assign(boundary.state, update); };
    Object.assign(boundary.state, ErrorBoundary.getDerivedStateFromError(error));
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      expect(init.body).not.toMatch(/segreto|example|123|abc|demo/);
      const body = JSON.parse(String(init.body));
      body.error_message += " demo@example.com";
      body.url += "/123?token=segreto";
      body.stack = "Bearer segreto\n" + body.stack;
      body.user_email = "demo@example.com";
      return handler(new Request("https://demo.invalid", { ...init, body: JSON.stringify(body) }));
    });
    await boundary.handleSendTicket();
    expect(boundary.state.ticketState).toBe("success");
    const mail = mocks.notify.mock.calls[0][0];
    expect(mail.html).toContain("Cannot read properties of undefined");
    expect(mail.html).toContain("map");
    expect(mail.html).toContain("/azienda/ordini");
    expect(mail.html).toContain("Orders.js:15:24");
    expect(mail).not.toHaveProperty("replyTo");
    expect(mocks.insert.mock.calls[0][0].metadata.stack.split("\n")).toHaveLength(5);
    expect(JSON.stringify([mail, mocks.insert.mock.calls])).not.toMatch(/segreto|example\.com|Bearer|token=|ordini\/123/);
  } finally { window.history.replaceState(null, "", prior); }
});

it("rifiuta sessioni non valide e non riporta il profilo di quelle valide", async () => {
  const request = () => handler(new Request("https://demo.invalid", {
    method: "POST", headers: { Authorization: "Bearer privato" },
    body: JSON.stringify({ error_message: "Failed to fetch", url: "/azienda/ordini" }),
  }));
  mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: new Error("expired") });
  expect((await request()).status).toBe(401);
  expect(mocks.insert).not.toHaveBeenCalled();
  expect(mocks.notify).not.toHaveBeenCalled();
  mocks.getUser.mockResolvedValueOnce({ data: { user: { id: "riservato", email: "nome@example.com" } } });
  expect((await request()).status).toBe(200);
  expect(mocks.getUser).toHaveBeenCalledWith("privato");
  expect(mocks.notify).toHaveBeenCalledOnce();
  expect(JSON.stringify([mocks.notify.mock.calls, mocks.insert.mock.calls])).not.toMatch(/privato|riservato|nome@example/);
});
