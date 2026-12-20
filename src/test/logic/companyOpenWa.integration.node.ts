// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { createCompanyOpenWaHandler, type CompanyOpenWaDeps } from "../../../supabase/functions/_shared/companyOpenWaHandler";
import { createCompanyOpenWaWebhook } from "../../../supabase/functions/_shared/companyOpenWaWebhook";
import {
  channelAllowed,
  tenantSessionName,
  verifyOpenWaSignature,
} from "../../../supabase/functions/_shared/companyOpenWaPolicy";
import { reconcileCompanyOpenWa } from "../../../supabase/functions/_shared/companyOpenWaReconcile";
import { A, B, makeDb, USER } from "../helpers/companyOpenWaDb";
const SA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  SB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let ctx: Awaited<ReturnType<typeof makeDb>>,
  handler: ReturnType<typeof createCompanyOpenWaHandler>,
  remote: Mock<CompanyOpenWaDeps["remote"]>;
const ok = (json: any = {}) => ({
  ok: true,
  status: 200,
  json,
  text: JSON.stringify(json),
});
const call = (action: string, company = A, extra: any = {}) =>
  handler(
    new Request("https://test", {
      method: "POST",
      body: JSON.stringify({ action, company_id: company, ...extra }),
    }),
  );
async function seed(company = A, id = SA, provider = "remote-a") {
  await ctx.db.query(
    "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true) ON CONFLICT(company_id) DO UPDATE SET enabled=true",
    [company],
  );
  await ctx.db.query(
    "INSERT INTO company_openwa_sessions(id,company_id,provider_session_id,state,identity_verified,phone) VALUES($1,$2,$3,'connected',true,$4)",
    [id, company, provider, id === SB ? "393338765432" : "393331234567"],
  );
}
async function signature(raw: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("test-secret"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return [
    ...new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)),
    ),
  ].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function hook(payload: any, signed = true) {
  const raw = JSON.stringify(payload);
  return createCompanyOpenWaWebhook({
    admin: ctx.admin,
    secret: async () => "test-secret",
  })(
    new Request("https://test", {
      method: "POST",
      body: raw,
      headers: signed ? { "x-openwa-signature": await signature(raw) } : {},
    }),
  );
}
beforeEach(async () => {
  ctx = await makeDb();
  await ctx.db.query("INSERT INTO profiles(id,company_id)VALUES($1,$2)",[USER,A]);
  remote = vi.fn<CompanyOpenWaDeps["remote"]>(async (path: string) =>
    path.endsWith("send-text")
      ? ok({ id: "msg-1" })
      : ok({ status: "ready", phone: "393331234567" })
  );
  handler = createCompanyOpenWaHandler({
    authenticate: async () => ({ admin: ctx.admin, userId: USER }),
    superAdmin: async () => {},
    authorize: async (_a, _u, company) => {
      if (company !== A) throw new Response(null, { status: 403 });
    },
    remote,
    webhook: async () => ({
      url: "https://test/webhook",
      secret: "test-secret",
    }),
  });
});
afterEach(async () => {
  await ctx.db.close();
});
describe("Company WhatsApp: actual database and HTTP handler", () => {
  it("reads the queue for an authenticated legacy UUID without RFC variant bits", async () => {
    const actor = "93000000-0000-8000-7000-000000000099";
    await ctx.db.query("INSERT INTO profiles(id,company_id)VALUES($1,$2)",[actor,A]);
    const legacyHandler = createCompanyOpenWaHandler({
      authenticate: async () => ({ admin: ctx.admin, userId: actor }),
      superAdmin: async () => {},
      authorize: async (_admin, user, company) => {
        expect(user).toBe(actor);
        if (company !== A) throw new Response(null, { status: 403 });
      },
      remote,
      webhook: async () => ({ url: "https://test/webhook", secret: "test-secret" }),
    });
    const request = (company: string) => legacyHandler(new Request("https://test", {
      method: "POST",
      body: JSON.stringify({ action: "list_queue", company_id: company }),
    }));
    const response = await request(A);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ jobs: [] });
    expect((await request(B)).status).toBe(403);
    expect(remote).not.toHaveBeenCalled();
  });
  it.each([false, true])("registers gateway v0.23.3-compatible webhook events and method (existing=%s)", async (existing) => {
    await ctx.db.query("UPDATE company_openwa_capacity SET max_sessions=2");
    await ctx.db.query("INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true)", [A]);
    // The deployed v0.23.3 Create/UpdateWebhookDto accepts these subscriptions;
    // message.receipt is a parser compatibility alias, not a gateway event.
    const supported = new Set(["message.received", "message.sent", "session.status", "message.ack", "message.failed"]);
    remote.mockImplementation(async (path, init) => {
      if (path === "/api/sessions" && init?.method === "POST") return ok({ id: "created-remote" });
      if (path.endsWith("/webhooks") && !init) return ok(existing ? [{ id: "hook-1", url: "https://test/webhook", events: ["message.received", "session.status"] }] : []);
      if (path.includes("/webhooks") && init) {
        const body = JSON.parse(String(init.body)) as {events:string[]};
        const method = path.endsWith("/hook-1") ? "PUT" : "POST";
        if (init.method !== method || body.events.some(event => !supported.has(event))) return { ok:false,status:400,json:{error:"Unsupported webhook contract"},text:"Unsupported webhook contract" };
        return ok({ id:"hook-1" });
      }
      return ok({});
    });
    expect((await call("connect")).status).toBe(200);
    const writes = remote.mock.calls.filter(([path, init]) => path.includes("/webhooks") && init);
    expect(writes).toHaveLength(1);
    expect(writes[0][1]?.method).toBe(existing ? "PUT" : "POST");
    expect(JSON.parse(String(writes[0][1]?.body)).events).toEqual([...supported]);
  });
  it("defaults to unavailable; no provider call for disabled tenant", async () => {
    expect(await (await call("status")).json()).toMatchObject({
      enabled: false,
      sessions: [],
    });
    expect((await call("connect")).status).toBe(403);
    expect(remote).not.toHaveBeenCalled();
  });
  it("denies access to another company even with guessed session id", async () => {
    await seed(B, SB, "remote-b");
    expect((await call("refresh", B, { session_id: SB })).status).toBe(403);
    expect(remote).not.toHaveBeenCalled();
  });
  it("scopes every supplied session to the authorized company", async () => {
    await seed();
    await seed(B, SB, "remote-b");
    expect((await call("refresh", A, { session_id: SB })).status).toBe(404);
    expect(remote).not.toHaveBeenCalled();
  });
  it("blocks suspended and expired companies", async () => {
    await seed();
    await ctx.db.query("UPDATE company_openwa_access SET suspended=true");
    expect((await call("refresh", A, { session_id: SA })).status).toBe(403);
    await ctx.db.query("UPDATE company_openwa_access SET suspended=false");
    await ctx.db.query("UPDATE companies SET status='expired'");
    expect((await call("connect")).status).toBe(403);
  });
  it("does not disclose infrastructure identifiers in status DTO", async () => {
    await seed();
    const r = await (await call("status")).json();
    expect(r.sessions[0].id).toBe(SA);
    expect(JSON.stringify(r)).not.toContain("remote-a");
    expect(JSON.stringify(r)).not.toContain("lease_token");
  });
  it("refuses creation until capacity has been explicitly configured", async () => {
    await ctx.db.query(
      "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true)",
      [A],
    );
    expect((await call("connect")).status).toBe(409);
    expect(remote).not.toHaveBeenCalled();
  });
  it("reserves and reuses a single session for concurrent company users", async () => {
    await ctx.db.query("UPDATE company_openwa_capacity SET max_sessions=2");
    await ctx.db.query(
      "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true)",
      [A],
    );
    remote.mockImplementation(async (path: string, init: any) =>
      path === "/api/sessions" && init?.method === "POST"
        ? ok({ id: "created-remote" })
        : path.endsWith("/webhooks") && !init
        ? ok([])
        : ok({})
    );
    const first = await call("connect");
    expect(first.status).toBe(200);
    const second = await call("connect");
    expect(second.status).toBe(200);
    expect((await ctx.db.query("SELECT * FROM company_openwa_sessions")).rows)
      .toHaveLength(1);
    expect(
      remote.mock.calls.filter(([p, i]) =>
        p === "/api/sessions" && i?.method === "POST"
      ),
    ).toHaveLength(1);
  });
  it("enforces global and company limits atomically in PostgreSQL", async () => {
    await ctx.db.query("UPDATE company_openwa_capacity SET max_sessions=1");
    await ctx.db.query(
      "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true),($2,true)",
      [A, B],
    );
    for (const company of [A, B]) {
      expect(
        (await ctx.admin.rpc("company_openwa_acquire", {
          p_company: company,
          p_token: USER,
        })).data,
      ).toBe(true);
    }
    expect(
      (await ctx.admin.rpc("company_openwa_reserve", {
        p_company: A,
        p_user: USER,
        p_token: USER,
      })).error,
    ).toBeNull();
    expect(
      (await ctx.admin.rpc("company_openwa_reserve", {
        p_company: B,
        p_user: USER,
        p_token: USER,
      })).error.message,
    ).toContain("capacity_exhausted");
  });
  it("lease cannot be stolen or released by a different token", async () => {
    await seed();
    expect(
      (await ctx.admin.rpc("company_openwa_acquire", {
        p_company: A,
        p_token: USER,
      })).data,
    ).toBe(true);
    expect((await call("refresh", A, { session_id: SA })).status).toBe(409);
    await ctx.admin.rpc("company_openwa_release", { p_company: A, p_token: B });
    expect((await call("refresh", A, { session_id: SA })).status).toBe(409);
    await ctx.db.query(
      "UPDATE company_openwa_access SET lease_until=now()-interval '1 second'",
    );
    expect((await call("refresh", A, { session_id: SA })).status).toBe(200);
  });
  it("sends through exactly the selected company session and persists provider identity", async () => {
    await seed();
    await seed(B, SB, "remote-b");
    const r = await call("send_text", A, {
      session_id: SA,
      to: "+393339876543",
      text: "Ciao",
      request_id: USER,
    });
    expect(r.status).toBe(200);
    const rows =
      (await ctx.db.query<any>("SELECT * FROM company_openwa_messages")).rows;
    expect(rows[0]).toMatchObject({
      company_id: A,
      session_id: SA,
      provider: "openwa",
      status: "sent",
      provider_msg_id: "msg-1",
    });
    expect(remote.mock.calls.some(([p]) => p.includes("remote-b"))).toBe(false);
  });
  it.each([true, 123, { id: "nested" }, ["nested"], "   "].map(value => ({value})))(
    "holds an unusable provider message identity instead of confirming delivery: %j",
    async ({value: id}) => {
      await seed();
      remote.mockImplementation(async (path) => path.endsWith("send-text") ? ok({ id }) : ok({ status: "ready", phone: "393331234567" }));
      const requestId = crypto.randomUUID();
      const response = await call("send_text", A, {
        session_id: SA, to: "393330000000", text: "Receipt validation", request_id: requestId,
      });
      expect(response.status).toBe(502);
      const row = (await ctx.db.query<any>("SELECT status,provider_msg_id FROM company_openwa_messages WHERE request_id=$1", [requestId])).rows[0];
      expect(row).toEqual({ status: "unknown", provider_msg_id: null });
      expect((await call("send_text", A, {session_id: SA, to: "393330000000", text: "Receipt validation", request_id: requestId})).status).toBe(409);
      expect(remote.mock.calls.filter(([path]) => path.endsWith("send-text"))).toHaveLength(1);
    },
  );
  it("never sends the same request twice, even if the user retries", async () => {
    await seed();
    for (let i = 0; i < 2; i++) {
      expect(
        (await call("send_text", A, {
          session_id: SA,
          to: "+393339876543",
          text: "Ciao",
          request_id: USER,
        })).status,
      ).toBe(200);
    }
    expect(remote.mock.calls.filter(([p]) => p.endsWith("send-text")))
      .toHaveLength(1);
  });
  it("does not retry or report sent after an ambiguous provider timeout", async () => {
    await seed();
    remote.mockImplementation(async (p: string) =>
      p.endsWith("send-text")
        ? { ok: false, status: 0, json: null, text: "timeout" }
        : ok({ status: "ready" })
    );
    expect(
      (await call("send_text", A, {
        session_id: SA,
        to: "+393339876543",
        text: "Ciao",
        request_id: USER,
      })).status,
    ).toBe(502);
    expect(
      (await call("send_text", A, {
        session_id: SA,
        to: "+393339876543",
        text: "Ciao",
        request_id: USER,
      })).status,
    ).toBe(409);
    expect(
      (await ctx.db.query<any>("SELECT status FROM company_openwa_messages"))
        .rows[0].status,
    ).toBe("unknown");
    expect(remote.mock.calls.filter(([p]) => p.endsWith("send-text")))
      .toHaveLength(1);
  });
  it("blocks a contact from another company and honors opt-out", async () => {
    await seed();
    await ctx.db.query("INSERT INTO marketing_contacts VALUES($1,$2,$3,true)", [
      SB,
      B,
      "+393339876543",
    ]);
    expect(
      (await call("send_text", A, {
        session_id: SA,
        contact_id: SB,
        text: "Ciao",
        request_id: USER,
      })).status,
    ).toBe(404);
    await ctx.db.query("UPDATE marketing_contacts SET company_id=$1", [A]);
    expect(
      (await call("send_text", A, {
        session_id: SA,
        contact_id: SB,
        text: "Ciao",
        request_id: USER,
      })).status,
    ).toBe(403);
    expect(remote.mock.calls.filter(([p]) => p.endsWith("send-text")))
      .toHaveLength(0);
  });
  it("preserves session and history when revocation is not confirmed remotely", async () => {
    await seed();
    remote.mockResolvedValue({
      ok: false,
      status: 503,
      json: null,
      text: "private internal address",
    });
    expect((await call("disconnect", A, { session_id: SA })).status).toBe(503);
    const s = (await ctx.db.query<any>("SELECT * FROM company_openwa_sessions"))
      .rows[0];
    expect(s.revoked_at).toBeNull();
    expect(s.state).toBe("disconnected");
  });
  it("revokes only after remote confirmation and preserves messages", async () => {
    await seed();
    await call("send_text", A, {
      session_id: SA,
      to: "+393339876543",
      text: "Ciao",
      request_id: USER,
    });
    expect((await call("disconnect", A, { session_id: SA })).status).toBe(200);
    expect(
      (await ctx.db.query<any>("SELECT state FROM company_openwa_sessions"))
        .rows[0].state,
    ).toBe("revoked");
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(1);
  });
  it("enforces a composite foreign key against cross-company messages", async () => {
    await seed();
    await expect(
      ctx.db.query(
        "INSERT INTO company_openwa_messages(company_id,session_id,chat_id,direction,status) VALUES($1,$2,'x','inbound','received')",
        [B, SA],
      ),
    ).rejects.toThrow();
  });
  it("denies direct browser reads and RPC execution at the database layer", async () => {
    await seed();
    await ctx.db.exec("SET ROLE authenticated");
    await expect(ctx.db.query("SELECT * FROM company_openwa_sessions")).rejects
      .toThrow("permission denied");
    await expect(
      ctx.db.query("SELECT public.company_openwa_acquire($1,$2)", [A, USER]),
    ).rejects.toThrow("permission denied");
    await ctx.db.exec("RESET ROLE");
  });
  it("denies anonymous database access", async () => {
    await ctx.db.exec("SET ROLE anon");
    await expect(ctx.db.query("SELECT * FROM company_openwa_messages")).rejects
      .toThrow("permission denied");
    await ctx.db.exec("RESET ROLE");
  });
});
describe("Authenticated provider callbacks", () => {
  it("rejects missing and invalid HMAC before looking up sessions", async () => {
    expect(
      (await hook({ event: "message.received", session: "remote-a" }, false))
        .status,
    ).toBe(401);
    expect(await verifyOpenWaSignature("secret", "body", "0".repeat(64))).toBe(
      false,
    );
  });
  it("routes identical message ids independently for two tenants", async () => {
    await seed();
    await seed(B, SB, "remote-b");
    for (const session of ["remote-a", "remote-b"]) {
      expect(
        (await hook({
          event: "message.received",
          session,
          data: { id: "shared-id", from: "393339876543@c.us", body: "Ciao" },
        })).status,
      ).toBe(200);
    }
    const rows = (await ctx.db.query<any>(
      "SELECT company_id,session_id FROM company_openwa_messages ORDER BY company_id",
    )).rows;
    expect(rows).toEqual([{ company_id: A, session_id: SA }, {
      company_id: B,
      session_id: SB,
    }]);
  });
  it("ignores forged company_id and resolves contacts only in the owning tenant", async () => {
    await seed();
    await ctx.db.query(
      "INSERT INTO marketing_contacts VALUES($1,$2,$3,false)",
      [SB, B, "393339876543"],
    );
    await hook({
      event: "message.received",
      session: "remote-a",
      company_id: B,
      data: { id: "1", from: "393339876543@c.us", body: "Ciao" },
    });
    expect(
      (await ctx.db.query<any>(
        "SELECT company_id,contact_id FROM company_openwa_messages",
      )).rows[0],
    ).toEqual({ company_id: A, contact_id: null });
  });
  it("deduplicates parallel deliveries with a PostgreSQL unique constraint", async () => {
    await seed();
    const payload = {
      event: "message.received",
      session: "remote-a",
      data: { id: "same", from: "393339876543@c.us", body: "Ciao" },
    };
    await Promise.all([hook(payload), hook(payload)]);
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(1);
  });
  it("subscribes existing verified lines to phone sends without changing other hooks", async () => {
    await seed();
    const url = "https://test/webhook";
    remote.mockImplementation(async (path) => path.endsWith("/webhooks")
      ? ok([{id:"other",url:"https://other.invalid",events:[]},{id:"own",url,events:["message.received","message.ack"]}])
      : ok({status:"ready",phone:"393331234567"}));
    expect((await reconcileCompanyOpenWa(ctx.admin, remote, url)).failed).toBe(0);
    const writes = remote.mock.calls.filter(([,init]) => init?.method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toMatch(/webhooks\/own$/);
    expect(JSON.parse(String(writes[0][1]?.body)).events).toEqual(["message.received","message.ack","message.sent"]);
  });
  it("preserves the original request when the gateway echoes a CRM send", async () => {
    await seed();
    const data = {id:"msg-1",fromMe:true,to:"393339876543@c.us",body:"Ciao"};
    const echo = () => hook({event:"message.sent",session:"remote-a",data});
    let raceStatus = 0;
    remote.mockImplementation(async path => {
      if (path.endsWith("send-text")) {
        raceStatus = (await echo()).status;
        return ok({id:data.id});
      }
      return ok({status:"ready",phone:"393331234567"});
    });
    expect((await call("send_text",A,{session_id:SA,to:"+393339876543",text:data.body,request_id:USER})).status).toBe(200);
    expect(raceStatus).toBe(503);
    expect((await echo()).status).toBe(200);
    expect((await ctx.db.query("SELECT request_id,status FROM company_openwa_messages")).rows)
      .toEqual([{request_id:USER,status:"sent"}]);
  });
  it("stores linked-device sends once on the recipient thread and ignores group sends", async () => {
    await seed();
    const data = {id:"phone-1", fromMe:true, from:"393331234567@c.us", to:"393339876543@s.whatsapp.net", body:"Confermato"};
    for (const event of ["message.sent","message.received"]) {
      expect((await hook({event,session:"remote-a",data})).status).toBe(200);
    }
    await hook({event:"message.sent",session:"remote-a",data:{...data,id:"group",to:"123@g.us"}});
    expect((await ctx.db.query("SELECT direction,status,chat_id,body FROM company_openwa_messages")).rows)
      .toEqual([{direction:"outbound",status:"sent",chat_id:"393339876543@c.us",body:"Confermato"}]);
  });
  it("ignores echo, unknown events, groups and disabled company callbacks", async () => {
    await seed();
    for (const data of [{ fromMe: true }, { from: "group@g.us" }]) {
      await hook({ event: "message.received", session: "remote-a", data });
    }
    await hook({
      event: "message.status",
      session: "remote-a",
      data: { from: "393339876543@c.us", body: "not inbound" },
    });
    await ctx.db.query("UPDATE company_openwa_access SET enabled=false");
    await hook({
      event: "message.received",
      session: "remote-a",
      data: { from: "393339876543@c.us", body: "disabled" },
    });
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(0);
  });
  it("does not degrade the connected state on unknown or out-of-order message ack", async () => {
    await seed();
    await hook({
      event: "session.status",
      session: "remote-a",
      data: { status: "unrecognized" },
    });
    await hook({
      event: "message.status",
      session: "remote-a",
      data: { status: "failed" },
    });
    expect(
      (await ctx.db.query<any>("SELECT state FROM company_openwa_sessions"))
        .rows[0].state,
    ).toBe("connected");
  });
  it("stores media under an isolated company/session prefix and returns signed download only to owner", async () => {
    await seed();
    await seed(B, SB, "remote-b");
    await hook({
      event: "message.received",
      session: "remote-a",
      data: {
        id: "media1",
        from: "393339876543@c.us",
        media: { data: btoa("image"), mimetype: "image/jpeg" },
      },
    });
    const row =
      (await ctx.db.query<any>("SELECT * FROM company_openwa_messages"))
        .rows[0];
    expect(row.media_path).toMatch(new RegExp(`^${A}/${SA}/`));
    expect(ctx.files.size).toBe(1);
    const own = await call("media", A, { message_id: row.id });
    expect(own.status).toBe(200);
    await ctx.db.query(
      "UPDATE company_openwa_messages SET company_id=$1,session_id=$2",
      [B, SB],
    );
    expect((await call("media", A, { message_id: row.id })).status).toBe(404);
  });
  it("rejects duplicate phone identities across tenants", async () => {
    await seed();
    await seed(B, SB, "remote-b");
    await hook({
      event: "session.status",
      session: "remote-a",
      data: { status: "ready", phone: "393339876543" },
    });
    expect(
      (await hook({
        event: "session.status",
        session: "remote-b",
        data: { status: "ready", phone: "393339876543" },
      })).status,
    ).toBe(409);
    expect(
      (await ctx.db.query<any>(
        "SELECT state FROM company_openwa_sessions WHERE id=$1",
        [SB],
      )).rows[0].state,
    ).toBe("error");
  });
  it("uses globally distinct names; never operates inside the platform company", () => {
    expect(tenantSessionName(SA)).not.toBe(tenantSessionName(SB));
    expect(channelAllowed({ enabled: true }, { status: "suspended" })).toBe(
      false,
    );
  });
});

describe("Canonical opt-out enforcement", () => {
  it("blocks free-form sending to a formatted CRM phone in opt-out", async () => {
    await seed();
    await ctx.db.query("INSERT INTO marketing_contacts VALUES($1,$2,$3,true)", [
      SB,
      A,
      "+39 (333) 987 6543",
    ]);
    expect(
      (await call("send_text", A, {
        session_id: SA,
        to: "+393339876543",
        text: "Ciao",
        request_id: USER,
      })).status,
    ).toBe(403);
    expect(remote.mock.calls.some(([p]) => p.endsWith("send-text"))).toBe(
      false,
    );
  });
});
describe("Ordered provider state", () => {
  it("ignores a delayed disconnect after a newer connected event", async () => {
    await seed();
    await hook({
      event: "session.status",
      session: "remote-a",
      timestamp: "2026-12-01T10:01:00Z",
      data: { status: "ready" },
    });
    await hook({
      event: "session.status",
      session: "remote-a",
      timestamp: "2026-12-01T10:00:00Z",
      data: { status: "disconnected" },
    });
    expect(
      (await ctx.db.query<any>("SELECT state FROM company_openwa_sessions"))
        .rows[0].state,
    ).toBe("connected");
  });
  it("does not send while provider authentication is still in progress", async () => {
    await seed();
    remote.mockResolvedValue(ok({ status: "authenticating" }));
    expect(
      (await call("send_text", A, {
        session_id: SA,
        to: "+393339876543",
        text: "Ciao",
        request_id: USER,
      })).status,
    ).toBe(409);
    expect(remote.mock.calls.filter(([p]) => p.endsWith("send-text")))
      .toHaveLength(0);
  });
});
describe("Send limits and idempotency payload", () => {
  it("refuses reuse of a request id with a changed recipient or content", async () => {
    await seed();
    await call("send_text", A, {
      session_id: SA,
      to: "+393339876543",
      text: "Ciao",
      request_id: USER,
    });
    expect(
      (await call("send_text", A, {
        session_id: SA,
        to: "+393339876543",
        text: "Diverso",
        request_id: USER,
      })).status,
    ).toBe(409);
    expect(remote.mock.calls.filter(([p]) => p.endsWith("send-text")))
      .toHaveLength(1);
  });
  it("enforces a configured daily limit of zero", async () => {
    await seed();
    await ctx.db.query("UPDATE company_openwa_access SET daily_limit=0");
    expect(
      (await call("send_text", A, {
        session_id: SA,
        to: "+393339876543",
        text: "Ciao",
        request_id: USER,
      })).status,
    ).toBe(429);
  });
});
describe("Manual document sending", () => {
  it.each(["", "not a PDF"])("rejects empty or MIME-mismatched media before storage/provider writes: %j", async (content) => {
    await seed();
    const response = await call("send_media", A, {
      session_id: SA, to: "393330000000", text: "Document", request_id: USER,
      media_type: "application/pdf", media_base64: btoa(content),
    });
    expect(response.status).toBe(400);
    expect(remote.mock.calls.some(([path]) => path.endsWith("send-document"))).toBe(false);
    expect((await ctx.db.query("SELECT id FROM company_openwa_messages")).rows).toHaveLength(0);
    expect(ctx.files.size).toBe(0);
  });
  it("uploads only to the scoped bucket and sends a signed document URL", async () => {
    await seed();
    remote.mockImplementation(async (p: string) =>
      p.endsWith("send-document")
        ? ok({ id: "doc-1" })
        : ok({ status: "ready" })
    );
    const r = await call("send_media", A, {
      session_id: SA,
      to: "+393339876543",
      text: "Preventivo",
      request_id: USER,
      media_type: "application/pdf",
      media_base64: btoa("%PDF-test"),
    });
    expect(r.status).toBe(200);
    const row =
      (await ctx.db.query<any>("SELECT * FROM company_openwa_messages"))
        .rows[0];
    expect(row.media_path).toBe(`${A}/${SA}/outbound-${USER}.pdf`);
    expect(
      remote.mock.calls.some(([p, i]) =>
        p.endsWith("send-document") &&
        JSON.parse(i.body as string).url.includes("signed=1")
      ),
    ).toBe(true);
  });
  it("rejects unsupported media without invoking a send endpoint", async () => {
    await seed();
    expect(
      (await call("send_media", A, {
        session_id: SA,
        to: "+393339876543",
        request_id: USER,
        media_type: "text/html",
        media_base64: btoa("<script>"),
      })).status,
    ).toBe(400);
    expect(remote.mock.calls.some(([p]) => p.includes("/messages/"))).toBe(
      false,
    );
  });
});
describe("Preferences and incomplete media", () => {
  it("persists an explicit preferred provider without changing existing Meta settings", async () => {
    await seed();
    expect((await call("set_provider", A, { provider: "openwa" })).status).toBe(
      200,
    );
    expect(await (await call("status")).json()).toMatchObject({
      preferred_provider: "openwa",
    });
    expect((await call("set_provider", A, { provider: "invalid" })).status)
      .toBe(400);
    expect(remote).not.toHaveBeenCalled();
  });
  it("records an unavailable URL-only attachment instead of silently losing the event", async () => {
    await seed();
    await hook({
      event: "message.received",
      session: "remote-a",
      data: {
        id: "url-media",
        from: "393339876543@c.us",
        mediaUrl: "http://internal/private",
      },
    });
    const row =
      (await ctx.db.query<any>("SELECT * FROM company_openwa_messages"))
        .rows[0];
    expect(row.body).toContain("Allegato non disponibile");
    expect(row.media_path).toBeNull();
  });
});
describe("Recovery and company lifecycle", () => {
  it("retains history and marks remote revocation when a company is deleted", async () => {
    await seed();
    await call("send_text", A, {
      session_id: SA,
      to: "+393339876543",
      text: "Ciao",
      request_id: USER,
    });
    await ctx.db.query("DELETE FROM companies WHERE id=$1", [A]);
    expect(
      (await ctx.db.query<any>(
        "SELECT revocation_pending FROM company_openwa_sessions",
      )).rows[0].revocation_pending,
    ).toBe(true);
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(1);
    const report = await reconcileCompanyOpenWa(ctx.admin, remote);
    expect(report.revoked).toBe(1);
    expect(
      remote.mock.calls.some(([p, i]) =>
        p.endsWith("remote-a") && i?.method === "DELETE"
      ),
    ).toBe(true);
  });
  it("retries failed revocations without releasing infrastructure capacity", async () => {
    await seed();
    remote.mockResolvedValue({
      ok: false,
      status: 503,
      json: null,
      text: "unavailable",
    });
    await call("disconnect", A, { session_id: SA });
    expect((await call("refresh", A, { session_id: SA })).status).toBe(409);
    expect((await reconcileCompanyOpenWa(ctx.admin, remote)).failed).toBe(1);
    remote.mockResolvedValue(ok({}));
    await ctx.db.query(
      "UPDATE company_openwa_sessions SET next_check_at=now()",
    );
    expect((await reconcileCompanyOpenWa(ctx.admin, remote)).revoked).toBe(1);
  });
  it("stops a suspended company and reconciles missing sessions after a restart", async () => {
    await seed();
    await ctx.db.query("UPDATE company_openwa_access SET suspended=true");
    expect((await reconcileCompanyOpenWa(ctx.admin, remote)).stopped).toBe(1);
    await ctx.db.query("UPDATE company_openwa_access SET suspended=false");
    await ctx.db.query(
      "UPDATE company_openwa_sessions SET next_check_at=now()",
    );
    remote.mockResolvedValue({
      ok: false,
      status: 404,
      json: null,
      text: "not found",
    });
    await reconcileCompanyOpenWa(ctx.admin, remote);
    expect(
      (await ctx.db.query<any>("SELECT state FROM company_openwa_sessions"))
        .rows[0].state,
    ).toBe("disconnected");
  });
});

describe("Independent-review recovery regressions", () => {
  it("recreates a confirmed missing provider session, keeping local identity and history", async () => {
    await seed();
    remote.mockImplementation(async (path: string, init: any) =>
      path === "/api/sessions" && init?.method === "POST"
        ? ok({ id: "recovered" })
        : path.endsWith("/remote-a")
        ? { ok: false, status: 404, json: null, text: "missing" }
        : path.endsWith("/webhooks") && !init
        ? ok([])
        : ok({})
    );
    expect((await call("connect", A, { session_id: SA })).status).toBe(200);
    expect(
      (await ctx.db.query<any>(
        "SELECT id,provider_session_id FROM company_openwa_sessions",
      )).rows[0],
    ).toEqual({ id: SA, provider_session_id: "recovered" });
  });
  it("does not recreate on an ambiguous provider timeout", async () => {
    await seed();
    remote.mockResolvedValue({
      ok: false,
      status: 0,
      json: null,
      text: "timeout",
    });
    expect((await call("connect", A, { session_id: SA })).status).toBe(503);
    expect(remote.mock.calls.some(([, i]) => i?.method === "POST")).toBe(false);
  });
  it("advances unbound reservations so a later pending revocation is processed", async () => {
    await seed();
    await ctx.db.query(
      "UPDATE company_openwa_sessions SET revocation_pending=true,next_check_at=now()+interval '1 second'",
    );
    for (let i = 0; i < 10; i++) {
      await ctx.db.query(
        "INSERT INTO company_openwa_sessions(company_id,created_at,next_check_at) VALUES($1,now()-interval '20 minutes',now()-interval '1 minute')",
        [A],
      );
    }
    remote.mockResolvedValue(ok([]));
    expect((await reconcileCompanyOpenWa(ctx.admin, remote)).revoked).toBe(10);
    await ctx.db.query(
      "UPDATE company_openwa_sessions SET next_check_at=now() WHERE id=$1",
      [SA],
    );
    expect((await reconcileCompanyOpenWa(ctx.admin, remote)).revoked).toBe(1);
  });
  it("adopts an orphan remote session before revoking it instead of leaking credentials", async () => {
    await ctx.db.query(
      "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,false)",
      [A],
    );
    await ctx.db.query(
      "INSERT INTO company_openwa_sessions(id,company_id,revocation_pending) VALUES($1,$2,true)",
      [SA, A],
    );
    remote.mockImplementation(async (path: string) =>
      path === "/api/sessions"
        ? ok([{ name: `eic-t-${SA}`, id: "orphan" }])
        : ok({})
    );
    expect((await reconcileCompanyOpenWa(ctx.admin, remote)).revoked).toBe(1);
    expect(
      remote.mock.calls.some(([p, i]) =>
        p.endsWith("/orphan") && i?.method === "DELETE"
      ),
    ).toBe(true);
  });
});

describe("Identity quarantine and incomplete provider states", () => {
  it("never stores messages from a conflicting phone identity", async () => {
    await seed();
    await seed(B, SB, "remote-b");
    await hook({
      event: "session.status",
      session: "remote-a",
      data: { status: "ready", phone: "393339876543" },
    });
    expect(
      (await hook({
        event: "session.status",
        session: "remote-b",
        data: { status: "ready", phone: "393339876543" },
      })).status,
    ).toBe(409);
    await hook({
      event: "message.received",
      session: "remote-b",
      data: { id: "private-b", from: "393330000000@c.us", body: "Private" },
    });
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(0);
    expect(
      (await ctx.db.query<any>(
        "SELECT revocation_pending FROM company_openwa_sessions WHERE id=$1",
        [SB],
      )).rows[0].revocation_pending,
    ).toBe(true);
  });
  it("waits for verified identity before storing inbound content", async () => {
    await seed();
    await ctx.db.query(
      "UPDATE company_openwa_sessions SET identity_verified=false",
    );
    expect(
      (await hook({
        event: "message.received",
        session: "remote-a",
        data: { id: "unverified", from: "393330000000@c.us", body: "Private" },
      })).status,
    ).toBe(503);
  });
  it("returns retryable503 on a database outage without falsely quarantining the session", async () => {
    await seed();
    const original = ctx.admin.rpc;
    ctx.admin.rpc = async (name: string, args: any) =>
      name === "company_openwa_status_event"
        ? { data: null, error: { code: "08006" } }
        : original(name, args);
    expect(
      (await hook({
        event: "session.status",
        session: "remote-a",
        data: { status: "ready" },
      })).status,
    ).toBe(503);
    expect(
      (await ctx.db.query<any>(
        "SELECT revocation_pending FROM company_openwa_sessions",
      )).rows[0].revocation_pending,
    ).toBe(false);
  });
});

describe("Paginated thread discovery and history", () => {
  it("keeps quiet conversations discoverable after more than100 messages in another chat", async () => {
    await seed();
    await ctx.db.query(
      "INSERT INTO company_openwa_messages(company_id,session_id,chat_id,direction,status,body,created_at) VALUES($1,$2,'quiet@lid','inbound','received','Older conversation',now()-interval '1 day')",
      [A, SA],
    );
    await ctx.db.query(
      "INSERT INTO company_openwa_messages(company_id,session_id,chat_id,direction,status,body) SELECT $1,$2,'393330000000@c.us','inbound','received','Message '||g FROM generate_series(1,151) g",
      [A, SA],
    );
    const threads = await (await call("threads")).json();
    expect(threads.threads).toHaveLength(2);
    expect(threads.threads.some((t: any) => t.chat_id === "quiet@lid")).toBe(
      true,
    );
    let cursor: any = {};
    const ids = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const response = await call("thread_messages", A, {
        session_id: SA,
        chat_id: "393330000000@c.us",
        limit: 50,
        ...cursor,
      });
      expect(response.status).toBe(200);
      const data = await response.json();
      for (const m of data.messages) {
        expect(ids.has(m.id)).toBe(false);
        ids.add(m.id);
      }
      if (!data.next_cursor) break;
      cursor = data.next_cursor;
    }
    expect(ids.size).toBe(151);
  });
  it("rejects pagination into another company session and malformed cursors", async () => {
    await seed();
    await seed(B, SB, "remote-b");
    expect(
      (await call("thread_messages", A, {
        session_id: SB,
        chat_id: "393330000000@c.us",
      })).status,
    ).toBe(404);
    expect(
      (await call("threads", A, { before: "not-a-date", before_id: USER }))
        .status,
    ).toBe(400);
  });
  it("stops before provider send when a slow upload outlives the owned lease", async () => {
    await seed();
    const storage = ctx.admin.storage.from;
    ctx.admin.storage.from = () => ({
      ...storage(),
      upload: async () => {
        await ctx.db.query(
          "UPDATE company_openwa_access SET lease_until=now()-interval '1 second'",
        );
        return { error: null };
      },
    });
    expect(
      (await call("send_media", A, {
        session_id: SA,
        to: "+393339876543",
        request_id: USER,
        media_type: "application/pdf",
        media_base64: btoa("%PDF-1.7"),
      })).status,
    ).toBe(409);
    expect(remote.mock.calls.some(([p]) => p.endsWith("send-document"))).toBe(
      false,
    );
  });
});

