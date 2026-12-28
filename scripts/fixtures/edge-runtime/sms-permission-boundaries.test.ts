/** Actual SMS handlers + actual SDK + actual provider pipeline, synthetic HTTP
 * only. No noop permission functions and no external network/provider calls. */
import { strict as assert } from "node:assert";
type Handler = (req: Request) => Promise<Response> | Response;
const handlers: Record<string, Handler> = {},
  serve = Deno.serve,
  nativeFetch = globalThis.fetch;
const C = "af230000-0000-4000-8000-000000000001",
  U = "af230000-0000-4000-8000-000000000010",
  K = "af230000-0000-4000-8000-000000000020",
  M = "af230000-0000-4000-8000-000000000030",
  R = "af230000-0000-4000-8000-000000000040";
const env: Record<string, string> = {
  SUPABASE_URL: "https://sms-fixture.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-service",
  SUPABASE_ANON_KEY: "synthetic-anon",
  BREVO_SMS_API_KEY: "synthetic-brevo",
  TELNYX_MASTER_API_KEY: "synthetic-telnyx",
  TELNYX_API_KEY: "synthetic-telnyx",
  INTERNAL_CRON_SECRET: "synthetic-cron",
};
const previous = new Map(Object.keys(env).map((k) => [k, Deno.env.get(k)]));
for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
try {
  for (
    const [key, path] of [
      ["campaign", "invia-sms"],
      ["single", "telnyx-send-sms"],
      ["proxy", "telnyx-proxy"],
      ["contact", "send-contact-message"],
    ]
  ) {
    Deno.serve = ((h: Handler) => {
      handlers[key] = h;
    }) as typeof Deno.serve;
    await import("../../../supabase/functions/" + path + "/index.ts");
  }
} finally {
  Deno.serve = serve;
}
interface Scenario {
  positive?: boolean;
  deny?: boolean;
  unavailable?: boolean;
  recipientDeny?: boolean;
  messageDeny?: boolean;
  missingPayment?: boolean;
  proxyRevoke?: boolean;
  foreignCompany?: boolean;
  providerReject?: boolean;
  contacts?: number;
  revokeAfterFirst?: boolean;
}
function transport(s: Scenario = {}) {
  const calls: {
    path: string;
    host: string;
    method: string;
    body: Record<string, unknown> | null;
    authorization: string | null;
    secret: string | null;
  }[] = [];
  let providers = 0, sendChecks = 0;
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init),
      u = new URL(r.url),
      body = r.method === "POST" || r.method === "PATCH"
        ? await r.clone().json().catch(() => null)
        : null;
    calls.push({
      path: u.pathname,
      host: u.hostname,
      method: r.method,
      body,
      authorization: r.headers.get("authorization"),
      secret: r.headers.get("x-cron-secret"),
    });
    const json = (data: unknown, status = 200) =>
      Response.json(data, { status });
    if (u.hostname === "api.brevo.com") {
      providers++;
      return json(
        { messageId: providers, usedCredits: 1 },
        s.providerReject ? 400 : 200,
      );
    }
    if (u.hostname === "api.telnyx.com") {
      providers++;
      return json(
        { data: { id: "synthetic-telnyx-id" } },
        s.providerReject ? 400 : 200,
      );
    }
    assert.equal(
      u.hostname,
      "sms-fixture.invalid",
      "all HTTP must stay on the synthetic transport",
    );
    if (u.pathname === "/functions/v1/telnyx-proxy") {
      return await handlers.proxy(r);
    }
    if (u.pathname === "/auth/v1/user") {
      return json({
        id: U,
        email: "office@example.test",
        aud: "authenticated",
        role: "authenticated",
      });
    }
    const rpc = u.pathname.match(/\/rest\/v1\/rpc\/(.+)$/)?.[1];
    if (rpc) {
      if (rpc === "authorization_sms_send_check") {
        sendChecks++;
        assert.equal(body?._actor, U);
        return s.unavailable ? json({ message: "unavailable" }, 503) : json({
          allowed: !s.deny && !(s.proxyRevoke && sendChecks >= 3),
          granted: s.positive ?? false,
        });
      }
      if (rpc === "authorization_sms_recipient_check") {
        return json(!s.recipientDeny && !(s.revokeAfterFirst && providers > 0));
      }
      if (rpc === "authorization_sms_message_check") {
        assert.equal(body?._message, M);
        assert.equal(body?._actor, U);
        return json(!s.messageDeny);
      }
      if (rpc === "authorization_sms_status_check") return json(!s.deny);
      if (rpc === "has_permission_for_company") return json(true);
      if (rpc === "utente_bloccato") return json(false);
      if (
        rpc === "commercial_message_send_context" ||
        rpc === "commercial_message_manual_context"
      ) return json({ allowed: true, scope: null, contact_id: R });
      if (rpc === "addebita_sms_wallet") return json([{ ok: true }]);
      throw Error("Unmocked real SDK RPC: " + rpc);
    }
    const table = u.pathname.match(/\/rest\/v1\/([^/]+)$/)?.[1];
    if (table) {
      const single = r.headers.get("accept")?.includes("object");
      if (r.method === "GET") {
        const row = table === "profiles"
          ? { company_id: s.foreignCompany ? "foreign" : C, is_blocked: false }
          : table === "user_roles"
          ? { role: "company_staff" }
          : table === "sms_campaigns"
          ? {
            id: K,
            company_id: C,
            nome: "Native SMS",
            messaggio: "Hello {{nome}}",
            mittente: "Company",
            stato: "bozza",
            filtro_tags: [],
          }
          : table === "sms_wallet"
          ? {
            crediti: s.missingPayment ? 0 : 100,
            crediti_riservati: 0,
            totale_speso: 0,
          }
          : table === "sms_pricing_config"
          ? { prezzo_per_sms: 0.06 }
          : table === "companies"
          ? { name: "Synthetic Company" }
          : table === "ai_agent_phone_numbers"
          ? { phone_number: "+39021234567" }
          : table === "marketing_contacts"
          ? {
            id: R,
            company_id: C,
            phone: "+393331234567",
            first_name: "Synthetic",
            optout_sms: false,
          }
          : null;
        if (table === "sms_contacts") {
          return json(
            Array.from(
              { length: s.contacts ?? 1 },
              (_, i) => ({
                id: R,
                telefono: "+39333123456" + i,
                nome: "Synthetic",
              }),
            ),
          );
        }
        if (table === "user_roles" && !single) return json([row]);
        return json(single ? row : row ? [row] : []);
      }
      if (
        table === "sms_campaigns" && r.method === "PATCH" &&
        u.searchParams.get("select")
      ) return json({ id: K });
      if (table === "sms_messages" && r.method === "POST") {
        return json({ id: M });
      }
      return new Response(null, { status: 204 });
    }
    throw Error("Unmocked synthetic HTTP: " + r.url);
  };
  return { calls, providers: () => providers };
}
const request = (body: unknown, service = false) =>
  new Request("https://sms-fixture.invalid/test?warmup=1", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(service
        ? { "x-cron-secret": "synthetic-cron" }
        : { Authorization: "Bearer synthetic-user-jwt" }),
    },
    body: JSON.stringify(body),
  });
