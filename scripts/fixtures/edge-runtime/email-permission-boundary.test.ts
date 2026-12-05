/** Actual Edge handler + real Supabase HTTP client; synthetic HTTP transport.
 * No provider socket/network, database, OAuth credentials or production data. */
import { strict as assert } from "node:assert";

const U = "af230000-0000-4000-a000-000000000010";
const C = "af230000-0000-4000-a000-000000000001";
const O = "af230000-0000-4000-a000-000000000050";
const K = "af230000-0000-4000-a000-000000000020";
type Handler = (request: Request) => Response | Promise<Response>;
let send: Handler | undefined;
let poll: Handler | undefined;
const originalServe = Deno.serve;
const originalFetch = globalThis.fetch;
const env = new Map(
  ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].map(
    (key) => [key, Deno.env.get(key)],
  ),
);
Deno.env.set("SUPABASE_URL", "https://email-permission-fixture.invalid");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "synthetic-service-key");
try {
  Deno.serve = ((handler: Handler) => {
    send = handler;
  }) as typeof Deno.serve;
  await import("../../../supabase/functions/email-send/index.ts");
  Deno.serve = ((handler: Handler) => {
    poll = handler;
  }) as typeof Deno.serve;
  await import("../../../supabase/functions/email-poll-inbox/index.ts");
} finally {
  Deno.serve = originalServe;
}
assert.ok(send, "the real email-send handler must register");
assert.ok(poll, "the real email-poll-inbox handler must register");