describe("Existing platform and Meta number registries", () => {
  it("quarantines a company session if its phone is already present in the platform registry", async () => {
    await seed();
    await ctx.db.exec(
      "CREATE TABLE public.openwa_numbers(numero text,deleted_at timestamptz)",
    );
    await ctx.db.query(
      "INSERT INTO openwa_numbers VALUES('+39 333 123 4567',NULL)",
    );
    expect((await call("refresh", A, { session_id: SA })).status).toBe(409);
    expect(
      (await ctx.db.query<any>(
        "SELECT revocation_pending FROM company_openwa_sessions",
      )).rows[0].revocation_pending,
    ).toBe(true);
  });
  it("does not ingest messages after a conflicting Meta registry entry is added later", async () => {
    await seed();
    await ctx.db.exec(
      "CREATE TABLE public.ai_whatsapp_numbers(numero text,stato text)",
    );
    await ctx.db.query(
      "INSERT INTO ai_whatsapp_numbers VALUES('+393331234567','active')",
    );
    await hook({
      event: "message.received",
      session: "remote-a",
      data: { id: "shared-meta", from: "393330000000@c.us", body: "Private" },
    });
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(0);
  });
});

describe("Unresolved identities cannot be guessed as phone numbers", () => {
  it("rejects a LID destination instead of stripping it into an unrelated E164 number", async () => {
    await seed();
    expect(
      (await call("send_text", A, {
        session_id: SA,
        to: "194360188621035@lid",
        text: "Ciao",
        request_id: USER,
      })).status,
    ).toBe(400);
    expect(remote.mock.calls.some(([p]) => p.endsWith("send-text"))).toBe(
      false,
    );
  });
});

