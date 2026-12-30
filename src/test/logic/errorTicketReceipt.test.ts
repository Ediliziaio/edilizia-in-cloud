import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";

const mocks = vi.hoisted(() => ({ save: vi.fn(), notify: vi.fn(), insert: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null as null } }) } },
}));
vi.mock("@/lib/velocity/sentry", () => ({ captureVelocityError: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({
  createClient: () => ({ from: () => ({ insert: mocks.insert }) }),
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
