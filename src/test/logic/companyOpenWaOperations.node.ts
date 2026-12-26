// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { A, B, makeDb, USER } from "../helpers/companyOpenWaDb";
import {
  authorizeCompanyWaContextRecord,
  resolveCompanyWaContext,
} from "../../../supabase/functions/_shared/companyOpenWaContext";
import { createCompanyOpenWaHandler, type CompanyOpenWaDeps } from "../../../supabase/functions/_shared/companyOpenWaHandler";
import { createCompanyOpenWaWebhook } from "../../../supabase/functions/_shared/companyOpenWaWebhook";
import {
  maintainCompanyOpenWa,
  receiptFromPayload,
} from "../../../supabase/functions/_shared/companyOpenWaOperations";
import {
  validateCompanyWaTelemetry,
  verifyTelemetrySecret,
} from "../../../supabase/functions/_shared/companyOpenWaTelemetry";
const SESSION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  CONTACT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
let ctx: Awaited<ReturnType<typeof makeDb>>,
  handler: ReturnType<typeof createCompanyOpenWaHandler>,
  remote: Mock<CompanyOpenWaDeps["remote"]>;
const ok = (json: any) => ({
  ok: true,
  status: 200,
  json,
  text: JSON.stringify(json),
});
const call = (action: string, extra: any = {}) =>
  handler(
    new Request("https://test", {
      method: "POST",
      body: JSON.stringify({ action, company_id: A, ...extra }),
    }),
  );