for (const provider of ["gmail", "outlook", "imap"]) {
  for (const boundary of ["initial", "before-provider"] as const) {
    Deno.test(`${provider}: revocation at ${boundary} stops the real send handler`, async () => {
      const calls: string[] = [];
      let decisions = 0;
      const outbox = {
        id: O,
        company_id: C,
        user_id: U,
        oauth_connection_id: K,
        thread_id: null,
        in_reply_to_id: null,
        to_emails: ["recipient@example.test"],
        cc_emails: [],
        bcc_emails: [],
        subject: "Synthetic email",
        body_text: "Synthetic body",
        body_html: null,
        attachments: [],
        status: "draft",
        attempts: 0,
      };
      const json = (body: unknown, status = 200) =>
        Response.json(body, { status });
      globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const url = new URL(request.url);
        calls.push(request.method + " " + url.pathname);
        assert.equal(
          url.hostname,
          "email-permission-fixture.invalid",
          "no provider request is authorized",
        );
        if (url.pathname === "/auth/v1/user") {
          return json({ id: U, email: "office@example.test" });
        }
        if (url.pathname === "/rest/v1/rpc/commercial_email_send_context") {
          return json({
            allowed: true,
            advanced: false,
            actor_id: U,
            scope: null,
          });
        }
        if (
          url.pathname === "/rest/v1/rpc/authorization_email_delivery_check"
        ) {
          const args = await request.json();
          assert.deepEqual(args, { _company: C, _outbox: O });
          decisions++;
          return json(boundary === "before-provider" && decisions === 1);
        }
        if (url.pathname === "/rest/v1/rpc/commercial_email_claim") {
          return json({ outbox });
        }
        if (url.pathname === "/rest/v1/email_outbox") return json(outbox);
        if (url.pathname === "/rest/v1/email_oauth_connections") {
          return json({
            provider,
            email_address: "office@example.test",
            user_id: U,
            company_id: C,
          });
        }
        if (url.pathname === "/rest/v1/profiles") {
          return json({ first_name: "Synthetic", last_name: "Person" });
        }
        if (url.pathname === "/rest/v1/rpc/email_oauth_get_decrypted_tokens") {
          return json([{
            provider,
            email_address: "office@example.test",
            access_token: "synthetic",
            refresh_token: "synthetic",
            expires_at: "2050-01-01",
            company_id: C,
            scopes: [],
          }]);
        }
        if (url.pathname === "/rest/v1/rpc/email_imap_get_credentials") {
          return json([{
            smtp_host: "smtp.example.test",
            smtp_port: 465,
            smtp_secure: true,
            imap_username: "office@example.test",
            password: "synthetic",
          }]);
        }
        if (url.pathname === "/rest/v1/system_health_metrics") {
          return json(null, 201);
        }
        throw new Error("Unexpected synthetic HTTP endpoint: " + url.pathname);
      };
      try {
        const response = await send!(
          new Request(
            "https://email-permission-fixture.invalid/functions/v1/email-send?warmup=1",
            {
              method: "POST",
              headers: {
                Authorization: "Bearer synthetic-user",
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ outbox_id: O }),
            },
          ),
        );
        assert.equal(response.status, 403);
        assert.equal((await response.json()).ok, false);
        assert.equal(decisions, boundary === "initial" ? 1 : 2);
        assert.equal(
          calls.some((call) => call.includes("email_oauth_mark_sync")),
          false,
          "permission denial must not mark the mailbox credentials broken",
        );
        assert.equal(
          calls.some((call) => call.includes("commercial_mark_email_unknown")),
          false,
          "no provider attempt means no uncertain delivery",
        );
        if (boundary === "initial") {
          assert.equal(
            calls.some((call) => call.includes("commercial_email_claim")),
            false,
          );
        }
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  }
}

for (const mode of ["denied", "unavailable", "ownership-changed"] as const) {
  Deno.test(`manual sync ${mode}: no provider call or mailbox-health write`, async () => {
    const calls: string[] = [];
    const connection = {
      id: K,
      company_id: C,
      user_id: U,
      provider: "gmail",
      email_address: "office@example.test",
      last_synced_at: null,
      sync_from_date: null,
      provider_metadata: {},
    };
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      calls.push(request.method + " " + url.pathname);
      assert.equal(url.hostname, "email-permission-fixture.invalid");
      if (url.pathname === "/auth/v1/user") {
        return Response.json({ id: U, email: "office@example.test" });
      }
      if (url.pathname === "/rest/v1/email_oauth_connections") {
        assert.equal(
          request.method,
          "GET",
          "no connection may be updated on authorization failure",
        );
        if (url.searchParams.has("id")) {
          return Response.json({
            ...connection,
            user_id: mode === "ownership-changed"
              ? "af230000-0000-4000-a000-000000000011"
              : U,
          });
        }
        assert.equal(url.searchParams.get("user_id"), "eq." + U);
        return Response.json([connection]);
      }
      if (url.pathname === "/rest/v1/rpc/authorization_email_service_check") {
        assert.deepEqual(await request.json(), {
          _company: C,
          _actor: U,
          _action: "email_operativa.9",
        });
        return mode === "unavailable"
          ? Response.json({
            code: "PGRST202",
            message: "Synthetic unavailable check",
          }, { status: 503 })
          : Response.json(false);
      }
      throw new Error("Unexpected sync HTTP endpoint: " + url.pathname);
    };
    try {
      const response = await poll!(
        new Request(
          "https://email-permission-fixture.invalid/functions/v1/email-poll-inbox?warmup=1",
          {
            method: "POST",
            headers: {
              Authorization: "Bearer synthetic-user",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              source: "manual_force_layout",
              connection_id: K,
              company_id: "af230000-0000-4000-a000-000000000002",
            }),
          },
        ),
      );
      assert.equal(response.status, 502);
      const summary = await response.json();
      assert.equal(summary.connections_checked, 1);
      assert.equal(summary.emails_fetched, 0);
      assert.equal(summary.errors.length, 1);
      assert.equal(
        calls.some((call) => call.includes("email_oauth_mark_sync")),
        false,
      );
      assert.equal(
        calls.some((call) => call.includes("get_decrypted_tokens")),
        false,
      );
      assert.equal(
        calls.some((call) =>
          call.includes("authorization_email_service_check")
        ),
        mode !== "ownership-changed",
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}

Deno.test("fixture restores its process environment", () => {
  for (const [key, value] of env) {
    if (value === undefined) Deno.env.delete(key);
    else Deno.env.set(key, value);
  }
});