const campaign = () =>
  request({ company_id: C, campagna_id: K, _actor: "spoofed", granted: true });
const single = () =>
  request({
    company_id: C,
    to_number: "+393331234567",
    body: "Persisted manual body",
    actor: "spoofed",
  });
const proxy = (service = false) =>
  request({
    action: "send_sms",
    company_id: C,
    payload: {
      to: "+393331234567",
      body: "Actual manual proxy body",
      contact_id: R,
    },
  }, service);
const test = (name: string, fn: () => Promise<void>) =>
  Deno.test({
    name,
    sanitizeResources: false,
    sanitizeOps: false,
    fn: async () => {
      try {
        await fn();
      } finally {
        globalThis.fetch = nativeFetch;
      }
    },
  });
for (const positive of [false, true]) {
  test(`campaign ${positive ? "grant2" : "native"} sends via real SDK and verified persisted campaign`, async () => {
    const t = transport({ positive });
    const response = await handlers.campaign(campaign());
    assert.equal(response.status, 200, await response.text());
    assert.equal(t.providers(), 1);
    assert(
      t.calls.some((c) =>
        c.path.endsWith("authorization_sms_recipient_check") &&
        c.body?._campaign === K
      ),
    );
  });
}
for (
  const [scenario, status] of [
    [{ deny: true }, 403],
    [{ unavailable: true }, 503],
    [{ recipientDeny: true }, 403],
    [{ missingPayment: true }, 402],
  ] as const
) {
  test(`campaign boundary ${JSON.stringify(scenario)} returns ${status} before any provider`, async () => {
    const t = transport(scenario);
    assert.equal((await handlers.campaign(campaign())).status, status);
    assert.equal(t.providers(), 0);
  });
}
test("campaign revocation between batches stops later recipients and charges only known success", async () => {
  const t = transport({ positive: true, contacts: 11, revokeAfterFirst: true });
  const response = await handlers.campaign(campaign());
  assert.equal(response.status, 403);
  assert(t.providers() > 0 && t.providers() <= 10);
  const write = t.calls.find((c) =>
    c.path.endsWith("/sms_wallet") && c.method === "PATCH"
  );
  assert.equal(write?.body?.crediti, 100 - t.providers());
});
for (const positive of [false, true]) {
  test(`single ${positive ? "grant2" : "native membership"} persists exact actor before provider and debits success once`, async () => {
    const t = transport({ positive });
    const response = await handlers.single(single());
    assert.equal(response.status, 200, await response.text());
    assert.equal(t.providers(), 1);
    const insert = t.calls.find((c) =>
      c.path.endsWith("/sms_messages") && c.method === "POST"
    );
    assert.equal(insert?.body?.created_by, U);
    assert.equal(
      t.calls.filter((c) => c.path.endsWith("addebita_sms_wallet")).length,
      1,
    );
    const guard = t.calls.findIndex((c) =>
        c.path.endsWith("authorization_sms_message_check")
      ),
      provider = t.calls.findIndex((c) => c.host === "api.telnyx.com");
    assert(guard >= 0 && guard < provider);
  });
}
for (
  const [scenario, status] of [
    [{ deny: true }, 403],
    [{ unavailable: true }, 503],
    [{ messageDeny: true }, 403],
    [{ missingPayment: true }, 402],
  ] as const
) {
  test(`single boundary ${JSON.stringify(scenario)} returns ${status} with zero provider/debit`, async () => {
    const t = transport(scenario);
    assert.equal((await handlers.single(single())).status, status);
    assert.equal(t.providers(), 0);
    assert(!t.calls.some((c) => c.path.endsWith("addebita_sms_wallet")));
  });
}
test("manual proxy freshly rechecks the verified JWT before the actual provider POST", async () => {
  const t = transport({ proxyRevoke: true });
  assert.equal((await handlers.proxy(proxy())).status, 403);
  assert.equal(t.providers(), 0);
});
test("native automation service path remains independent of a user marketing leaf", async () => {
  const t = transport({ deny: true });
  const response = await handlers.proxy(proxy(true));
  assert.equal(response.status, 200, await response.text());
  assert.equal(t.providers(), 1);
  assert(!t.calls.some((c) => c.path.endsWith("authorization_sms_send_check")));
});
// Dal 28/12/2026 la scheda contatto invia da sé (inviaSmsSingolo), senza passare da telnyx-proxy.
test("contact SMS persists the verified actor, rechecks the message before the provider and debits once", async () => {
  const t = transport({ positive: true });
  const response = await handlers.contact(
    request({ contact_id: R, channel: "sms", content: "Contact source body", user_id: M, created_by: M }),
  );
  assert.equal(response.status, 200, await response.text());
  assert.equal(t.providers(), 1);
  assert(!t.calls.some((c) => c.path === "/functions/v1/telnyx-proxy"));
  const insert = t.calls.find((c) =>
    c.path.endsWith("/sms_messages") && c.method === "POST"
  );
  assert.equal(insert?.body?.created_by, U);
  const guard = t.calls.findIndex((c) =>
      c.path.endsWith("authorization_sms_message_check")
    ),
    provider = t.calls.findIndex((c) => c.host === "api.telnyx.com");
  assert(guard >= 0 && guard < provider);
  assert.equal(t.calls[guard].body?._actor, U);
  assert.equal(
    t.calls.filter((c) => c.path.endsWith("addebita_sms_wallet")).length,
    1,
  );
});
test("contact SMS message revocation returns 403 with zero provider/debit", async () => {
  const t = transport({ messageDeny: true });
  assert.equal(
    (await handlers.contact(
      request({ contact_id: R, channel: "sms", content: "Revoked body" }),
    )).status,
    403,
  );
  assert.equal(t.providers(), 0);
  assert(!t.calls.some((c) => c.path.endsWith("addebita_sms_wallet")));
});
test("contact SMS deny2 stops the relay and real provider", async () => {
  const t = transport({ deny: true });
  assert.equal(
    (await handlers.contact(
      request({ contact_id: R, channel: "sms", content: "Denied body" }),
    )).status,
    403,
  );
  assert.equal(t.providers(), 0);
  assert(!t.calls.some((c) => c.path === "/functions/v1/telnyx-proxy"));
});
test("provider status deny3 cannot bypass the persisted receipt boundary", async () => {
  const t = transport({ deny: true });
  assert.equal(
    (await handlers.proxy(
      request({
        action: "get_sms_status",
        company_id: C,
        payload: { message_id: "persisted-provider-id" },
      }),
    )).status,
    403,
  );
  assert.equal(t.providers(), 0);
});
Deno.test("restore SMS fixture environment", () => {
  for (const [k, v] of previous) {
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }
});