async function hook(data: any) {
  const raw = JSON.stringify(data);
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode("test-secret"),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = [
    ...new Uint8Array(
      await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)),
    ),
  ].map((b) => b.toString(16).padStart(2, "0")).join("");
  return createCompanyOpenWaWebhook({
    admin: ctx.admin,
    secret: async () => "test-secret",
  })(
    new Request("https://test", {
      method: "POST",
      body: raw,
      headers: { "x-openwa-signature": sig },
    }),
  );
}
beforeEach(async () => {
  ctx = await makeDb();
  await ctx.db.query("INSERT INTO profiles(id,company_id)VALUES($1,$2)",[USER,A]);
  await ctx.db.query(
    "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true)",
    [A],
  );
  await ctx.db.query(
    "INSERT INTO company_openwa_sessions(id,company_id,provider_session_id,state,identity_verified,phone) VALUES($1,$2,'remote-a','connected',true,'393331234567')",
    [SESSION, A],
  );
  remote = vi.fn<CompanyOpenWaDeps["remote"]>(async (path: string) =>
    path.endsWith("send-text")
      ? ok({ id: "msg-1" })
      : ok({ status: "ready", phone: "393331234567" })
  );
  handler = createCompanyOpenWaHandler({
    authenticate: async () => ({ admin: ctx.admin, userId: USER }),
    superAdmin: async () => {},
    authorize: async (_a, _u, c) => {
      if (c !== A) throw new Response(null, { status: 403 });
    },
    remote,
    webhook: async () => ({ url: "https://test/hook", secret: "test-secret" }),
  });
});
afterEach(async () => {
  await ctx.db.close();
});
describe("Provider delivery confirmations", () => {
  it("updates delivered/read monotonically and deduplicates out-of-order receipts", async () => {
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Ciao",
    });
    for (const status of ["read", "delivered", "read"]) {
      expect(
        (await hook({
          event: "message.ack",
          session: "remote-a",
          data: { messageId: "msg-1", status },
        })).status,
      ).toBe(200);
    }
    expect(
      (await ctx.db.query<any>("SELECT status FROM company_openwa_messages"))
        .rows[0].status,
    ).toBe("read");
    expect(
      (await call("send_text", {
        session_id: SESSION,
        request_id: USER,
        to: "393339876543",
        text: "Ciao",
      })).status,
    ).toBe(200);
  });
  it("retains a signed receipt that arrives before the provider send response is saved", async () => {
    remote.mockImplementation(async (path: string) => {
      if (path.endsWith("send-text")) {
        await hook({
          event: "message.ack",
          session: "remote-a",
          data: { messageId: "msg-early", status: "delivered" },
        });
        return ok({ messageId: "msg-early" });
      }
      return ok({ status: "ready", phone: "393331234567" });
    });
    expect(
      (await call("send_text", {
        session_id: SESSION,
        request_id: USER,
        to: "393339876543",
        text: "Ciao",
      })).status,
    ).toBe(200);
    expect(
      (await ctx.db.query<any>("SELECT status FROM company_openwa_messages"))
        .rows[0].status,
    ).toBe("delivered");
  });
  it("accepts late delivery evidence for a disabled company but never treats it as inbound content", async () => {
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Ciao",
    });
    await ctx.db.query("UPDATE company_openwa_access SET enabled=false");
    expect(
      (await hook({
        event: "message.ack",
        session: "remote-a",
        data: { messageId: "msg-1", status: "read" },
      })).status,
    ).toBe(200);
    expect(
      (await ctx.db.query<any>("SELECT status FROM company_openwa_messages"))
        .rows[0].status,
    ).toBe("read");
  });
  it("does not guess numeric ack codes or accept foreign-session receipts", async () => {
    expect(
      receiptFromPayload(
        "message.ack",
        { messageId: "x", status: 3 },
        new Date().toISOString(),
      ),
    ).toBeNull();
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Ciao",
    });
    await ctx.db.query(
      "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true)",
      [B],
    );
    await ctx.db.query(
      "INSERT INTO company_openwa_sessions(id,company_id,provider_session_id) VALUES($1,$2,'remote-b')",
      [CONTACT, B],
    );
    await hook({
      event: "message.ack",
      session: "remote-b",
      data: { messageId: "msg-1", status: "read" },
    });
    expect(
      (await ctx.db.query<any>("SELECT status FROM company_openwa_messages"))
        .rows[0].status,
    ).toBe("sent");
  });
});
describe("Explicit retention and health telemetry", () => {
  it("keeps retention disabled by default and exposes only observed service health", async () => {
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Private",
    });
    await ctx.db.query(
      "UPDATE company_openwa_messages SET created_at=now()-interval '90 days'",
    );
    expect((await maintainCompanyOpenWa(ctx.admin, remote)).purged).toBe(0);
    const monitor = await (await call("admin_monitor")).json();
    expect(monitor.service.available).toBe(true);
    expect(monitor.service.vpn.state).toBe("unknown");
    expect(monitor.service.resources).toBeNull();
  });
  it("removes expired content and media but retains opaque send idempotency", async () => {
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Private",
    });
    const path = `${A}/${SESSION}/x.pdf`;
    ctx.files.set(path, new Uint8Array([1]));
    await ctx.db.query(
      "UPDATE company_openwa_messages SET created_at=now()-interval '90 days',media_path=$1",
      [path],
    );
    await ctx.db.query("UPDATE company_openwa_access SET retention_days=30");
    expect((await maintainCompanyOpenWa(ctx.admin, remote)).purged).toBe(1);
    expect(ctx.files.has(path)).toBe(false);
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(0);
    expect(
      (await call("send_text", {
        session_id: SESSION,
        request_id: USER,
        to: "393339876543",
        text: "Private",
      })).status,
    ).toBe(200);
    expect(remote.mock.calls.filter(([p]) => p.endsWith("send-text")))
      .toHaveLength(1);
  });
  it("keeps the database row if attachment deletion is not confirmed", async () => {
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Private",
    });
    await ctx.db.query(
      "UPDATE company_openwa_messages SET created_at=now()-interval '90 days',media_path=$1",
      [`${A}/${SESSION}/x.pdf`],
    );
    await ctx.db.query("UPDATE company_openwa_access SET retention_days=30");
    const original = ctx.admin.storage.from;
    ctx.admin.storage.from = () => ({
      ...original(),
      remove: async () => ({ error: { message: "unavailable" } }),
    });
    expect((await maintainCompanyOpenWa(ctx.admin, remote)).failed).toBe(1);
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(1);
  });
  it("validates dedicated telemetry credentials and rejects invented or invalid metrics", () => {
    expect(verifyTelemetrySecret("x".repeat(32), "x".repeat(32))).toBe(true);
    expect(verifyTelemetrySecret("short", "short")).toBe(false);
    expect(() =>
      validateCompanyWaTelemetry({
        vpn_state: "up",
        resources: { cpu_percent: 101 },
      })
    ).toThrow();
    expect(
      validateCompanyWaTelemetry({
        vpn_state: "unknown",
        resources: { ram_mb: 100 },
      }).resources,
    ).toEqual({ ram_mb: 100 });
  });
});
describe("Company-native recipient resolution", () => {
  it("resolves a customer phone server-side and ignores a frontend recipient override", async () => {
    await ctx.db.exec(
      "ALTER TABLE profiles ADD COLUMN phone text;ALTER TABLE profiles ADD COLUMN marketing_contact_id uuid",
    );
    await ctx.db.query(
      "INSERT INTO profiles(id,company_id,phone) VALUES($1,$2,$3)",
      [CONTACT, A, "+393330000000"],
    );
    const response = await call("send_context", {
      session_id: SESSION,
      request_id: USER,
      context: { type: "customer", id: CONTACT },
      to: "393339999999",
      text: "Sopralluogo",
    });
    expect(response.status).toBe(200);
    const send = remote.mock.calls.find(([p]) => p.endsWith("send-text"))!;
    expect(JSON.parse(send[1].body as string).chatId).toBe("393330000000@c.us");
    const row = (await ctx.db.query<any>(
      "SELECT context_type,context_id FROM company_openwa_messages",
    )).rows[0];
    expect(row).toEqual({ context_type: "customer", context_id: CONTACT });
  });
  it("rejects a native customer from another company before provider access", async () => {
    await ctx.db.exec(
      "ALTER TABLE profiles ADD COLUMN phone text;ALTER TABLE profiles ADD COLUMN marketing_contact_id uuid",
    );
    await ctx.db.query(
      "INSERT INTO profiles(id,company_id,phone) VALUES($1,$2,$3)",
      [CONTACT, B, "+393330000000"],
    );
    expect(
      (await call("send_context", {
        session_id: SESSION,
        request_id: USER,
        context: { type: "customer", id: CONTACT },
        text: "Private",
      })).status,
    ).toBe(404);
    expect(remote).not.toHaveBeenCalled();
  });
});

