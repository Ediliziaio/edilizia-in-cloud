/** Actual scheduled handler and SDK, synthetic database/provider HTTP only. */
import { strict as assert } from "node:assert";
type Handler = (r: Request) => Promise<Response> | Response;
let handler: Handler;
const serve = Deno.serve,
  fetchNative = globalThis.fetch,
  env = new Map<string, string | undefined>();
const C = "af260000-0000-4000-a000-000000000001",
  U = "af260000-0000-4000-a000-000000000010",
  S = "af260000-0000-4000-a000-000000000020",
  E = "af260000-0000-4000-a000-000000000030",
  CONN = "af260000-0000-4000-a000-000000000040",
  O = "af260000-0000-4000-a000-000000000050";
for (
  const [k, v] of Object.entries({
    SUPABASE_URL: "https://sequence-fixture.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-service",
    PROACTIVE_CRON_SECRET: "synthetic-cron",
  })
) {
  env.set(k, Deno.env.get(k));
  Deno.env.set(k, v);
}
try {
  Deno.serve = ((h: Handler) => {
    handler = h;
  }) as typeof Deno.serve;
  await import("../../../supabase/functions/email-sequenze-tick/index.ts");
} finally {
  Deno.serve = serve;
}
interface Scenario {
  deny?: boolean;
  unavailable?: boolean;
  automatic?: boolean;
  secondDenied?: boolean;
  missingLog?: boolean;
}
function transport(s: Scenario) {
  const calls: Array<
    { path: string; method: string; body: Record<string, unknown> | null }
  > = [];
  let checks = 0;
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init),
      u = new URL(r.url),
      body = r.method === "POST" || r.method === "PATCH"
        ? await r.clone().json().catch(() => null)
        : null;
    calls.push({ path: u.pathname, method: r.method, body });
    const json = (data: unknown) => Response.json(data);
    if (u.pathname === "/rest/v1/sequenze_esecuzioni") {
      const id = u.searchParams.get("id")?.replace("eq.", "");
      // Presa in carico del passo: restituisce la riga acquisita.
      if (r.method !== "GET") return json(id ? { id, updated_at: "t1" } : null);
      // Rilettura prima dell'invio: la riga è ancora in carico a questo giro.
      if (id) return json([{ id }]);
      const e = {
        id: E,
        company_id: C,
        sequenza_id: S,
        destinatario: "recipient@example.test",
        destinatario_nome: "Synthetic",
        step_corrente: 0,
        oauth_connection_id: CONN,
        variabili: {},
        ancora_at: "2026-01-01",
        created_by: U,
        stato: "attiva",
      };
      return json(
        s.secondDenied ? [e, { ...e, id: E.slice(0, -1) + "1" }] : [e],
      );
    }
    if (u.pathname === "/rest/v1/sequenze") {
      return json({
        id: S,
        company_id: C,
        attiva: true,
        modalita_invio: s.automatic ? "automatico" : "conferma",
        step: [{
          offset_giorni: 0,
          oggetto: "Native subject",
          corpo_template: "Synthetic body",
        }],
        limite_invii_giorno: 50,
        oauth_connection_id: CONN,
        created_by: U,
      });
    }
    if (
      u.pathname === "/rest/v1/email_inbox" ||
      u.pathname === "/rest/v1/email_suppressions"
    ) return json(null);
    if (u.pathname === "/rest/v1/sequenze_invii") {
      return r.method === "HEAD"
        ? new Response(null, {
          status: 200,
          headers: { "content-range": "0-0/0" },
        })
        : json(r.method === "POST" && !s.missingLog ? { id: "invio" } : null);
    }
    if (u.pathname === "/rest/v1/email_oauth_connections") {
      return json([{
        id: CONN,
        user_id: U,
        company_id: C,
        email_address: "owner@example.test",
      }]);
    }
    if (
      u.pathname === "/rest/v1/rpc/authorization_email_sequence_execution_check"
    ) {
      checks++;
      return s.unavailable
        ? Response.json({ message: "unavailable" }, { status: 503 })
        : json(!(s.deny || s.secondDenied && checks > 1));
    }
    if (u.pathname === "/rest/v1/email_outbox") return json({ id: O });
    if (u.pathname === "/rest/v1/notifications") return json(null);
    if (u.pathname === "/functions/v1/email-send") return json({ ok: true });
    throw new Error("Unexpected transport: " + r.method + " " + u.pathname);
  };
  return calls;
}
const request = () =>
  new Request("https://sequence-fixture.invalid/functions/v1/tick?warmup=1", {
    method: "POST",
    headers: {
      authorization: "Bearer synthetic-service",
      "content-type": "application/json",
    },
    body: JSON.stringify({ company_id: "spoof", actor_id: "spoof" }),
  });
