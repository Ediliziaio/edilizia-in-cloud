/** Actual operational handlers + actual SDK, synthetic HTTP only. */
import { strict as assert } from "node:assert";
type Handler = (request: Request) => Promise<Response> | Response;
const handlers: Record<string, Handler> = {},
  serve = Deno.serve,
  fetchNative = globalThis.fetch;
const U = "af250000-0000-4000-a000-000000000010",
  C = "af250000-0000-4000-a000-000000000001",
  D = "af250000-0000-4000-a000-000000000060";
const env = new Map<string, string | undefined>();
for (
  const [k, v] of Object.entries({
    SUPABASE_URL: "https://confirmation-fixture.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-service",
    SUPABASE_ANON_KEY: "synthetic-anon",
  })
) {
  env.set(k, Deno.env.get(k));
  Deno.env.set(k, v);
}
try {
  for (
    const [name, load] of [[
      "ddt",
      () => import("../../../supabase/functions/email-ai-ddt-carico/index.ts"),
    ], [
      "deadline",
      () => import("../../../supabase/functions/email-ai-scadenza/index.ts"),
    ]] as const
  ) {
    Deno.serve = ((h: Handler) => {
      handlers[name] = h;
    }) as typeof Deno.serve;
    await load();
  }
} finally {
  Deno.serve = serve;
}
interface Scenario {
  native?: boolean;
  visible?: boolean;
  deny?: boolean;
  unavailable?: boolean;
  validDeadline?: boolean;
}
function transport(s: Scenario) {
  const calls: Array<
    {
      path: string;
      body: Record<string, unknown> | null;
      auth: string | null;
      method: string;
    }
  > = [];
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init),
      u = new URL(r.url),
      body = r.method === "POST" || r.method === "PATCH"
        ? await r.clone().json().catch(() => null)
        : null;
    calls.push({
      path: u.pathname,
      body,
      auth: r.headers.get("authorization"),
      method: r.method,
    });
    const doc = {
      id: D,
      company_id: C,
      email_id: "af250000-0000-4000-a000-000000000040",
      stato: "da_confermare",
      campi: s.validDeadline
        ? { totale: { valore: "100" }, scadenza: { valore: "2026-12-10" } }
        : {},
    };
    if (u.pathname === "/auth/v1/user") return Response.json({ id: U });
    if (u.pathname === "/rest/v1/email_documento_estratto") {
      return Response.json(s.native ? doc : null);
    }
    if (u.pathname === "/rest/v1/rpc/authorization_email_confirmation_item") {
      return s.unavailable
        ? Response.json({ message: "unavailable" }, { status: 503 })
        : Response.json(s.visible === false ? null : doc);
    }
    if (u.pathname === "/rest/v1/rpc/authorization_email_service_check") {
      return Response.json(!s.deny);
    }
    if (u.pathname === "/rest/v1/scadenze") return Response.json(null);
    if (u.pathname === "/rest/v1/email_scadenza_bozza") {
      return Response.json(
        r.method === "POST"
          ? { id: "proposal", company_id: C, email_id: doc.email_id }
          : null,
      );
    }
    throw new Error("Unexpected transport: " + r.method + " " + u.pathname);
  };
  return calls;
}
const request = () =>
  new Request("https://confirmation-fixture.invalid/functions/v1/test", {
    method: "POST",
    headers: {
      authorization: "Bearer synthetic-user",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      documento_estratto_id: D,
      company_id: "spoof",
      actor_id: "spoof",
    }),
  });
try {
  for (const [name, handler] of Object.entries(handlers)) {
    Deno.test(`${name}: reads a granted document through the native JWT projection`, async () => {
      const calls = transport({ validDeadline: true });
      const response = await handler(request());
      assert.equal(response.status, name === "deadline" ? 200 : 422);
      const proof = calls.find((c) =>
        c.path.endsWith("authorization_email_confirmation_item")
      );
      assert.equal(proof?.auth, "Bearer synthetic-user");
      assert.deepEqual(proof?.body, { _kind: "document", _id: D });
      const write = calls.find((c) =>
        c.path.endsWith("email_scadenza_bozza") && c.method === "POST"
      );
      if (name === "deadline") {
        assert.equal(write?.body?.company_id, C);
        assert.equal(write?.body?.created_by, U);
      }
    });
    Deno.test(`${name}: a foreign/private source stays inaccessible`, async () => {
      const calls = transport({ visible: false });
      assert.equal((await handler(request())).status, 404);
      assert.ok(
        !calls.some((c) =>
          c.method === "POST" && c.path.endsWith("email_scadenza_bozza")
        ),
      );
    });
    Deno.test(`${name}: denial stops native business writes`, async () => {
      const calls = transport({ deny: true, validDeadline: true });
      assert.equal((await handler(request())).status, 403);
      assert.ok(!calls.some((c) => c.path.endsWith("email_scadenza_bozza")));
    });
    Deno.test(`${name}: unavailable projection fails closed`, async () => {
      const calls = transport({ unavailable: true });
      assert.equal((await handler(request())).status, 503);
      assert.ok(
        !calls.some((c) =>
          c.path.endsWith("authorization_email_service_check")
        ),
      );
    });
    Deno.test(`${name}: retains the native document path`, async () => {
      const calls = transport({ native: true });
      await handler(request());
      assert.ok(
        !calls.some((c) =>
          c.path.endsWith("authorization_email_confirmation_item")
        ),
      );
    });
  }
  Deno.test("confirmation fixture cleanup", () => {
    globalThis.fetch = fetchNative;
    for (const [k, v] of env) {
      if (v === undefined) Deno.env.delete(k);
      else Deno.env.set(k, v);
    }
  });
} catch (error) {
  globalThis.fetch = fetchNative;
  throw error;
}