it("syncs private marks independently from assignment and pauses the operative bridge",async()=>{
  await seed();
  await ctx.db.query("insert into profiles(id,company_id) values($1,$2)",[USER,A]);
  await ctx.db.query("update company_openwa_sessions set purpose='operativo' where id=$1",[SA]);
  const key={session_id:SA,chat_id:"393339876543@c.us"};
  await ctx.db.query("insert into company_openwa_messages(company_id,session_id,chat_id,direction,status) values($1,$2,$3,'inbound','received')",[A,SA,key.chat_id]);
  for(const [field,value] of [["pinned",true],["assignee",USER],["paused",true]]){
    const res=await call("update_chat",A,{...key,field,value});
    expect(res.status,await res.text()).toBe(200);
  }
  const result=await (await call("threads",A,{workspace:true})).json();
  expect(result.threads[0].workspace).toMatchObject({pinned:true,assignee:USER,paused:true});
  expect((await call("update_chat",A,{...key,field:"archived",value:true,last_id:"stale"})).status).toBe(409);
  expect((await call("update_chat",B,{...key,field:"paused",value:false})).status).toBe(403);
  expect((await hook({event:"message.received",session:"remote-a",data:{id:"paused-1",from:key.chat_id,body:"Presente"}})).status).toBe(200);
  expect((await ctx.db.query("select id from company_openwa_messages")).rows).toHaveLength(2);
});
it("accepts a PCM voice file as a document and rejects spoofed audio",async()=>{
  await seed();
  remote.mockImplementation(async (path:string)=>path.endsWith("send-document")?ok({id:"wav-1"}):ok({status:"ready"}));
  const args={session_id:SA,to:"+393339876543",text:"",request_id:USER,media_type:"audio/wav"};
  expect((await call("send_media",A,{...args,media_base64:btoa("invalid")})).status).toBe(400);
  const bytes=new Uint8Array(46);
  const view=new DataView(bytes.buffer);
  bytes.set(new TextEncoder().encode("RIFF"));bytes.set(new TextEncoder().encode("WAVEfmt "),8);bytes.set(new TextEncoder().encode("data"),36);
  for(const [k,v] of [[4,38],[16,16],[20,1],[22,1],[24,16000],[28,32000],[32,2],[34,16],[40,2]])view.setUint16(k,v,true);
  const res=await call("send_media",A,{...args,request_id:SA,media_base64:btoa(String.fromCharCode(...bytes))});
  expect(res.status,await res.text()).toBe(200);
  expect(remote.mock.calls.some(([p,o])=>p.endsWith("send-document")&&String(o?.body).includes("vocale.wav"))).toBe(true);
});