Deno.test("sequence: denied execution never prepares a draft or reaches email-send", async () => {
  const calls = transport({ deny: true });
  const r = await handler(request());
  assert.equal(r.status, 200);
  assert.equal((await r.json()).errori, 1);
  assert.ok(
    !calls.some((c) =>
      c.path.endsWith("email_outbox") || c.path.endsWith("email-send")
    ),
  );
});
Deno.test("sequence: unavailable authority never prepares or sends", async () => {
  const calls = transport({ unavailable: true });
  const r = await handler(request());
  assert.equal((await r.json()).errori, 1);
  assert.ok(
    !calls.some((c) =>
      c.path.endsWith("email_outbox") || c.path.endsWith("email-send")
    ),
  );
});
Deno.test("sequence: confirmation retains the native owned sender and no provider", async () => {
  const calls = transport({});
  const r = await handler(request());
  assert.equal((await r.json()).in_attesa, 1);
  assert.deepEqual(
    calls.find((c) => c.path.endsWith("execution_check"))?.body,
    { _company: C, _execution: E, _connection: CONN },
  );
  const draft = calls.find((c) => c.path.endsWith("email_outbox"));
  assert.equal(draft?.body?.company_id, C);
  assert.equal(draft?.body?.user_id, U);
  assert.equal(draft?.body?.oauth_connection_id, CONN);
  assert.ok(!calls.some((c) => c.path.endsWith("email-send")));
});
Deno.test("sequence: authorized automatic mode retains real internal email-send", async () => {
  const calls = transport({ automatic: true });
  const r = await handler(request());
  assert.equal((await r.json()).inviate, 1);
  assert.deepEqual(calls.find((c) => c.path.endsWith("email-send"))?.body, {
    outbox_id: O,
  });
  const proof = calls.findIndex((c) => c.path.endsWith("execution_check")),
    draft = calls.findIndex((c) => c.path.endsWith("email_outbox"));
  assert.ok(proof >= 0 && proof < draft);
});
Deno.test("sequence: a warm cached template cannot authorize a later revoked execution", async () => {
  const calls = transport({ automatic: true, secondDenied: true });
  const r = await handler(request());
  const result = await r.json();
  assert.equal(result.inviate, 1);
  assert.equal(result.errori, 1);
  assert.equal(
    calls.filter((c) => c.path.endsWith("execution_check")).length,
    2,
  );
  assert.equal(calls.filter((c) => c.path.endsWith("email-send")).length, 1);
});
Deno.test("sequence: a missing persisted send source blocks the provider", async () => {
  const calls = transport({ automatic: true, missingLog: true }),
    r = await handler(request());
  assert.equal((await r.json()).errori, 1);
  assert.ok(calls.some((c) => c.path.endsWith("email_outbox")));
  assert.ok(!calls.some((c) => c.path.endsWith("email-send")));
});
Deno.test("sequence fixture cleanup", () => {
  globalThis.fetch = fetchNative;
  for (const [k, v] of env) {
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }
});