describe("Retention serialization and record-scoped reads", () => {
  it("does not claim or purge during an active send lease", async () => {
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Once",
    });
    await ctx.db.query(
      "UPDATE company_openwa_messages SET created_at=now()-interval '90 days'",
    );
    await ctx.db.query("UPDATE company_openwa_access SET retention_days=30");
    await ctx.admin.rpc("company_openwa_acquire", {
      p_company: A,
      p_token: USER,
    });
    expect(
      (await ctx.admin.rpc("company_openwa_retention_claim", { p_limit: 50 }))
        .data,
    ).toEqual([]);
    await ctx.admin.rpc("company_openwa_release", {
      p_company: A,
      p_token: USER,
    });
    const claims =
      (await ctx.admin.rpc("company_openwa_retention_claim", { p_limit: 50 }))
        .data;
    expect(claims).toHaveLength(1);
    expect(
      (await ctx.admin.rpc("company_openwa_retention_finish", {
        p_id: claims[0].id,
        p_company: A,
        p_token: USER,
      })).data,
    ).toBe(false);
    await ctx.admin.rpc("company_openwa_retention_acquire", {
      p_company: A,
      p_token: USER,
    });
    expect(
      (await ctx.admin.rpc("company_openwa_acquire", {
        p_company: A,
        p_token: CONTACT,
      })).data,
    ).toBe(false);
    expect(
      (await ctx.admin.rpc("company_openwa_retention_finish", {
        p_id: claims[0].id,
        p_company: A,
        p_token: USER,
      })).data,
    ).toBe(true);
  });
  it("retains the explicit purge policy after a company is deleted", async () => {
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Private",
    });
    await ctx.db.query(
      "UPDATE company_openwa_messages SET created_at=now()-interval '90 days'",
    );
    await ctx.db.query("UPDATE company_openwa_access SET retention_days=30");
    await ctx.db.query("DELETE FROM companies WHERE id=$1", [A]);
    expect((await maintainCompanyOpenWa(ctx.admin, remote)).purged).toBe(1);
  });
  it("uses the authenticated record reader for recipient and history authorization", async () => {
    await ctx.db.exec(
      "ALTER TABLE profiles ADD COLUMN phone text;ALTER TABLE profiles ADD COLUMN marketing_contact_id uuid",
    );
    await ctx.db.query(
      "INSERT INTO profiles(id,company_id,phone) VALUES($1,$2,$3)",
      [CONTACT, A, "393330000000"],
    );
    const hidden = {
      from: () => ({
        select: () => ({
          eq() {
            return this;
          },
          maybeSingle: async (): Promise<{ data: null; error: null }> => ({ data: null, error: null }),
        }),
      }),
    };
    await expect(
      resolveCompanyWaContext(
        ctx.admin,
        A,
        { type: "customer", id: CONTACT },
        USER,
        async () => {},
        hidden,
      ),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      authorizeCompanyWaContextRecord(
        ctx.admin,
        A,
        { type: "customer", id: CONTACT },
        USER,
        async () => {},
        hidden,
      ),
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("Signed STOP through the real request handlers", () => {
  it("persists a STOP while disabled and rejects subsequent manual sends after reenable", async () => {
    await ctx.db.query("UPDATE company_openwa_access SET enabled=false");
    expect(
      (await hook({
        event: "message.received",
        session: "remote-a",
        data: { id: "stop-1", from: "393339876543@c.us", body: "STOP" },
      })).status,
    ).toBe(200);
    expect(
      (await ctx.db.query(
        "SELECT * FROM company_openwa_suppressions WHERE company_id=$1",
        [A],
      )).rows,
    ).toHaveLength(1);
    await ctx.db.query("UPDATE company_openwa_access SET enabled=true");
    expect(
      (await call("send_text", {
        session_id: SESSION,
        request_id: USER,
        to: "393339876543",
        text: "Blocked",
      })).status,
    ).toBe(403);
    expect(
      remote.mock.calls.filter(([path]) =>
        /send-(text|image|document)$/.test(path)
      ),
    ).toHaveLength(0);
  });
  it("uses a late positive delivery receipt to settle an unknown job without another send", async () => {
    await call("send_text", {
      session_id: SESSION,
      request_id: USER,
      to: "393339876543",
      text: "Once",
    });
    await ctx.db.query(
      "INSERT INTO company_openwa_jobs(id,company_id,session_id,contact_id,recipient_phone,actor_id,source_key,fingerprint,purpose,body,status) VALUES($1,$2,$3,$4,'393339876543',$1,'late','fp','transactional','Once','unknown')",
      [USER, A, SESSION, CONTACT],
    );
    await hook({
      event: "message.ack",
      session: "remote-a",
      data: { messageId: "msg-1", status: "delivered" },
    });
    expect(
      (await ctx.db.query<any>("SELECT status FROM company_openwa_jobs"))
        .rows[0].status,
    ).toBe("sent");
    expect(remote.mock.calls.filter(([p]) => p.endsWith("send-text")))
      .toHaveLength(1);
  });
});

describe("Retention settings through the actual administrative endpoint", () => {
  it("accepts explicit null from the UI to disable retention while omitted fields preserve policy", async () => {
    await ctx.db.query("UPDATE company_openwa_access SET retention_days=30");
    const base = { enabled: true, suspended: false, max_sessions: 1 };
    expect((await call("admin_access", base)).status).toBe(200);
    expect(
      (await ctx.db.query<any>(
        "SELECT retention_days FROM company_openwa_access",
      )).rows[0].retention_days,
    ).toBe(30);
    expect(
      (await call("admin_access", { ...base, retention_days: null })).status,
    ).toBe(200);
    expect(
      (await ctx.db.query<any>(
        "SELECT retention_days FROM company_openwa_access",
      )).rows[0].retention_days,
    ).toBeNull();
    const audits = (await ctx.db.query<any>(
      "SELECT details FROM company_openwa_audit WHERE action='access_changed' ORDER BY created_at DESC",
    )).rows;
    expect(audits[0].details.retention_days).toBeNull();
  });
});

describe("Generated document recipient snapshot", () => {
  it("rejects a stale generated PDF recipient before contacting the provider", async () => {
    await ctx.db.exec(
      "CREATE TABLE quotes(id uuid,company_id uuid,contact_id uuid,client_phone text)",
    );
    await ctx.db.query("INSERT INTO quotes VALUES($1,$2,NULL,'393330000002')", [
      CONTACT,
      A,
    ]);
    const response = await call("send_context", {
      session_id: SESSION,
      request_id: USER,
      context: { type: "quote", id: CONTACT },
      expected_recipient_phone: "393330000001",
      media_type: "application/pdf",
      media_base64: btoa("%PDF-1.7 old recipient"),
    });
    expect(response.status).toBe(409);
    expect(remote).not.toHaveBeenCalled();
    expect((await ctx.db.query("SELECT * FROM company_openwa_messages")).rows)
      .toHaveLength(0);
  });
  it("keeps the authoritative customer number instead of replacing it with a differently linked CRM phone", async () => {
    await ctx.db.exec(
      "ALTER TABLE profiles ADD COLUMN phone text;ALTER TABLE profiles ADD COLUMN marketing_contact_id uuid",
    );
    await ctx.db.query(
      "INSERT INTO marketing_contacts(id,company_id,phone) VALUES($1,$2,'393330000002')",
      [USER, A],
    );
    await ctx.db.query(
      "INSERT INTO profiles(id,company_id,phone,marketing_contact_id) VALUES($1,$2,'393330000001',$3)",
      [CONTACT, A, USER],
    );
    const response = await call("send_context", {
      session_id: SESSION,
      request_id: USER,
      context: { type: "customer", id: CONTACT },
      expected_recipient_phone: "393330000001",
      text: "Per il cliente",
    });
    expect(response.status).toBe(200);
    expect(
      JSON.parse(
        remote.mock.calls.find(([p]) => p.endsWith("send-text"))![1]
          .body as string,
      ).chatId,
    ).toBe("393330000001@c.us");
  });
});
