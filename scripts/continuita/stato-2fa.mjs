import assert from "node:assert/strict";
Deno.env.set("SUPABASE_URL", "http://127.0.0.1:59998");
Deno.env.set("SUPABASE_ANON_KEY", "anon-test");
Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-test");
let handler, caso;
Deno.serve = (f) => {
  handler = f;
};
globalThis.fetch = async (req) => {
  const path = new URL(req.url || req).pathname;
  const send = (obj, status = 200) => Response.json(obj, { status });
  if (path === "/auth/v1/user") {
    if (caso === "timeout") return send({ message: "timeout" }, 504);
    if (caso === "scaduta") return send({ message: "Unauthorized" }, 401);
    return send({
      id: "10000000-0000-4000-8000-000000000000",
      app_metadata: {},
      user_metadata: {},
    });
  }
  if (path.endsWith("/" + caso)) {
    return send({ message: "timeout", code: "57014" }, 500);
  }
  if (path.endsWith("/profiles")) {
    return send([{
      id: "10000000-0000-4000-8000-000000000000",
      require_2fa: true,
    }]);
  }
  if (path.endsWith("/totp_secrets")) {
    return send(caso === "attivo" ? [{ is_verified: true }] : []);
  }
  return send([]);
};
await import("../../supabase/functions/manage-totp/index.ts");
let fail = 0;
for (
  const [name, status] of Object.entries({
    timeout: 503,
    scaduta: 401,
    totp_secrets: 503,
    profiles: 503,
    totp_backup_codes: 503,
    attivo: 200,
    spento: 200,
  })
) {
  caso = name;
  const r = await handler(
    new Request("http://127.0.0.1/functions/v1/manage-totp", {
      method: "POST",
      headers: { Authorization: "Bearer synthetic" },
      body: JSON.stringify({ action: "status" }),
    }),
  );
  const data = await r.json();
  console.log(caso, r.status, data.enabled);
  if (
    r.status !== status ||
    (status === 200
      ? (data.enabled !== (caso === "attivo") || !data.require_2fa)
      : "enabled" in data)
  ) fail++;
}
assert.equal(fail, 0);

// Anche la registrazione di un accesso riuscito dipende da GoTrue.
await import("../../supabase/functions/check-login-security/index.ts");
for (
  const [name, status] of Object.entries({
    timeout: 503,
    scaduta: 401,
    profiles: 503,
    attivo: 200,
  })
) {
  caso = name;
  const r = await handler(
    new Request("http://127.0.0.1/functions/v1/check-login-security", {
      method: "POST",
      headers: { Authorization: "Bearer synthetic" },
      body: JSON.stringify({
        action: "record_success",
        email: "qa@local.invalid",
      }),
    }),
  );
  console.log("accesso", caso, r.status);
  if (r.status !== status) fail++;
}
assert.equal(fail, 0);

await import("../../supabase/functions/track-user-session/index.ts");
for (
  const [name, status] of Object.entries({
    timeout: 503,
    scaduta: 401,
    assente: 401,
  })
) {
  caso = name;
  const r = await handler(
    new Request("http://127.0.0.1/functions/v1/track-user-session", {
      method: "POST",
      headers: name === "assente" ? {} : { Authorization: "Bearer synthetic" },
      body: JSON.stringify({ action: "heartbeat" }),
    }),
  );
  console.log("sessione", caso, r.status);
  if (r.status !== status) fail++;
}
assert.equal(fail, 0);
