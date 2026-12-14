// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { A, B, makeDb, USER } from "../helpers/companyOpenWaDb";
import {
  cancelCompanyOpenWaJob,
  companyOpenWaWindowOpen,
  dispatchCompanyOpenWaQueue,
  enqueueCompanyOpenWa,
} from "../../../supabase/functions/_shared/companyOpenWaQueue";
import { validUuid } from "../../../supabase/functions/_shared/companyOpenWaPolicy";
const SESSION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  CONTACT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
let ctx: Awaited<ReturnType<typeof makeDb>>, admin: any;
const input = (patch: any = {}) => ({
  companyId: A,
  sessionId: SESSION,
  contactId: CONTACT,
  actorId: USER,
  sourceKey: "automation:step:1",
  text: "Promemoria",
  purpose: "marketing" as const,
  ...patch,
});
const clock = () => new Date("2026-12-01T10:00:00Z");
beforeEach(async () => {
  ctx = await makeDb();
  const hasQueue = (await ctx.db.query<any>(
    "SELECT to_regclass('public.company_openwa_jobs') IS NOT NULL AS ready",
  )).rows[0].ready;
  if (!hasQueue) {
    await ctx.db.exec(
      readFileSync(
        "supabase/migrations/20261201172931_company_openwa_automation_queue.sql",
        "utf8",
      ),
    );
  }
  const hasSuppression = (await ctx.db.query<any>(
    "SELECT to_regclass('public.company_openwa_suppressions') IS NOT NULL AS ready",
  )).rows[0].ready;
  if (!hasSuppression) {
    await ctx.db.exec(
      readFileSync(
        "supabase/migrations/20261201172933_company_openwa_suppression.sql",
        "utf8",
      ),
    );
  }
  await ctx.db.exec(
    "ALTER TABLE marketing_contacts ADD COLUMN IF NOT EXISTS marketing_consent boolean DEFAULT false",
  );
  await ctx.db.exec(
    "CREATE TABLE automation_flows(id uuid,company_id uuid,created_by uuid,status text,deleted_at timestamptz);CREATE TABLE automation_queue(id uuid,company_id uuid,flow_id uuid,status text);CREATE TABLE automation_enrollments(id uuid,company_id uuid,flow_id uuid,status text)",
  );
  await ctx.db.query(
    "INSERT INTO profiles(id,company_id,is_blocked) VALUES($1,$2,false)",
    [USER, A],
  );
  await ctx.db.query("INSERT INTO user_roles VALUES($1,'company_staff')", [
    USER,
  ]);
  await ctx.db.query(
    "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true)",
    [A],
  );
  await ctx.db.query(
    "INSERT INTO company_openwa_sessions(id,company_id,provider_session_id,state,identity_verified,phone) VALUES($1,$2,'company-only','connected',true,'393331234567')",
    [SESSION, A],
  );
  await ctx.db.query(
    "INSERT INTO marketing_contacts(id,company_id,phone,optout_whatsapp,marketing_consent) VALUES($1,$2,'+393330000000',false,true)",
    [CONTACT, A],
  );
  admin = {
    ...ctx.admin,
    rpc: async (name: string, args: any) =>
      name === "has_permission_for_company"
        ? { data: true, error: null as null }
        : ctx.admin.rpc(name, args),
  };
  vi.stubGlobal("Deno", { env: { get: (): string | undefined => undefined } });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await ctx.db.close();
});
async function row() {
  return (await ctx.db.query<any>("SELECT * FROM company_openwa_jobs")).rows[0];
}
describe("Persistent company automation queue", () => {
  it("keeps database UUID identities through authorization and persisted queue records", async () => {
    const actor = "93000000-0000-8000-7000-000000000099";
    await ctx.db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [actor, A]);
    await ctx.db.query("INSERT INTO user_roles VALUES($1,'company_staff')", [actor]);
    const job = await enqueueCompanyOpenWa(admin, input({ actorId: actor }));
    expect(job.status).toBe("queued");
    expect(await row()).toMatchObject({ actor_id: actor, company_id: A });
  });
  it.each([null, {}, 123, "not-a-uuid", "93000000-0000-8000-7000-00000000009g", "93000000-0000-8000-7000-000000000099-extra"])("rejects malformed UUID input %s", (value) => {
    expect(validUuid(value)).toBe(false);
  });
  it("enqueues a provider/session-scoped job and deduplicates an unchanged source key", async () => {
    const first = await enqueueCompanyOpenWa(admin, input()),
      second = await enqueueCompanyOpenWa(admin, input());
    expect(second.id).toBe(first.id);
    expect(second.duplicate).toBe(true);
    expect(await row()).toMatchObject({
      company_id: A,
      session_id: SESSION,
      provider: "openwa",
      status: "queued",
    });
  });
  it("refuses idempotency key reuse with changed content", async () => {
    await enqueueCompanyOpenWa(admin, input());
    await expect(enqueueCompanyOpenWa(admin, input({ text: "Different" })))
      .rejects.toThrow("idempotency_conflict");
  });
  it("enforces explicit consent for marketing and always honors WhatsApp opt-out", async () => {
    await ctx.db.query("UPDATE marketing_contacts SET marketing_consent=false");
    await expect(enqueueCompanyOpenWa(admin, input())).rejects.toThrow(
      "marketing_consent_required",
    );
    await expect(
      enqueueCompanyOpenWa(admin, input({ purpose: "transactional" })),
    ).resolves.toMatchObject({ status: "queued" });
    await ctx.db.query("UPDATE marketing_contacts SET optout_whatsapp=true");
    await expect(
      enqueueCompanyOpenWa(
        admin,
        input({ sourceKey: "other", purpose: "transactional" }),
      ),
    ).rejects.toThrow("contact_unavailable");
  });
  it("does not trust a foreign-company contact or session", async () => {
    await ctx.db.query("UPDATE marketing_contacts SET company_id=$1", [B]);
    await expect(enqueueCompanyOpenWa(admin, input())).rejects.toThrow(
      "contact_unavailable",
    );
    await ctx.db.query("UPDATE marketing_contacts SET company_id=$1", [A]);
    await expect(enqueueCompanyOpenWa(admin, input({ sessionId: B }))).rejects
      .toThrow("session_unavailable");
  });
  it("denies enqueue when author lost required permission", async () => {
    admin.rpc = async (name: string, args: any) =>
      name === "has_permission_for_company"
        ? { data: false, error: null as null }
        : ctx.admin.rpc(name, args);
    await expect(enqueueCompanyOpenWa(admin, input())).rejects.toMatchObject({
      status: 403,
    });
  });
  it("claims a job once and rejects completion from a different claim token", async () => {
    await enqueueCompanyOpenWa(admin, input());
    const first = await admin.rpc("company_openwa_claim_jobs", {
      p_token: USER,
      p_limit: 5,
    });
    expect(first.data).toHaveLength(1);
    expect(
      (await admin.rpc("company_openwa_claim_jobs", { p_token: B, p_limit: 5 }))
        .data,
    ).toHaveLength(0);
    expect(
      (await admin.rpc("company_openwa_finish_job", {
        p_id: first.data[0].id,
        p_token: B,
        p_status: "sent",
        p_error: null,
        p_available: null,
        p_restore_attempt: false,
      })).data,
    ).toBe(false);
  });
  it("marks an expired processing job unknown and never reclaims it automatically", async () => {
    await enqueueCompanyOpenWa(admin, input());
    await admin.rpc("company_openwa_claim_jobs", { p_token: USER, p_limit: 5 });
    await ctx.db.exec(
      "UPDATE company_openwa_jobs SET claimed_until=now()-interval '1 second'",
    );
    expect(
      (await admin.rpc("company_openwa_claim_jobs", { p_token: B, p_limit: 5 }))
        .data,
    ).toHaveLength(0);
    expect((await row()).status).toBe("unknown");
  });
  it("does not let authenticated or anonymous callers access queue tables or claim RPC", async () => {
    for (const role of ["authenticated", "anon"]) {
      await ctx.db.exec(`SET ROLE ${role}`);
      await expect(ctx.db.query("SELECT * FROM company_openwa_jobs")).rejects
        .toThrow("permission denied");
      await expect(
        ctx.db.query("SELECT company_openwa_claim_jobs($1,1)", [USER]),
      ).rejects.toThrow("permission denied");
      await ctx.db.exec("RESET ROLE");
    }
  });
  it("cancels only queued/paused jobs owned by the requested company", async () => {
    const job = await enqueueCompanyOpenWa(admin, input());
    expect(await cancelCompanyOpenWaJob(admin, A, job.id, USER)).toBe(true);
    expect((await row()).status).toBe("cancelled");
  });
});
describe("Worker gates and outcome handling", () => {
  it("dispatches through the stored session and persistent request identity only once", async () => {
    const job = await enqueueCompanyOpenWa(admin, input());
    const send = vi.fn(async (j: any) => {
      expect(j.session_id).toBe(SESSION);
      expect(j.id).toBe(job.id);
      return { status: 200, body: { ok: true } };
    });
    expect((await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).sent)
      .toBe(1);
    await dispatchCompanyOpenWaQueue(admin, { send, now: clock });
    expect(send).toHaveBeenCalledTimes(1);
    expect((await row()).status).toBe("sent");
  });
  it.each(["disabled", "suspended", "disconnected", "unverified"])(
    "pauses without send when the channel is %s",
    async (mode) => {
      await enqueueCompanyOpenWa(admin, input());
      if (mode === "disabled") {
        await ctx.db.exec(
          "UPDATE company_openwa_access SET enabled=false",
        );
      }
      if (mode === "suspended") {
        await ctx.db.exec(
          "UPDATE company_openwa_access SET suspended=true",
        );
      }
      if (mode === "disconnected") {
        await ctx.db.exec(
          "UPDATE company_openwa_sessions SET state='disconnected'",
        );
      }
      if (mode === "unverified") {
        await ctx.db.exec(
          "UPDATE company_openwa_sessions SET identity_verified=false",
        );
      }
      const send = vi.fn();
      expect(
        (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).paused,
      ).toBe(1);
      expect(send).not.toHaveBeenCalled();
      expect((await row()).attempts).toBe(0);
    },
  );
  it("cancels instead of silently changing the recipient number after enqueue", async () => {
    await enqueueCompanyOpenWa(admin, input());
    await ctx.db.exec("UPDATE marketing_contacts SET phone='+393339999999'");
    const send = vi.fn();
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).cancelled,
    ).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });
  it("cancels when consent is revoked after enqueue", async () => {
    await enqueueCompanyOpenWa(admin, input());
    await ctx.db.exec("UPDATE marketing_contacts SET marketing_consent=false");
    const send = vi.fn();
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).cancelled,
    ).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });
  it("does not dispatch outside the configured timezone window", async () => {
    await enqueueCompanyOpenWa(
      admin,
      input({ windowStart: "08:00", windowEnd: "09:00" }),
    );
    const send = vi.fn();
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).paused,
    ).toBe(1);
    expect(send).not.toHaveBeenCalled();
    expect(
      companyOpenWaWindowOpen({
        window_start: "22:00:00",
        window_end: "06:00:00",
        timezone: "UTC",
      }, new Date("2026-12-01T23:00:00Z")),
    ).toBe(true);
  });
  it("does not send for an unpublished flow or paused enrollment", async () => {
    await ctx.db.query(
      "INSERT INTO automation_flows VALUES($1,$2,$3,'draft',NULL)",
      [B, A, USER],
    );
    await enqueueCompanyOpenWa(admin, input({ flowId: B }));
    const send = vi.fn();
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).paused,
    ).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });
  it("cancels when its source automation step is cancelled after enqueue", async () => {
    await ctx.db.query(
      "INSERT INTO automation_flows VALUES($1,$2,$3,'published',NULL)",
      [B, A, USER],
    );
    await ctx.db.query(
      "INSERT INTO automation_queue VALUES($1,$2,$3,'cancelled')",
      [USER, A, B],
    );
    await enqueueCompanyOpenWa(
      admin,
      input({ flowId: B, sourceQueueId: USER }),
    );
    const send = vi.fn();
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).cancelled,
    ).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });
  it("keeps an ambiguous persisted sending row unknown and never retries it", async () => {
    const job = await enqueueCompanyOpenWa(admin, input());
    const send = vi.fn(async () => {
      await ctx.db.query(
        "INSERT INTO company_openwa_messages(company_id,session_id,request_id,chat_id,direction,status) VALUES($1,$2,$3,'393330000000@c.us','outbound','unknown')",
        [A, SESSION, job.id],
      );
      return { status: 502, body: { error: "Esito incerto" } };
    });
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).unknown,
    ).toBe(1);
    await dispatchCompanyOpenWaQueue(admin, { send, now: clock });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("retries a confirmed pre-send service outage within the attempt bound", async () => {
    await enqueueCompanyOpenWa(admin, input());
    const send = vi.fn(async () => ({
      status: 503,
      body: { error: "preflight failed" },
    }));
    for (let i = 0; i < 3; i++) {
      await ctx.db.exec("UPDATE company_openwa_jobs SET available_at=now()");
      await dispatchCompanyOpenWaQueue(admin, { send, now: clock });
    }
    expect(send).toHaveBeenCalledTimes(3);
    expect((await row()).status).toBe("failed");
  });
  it("pauses if the company is suspended between eligibility check and the core send guard", async () => {
    await enqueueCompanyOpenWa(admin, input());
    const send = vi.fn(async () => {
      await ctx.db.exec("UPDATE company_openwa_access SET suspended=true");
      return { status: 403, body: { error: "Canale sospeso" } };
    });
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).paused,
    ).toBe(1);
    expect((await row()).attempts).toBe(0);
  });
  it("pauses a rate-limited pre-send outcome without consuming an attempt", async () => {
    await enqueueCompanyOpenWa(admin, input());
    const send = vi.fn(async () => ({
      status: 429,
      body: { error: "rate limit" },
    }));
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).paused,
    ).toBe(1);
    expect((await row()).attempts).toBe(0);
  });
  it("cancels when the author is blocked after enqueue", async () => {
    await enqueueCompanyOpenWa(admin, input());
    await ctx.db.exec("UPDATE profiles SET is_blocked=true");
    const send = vi.fn();
    expect(
      (await dispatchCompanyOpenWaQueue(admin, { send, now: clock })).cancelled,
    ).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });
});

