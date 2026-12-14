// deno run --no-lock --allow-env dev/gare-local/tools-smoke.mjs
// No network permissions. Stub the transport, keeping the real Edge handler and SDK.
import assert from "node:assert/strict";
let handle, role = null, enabled = false, calls = 0, writes = 0, bridge = 0;
Deno.serve = (fn) => {
  handle = fn;
};
for (
  const [k, v] of Object.entries({
    SUPABASE_URL: "https://mock.invalid",
    SUPABASE_ANON_KEY: "test",
    SUPABASE_SERVICE_ROLE_KEY: "server",
    GARE_AI_BRIDGE_SECRET: "fake",
    GARE_OPENROUTER_PROFILE: "free",
  })
) Deno.env.set(k, v);
const company_id = "d2000000-0000-4000-a000-000000000002";
const errors = [];
globalThis.fetch = async (url, init) => {
  const path = new URL(url).pathname;
  const json = (v) => Response.json(v);
  if (path === "/auth/v1/user") return json({ id: "tester" });
  if (path.endsWith("/gare_pilot_role")) return json(role);
  if (path.endsWith("/edge_function_rate_limits")) {
    return new Response(null, { headers: { "content-range": "*/0" } });
  }
  if (path.endsWith("/gare_sources") && init.method === "GET") {
    return json({ id: "source", company_id, key: "TED", enabled });
  }
  if (path.endsWith("/gare-pilot-ai")) {
    bridge++;
    if (init.body.includes("privato")) errors.push("private");
    return json({
      usage: { cost_usd: 0, cost_is_estimated: false },
      content: '{"terms":["sopralluogo"]}',
    });
  }
  if (path === "/v3/notices/search") {
    calls++;
    if (new Headers(init.headers).has("authorization")) errors.push("auth");
    return json({
      notices: [{
        "publication-number": "11-2026",
        "notice-title": { ita: "Test" },
      }],
      totalNoticeCount: 1,
    });
  }
  if (path.endsWith("/gare_notice_versions")) {
    if (init.method === "GET") return json([]);
    writes++;
    return json(JSON.parse(init.body).map((row) => ({ ...row, id: "notice" })));
  }
  if (path.endsWith("/gare_tenders")) return json([]);
  if (path.endsWith("/gare_sources") || path.endsWith("/gare_ingestion_runs")) {
    return json({ id: "run" });
  }
  errors.push(path);
  return new Response(null, { status: 400 });
};
await import("../../supabase/functions/gare-pilot-tools/index.ts");
const ted = { action: "ted-search", scope: "ACTIVE", page: 1, query: "CY=ITA" };
const invoke = (
  body,
  token = "Bearer user",
  origin = "https://app.ediliziaincloud.com",
) =>
  handle(
    new Request("https://mock.invalid", {
      method: "POST",
      headers: {
        origin,
        authorization: token,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );
assert.equal((await invoke(ted, "")).status, 401);
assert.equal(
  (await invoke(ted, "Bearer test", "https://foreign.invalid")).status,
  403,
);
assert.equal((await invoke(ted)).status, 403);
role = "editor";
assert.equal((await invoke(ted)).status, 403);
assert.equal((await invoke({ ...ted, page: 0 })).status, 400);
assert.equal((await invoke({ ...ted, query: "x".repeat(9000) })).status, 413);
assert.equal(calls, 0);
enabled = true;
const r = await invoke(ted);
assert.equal(r.status, 200);
const { notices } = await r.json();
assert.equal(notices[0].normalized.title, "Test");
assert.equal(notices[0].raw, undefined);
assert.equal(calls, 1);
assert.equal(writes, 1);
const ask = { action: "terms", query: "visita al sito", document: "privato" };
assert.deepEqual(await (await invoke(ask)).json(), { terms: ["sopralluogo"] });
Deno.env.set("GARE_OPENROUTER_PROFILE", "credits");
assert.equal((await invoke(ask)).status, 503);
assert.equal(bridge, 1);
assert.deepEqual(errors, []);
console.log(
  "OK · accesso, azienda, origine, fonte, limiti, versione TED e AI senza credito",
);