it("schedules atomically for the visible thread, rejecting a changed number and duplicate requests",async()=>{
  const chat="393330000000@c.us";
  const scheduled={at:new Date(Date.now()+3600000).toISOString(),chat};
  await expect(enqueueCompanyOpenWa(admin,input({scheduled}))).rejects.toThrow();
  await ctx.db.query("insert into company_openwa_messages(company_id,session_id,contact_id,chat_id,direction,status) values($1,$2,$3,$4,'inbound','received')",[A,SESSION,CONTACT,chat]);
  await ctx.db.query("update marketing_contacts set phone='393330000001' where id=$1",[CONTACT]);
  await expect(enqueueCompanyOpenWa(admin,input({scheduled}))).rejects.toThrow();
  expect(await row()).toBeUndefined();
  await ctx.db.query("update marketing_contacts set phone='393330000000' where id=$1",[CONTACT]);
  const first=await enqueueCompanyOpenWa(admin,input({scheduled}));
  expect(new Date((await row()).available_at).toISOString()).toBe(scheduled.at);
  expect(await enqueueCompanyOpenWa(admin,input({scheduled}))).toMatchObject({id:first.id,duplicate:true});
  await expect(enqueueCompanyOpenWa(admin,input({scheduled:{...scheduled,at:"2020-01-01"}}))).rejects.toThrow();
  expect((await ctx.db.query("select id from company_openwa_jobs")).rows).toHaveLength(1);
});
