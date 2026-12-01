// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { A, B, makeDb, USER } from "../helpers/companyOpenWaDb";
import {
  companyOpenWaStopReason,
  isCompanyOpenWaSuppressed,
  recordCompanyOpenWaStop,
} from "../../../supabase/functions/_shared/companyOpenWaSuppression";
import {
  dispatchCompanyOpenWaQueue,
  enqueueCompanyOpenWa,
} from "../../../supabase/functions/_shared/companyOpenWaQueue";
const SESSION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  CONTACT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  PHONE = "393330000000";
let ctx: Awaited<ReturnType<typeof makeDb>>, admin: any;
beforeEach(async () => {
  ctx = await makeDb();
  for (
    const [table, file] of [[
      "company_openwa_jobs",
      "20261201172931_company_openwa_automation_queue.sql",
    ], [
      "company_openwa_suppressions",
      "20261201172933_company_openwa_suppression.sql",
    ]]
  ) {
    const has =
      (await ctx.db.query<any>("SELECT to_regclass($1) IS NOT NULL AS ready", [
        `public.${table}`,
      ])).rows[0].ready;
    if (!has) {
      await ctx.db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
    }
  }
  await ctx.db.exec(
    "ALTER TABLE marketing_contacts ADD COLUMN IF NOT EXISTS marketing_consent boolean DEFAULT false",
  );
  await ctx.db.query(
    "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true),($2,true)",
    [A, B],
  );
  await ctx.db.query(
    "INSERT INTO company_openwa_sessions(id,company_id,state,identity_verified,phone) VALUES($1,$2,'connected',true,'393331234567'),($3,$4,'connected',true,'393338765432')",
    [SESSION, A, OTHER, B],
  );
  await ctx.db.query(
    "INSERT INTO profiles(id,company_id,is_blocked) VALUES($1,$2,false)",
    [USER, A],
  );
  await ctx.db.query("INSERT INTO user_roles VALUES($1,'company_staff')", [
    USER,
  ]);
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
const stop = (text: any = "STOP", patch: any = {}) =>
  recordCompanyOpenWaStop(admin, {
    companyId: A,
    sessionId: SESSION,
    phone: PHONE,
    text,
    providerMsgId: "signed-event",
    ...patch,
  });
describe("Normalized STOP commands", () => {
  it.each([
    "stop",
    " STOP! ",
    "✋ＳＴＯＰ✋",
    "unsubscribe.",
    "«disiscrivimi»",
    "BASTA",
    "\nStop\n",
    "S\u200bTOP",
  ])("recognizes the whole-message command %s", (text) => {
    expect(companyOpenWaStopReason(text)).not.toBeNull();
  });
  it.each([
    "non voglio dire stop",
    "STOP grazie",
    "START",
    "Il treno fa una stop",
    null,
    `STOP ${"x".repeat(121)}`,
  ])("does not infer an opt-out from arbitrary text", (text) => {
    expect(companyOpenWaStopReason(text)).toBeNull();
  });
});
describe("Persistent, tenant-scoped suppression", () => {
  it("persists STOP without any CRM contact and blocks only the owning company", async () => {
    expect(await stop()).toBe(true);
    expect(await isCompanyOpenWaSuppressed(admin, A, "+39 (333) 000 0000"))
      .toBe(true);
    expect(await isCompanyOpenWaSuppressed(admin, B, PHONE)).toBe(false);
    expect((await ctx.db.query("SELECT * FROM marketing_contacts")).rows)
      .toHaveLength(0);
  });
  it("updates all canonical matching company contacts without touching other companies", async () => {
    await ctx.db.query(
      "INSERT INTO marketing_contacts(id,company_id,phone,optout_whatsapp) VALUES($1,$2,$3,false),($4,$5,$6,false)",
      [CONTACT, A, "+39 (333) 000 0000", OTHER, B, PHONE],
    );
    await stop("BASTA");
    const rows = (await ctx.db.query<any>(
      "SELECT id,optout_whatsapp FROM marketing_contacts ORDER BY company_id",
    )).rows;
    expect(rows[0].optout_whatsapp).toBe(true);
    expect(rows[1].optout_whatsapp).toBe(false);
  });
  it("keeps the original suppression time across replay and does not restore via START", async () => {
    await stop();
    await ctx.db.exec(
      "UPDATE company_openwa_suppressions SET suppressed_at='2026-01-01T00:00:00Z'",
    );
    await stop("STOP!");
    expect(await stop("START")).toBe(false);
    expect(await isCompanyOpenWaSuppressed(admin, A, PHONE)).toBe(true);
    expect(
      new Date(
        (await ctx.db.query<any>(
          "SELECT suppressed_at FROM company_openwa_suppressions",
        )).rows[0].suppressed_at,
      ).toISOString(),
    ).toContain("2026-01-01");
  });
  it("does not guess a phone from an unresolved LID", async () => {
    expect(await stop("STOP", { phone: "194360188621035@lid" })).toBe(false);
    expect(
      (await ctx.db.query("SELECT * FROM company_openwa_suppressions")).rows,
    ).toHaveLength(0);
  });
  it("rejects a foreign company/session pair", async () => {
    await expect(stop("STOP", { companyId: B })).rejects.toThrow(
      "Opposizione non registrata",
    );
  });
  it("does not let anon/authenticated read suppressions or invoke privileged RPCs", async () => {
    for (const role of ["anon", "authenticated"]) {
      await ctx.db.exec(`SET ROLE ${role}`);
      await expect(ctx.db.query("SELECT * FROM company_openwa_suppressions"))
        .rejects.toThrow("permission denied");
      await expect(
        ctx.db.query("SELECT company_openwa_is_suppressed($1,$2)", [A, PHONE]),
      ).rejects.toThrow("permission denied");
      await ctx.db.exec("RESET ROLE");
    }
  });
  it("fails closed when suppression lookup is unavailable", async () => {
    const broken = {
      ...admin,
      rpc: async () => ({ data: null as null, error: { code: "08006" } }),
    };
    await expect(isCompanyOpenWaSuppressed(broken, A, PHONE)).rejects.toThrow(
      "non disponibile",
    );
  });
  it("atomically cancels pending jobs while preserving in-flight requests", async () => {
    await ctx.db.query(
      "INSERT INTO marketing_contacts(id,company_id,phone,optout_whatsapp,marketing_consent) VALUES($1,$2,$3,false,true)",
      [CONTACT, A, PHONE],
    );
    const one = await enqueueCompanyOpenWa(admin, {
      companyId: A,
      sessionId: SESSION,
      contactId: CONTACT,
      actorId: USER,
      sourceKey: "one",
      text: "Hi",
      purpose: "marketing",
    });
    const two = await enqueueCompanyOpenWa(admin, {
      companyId: A,
      sessionId: SESSION,
      contactId: CONTACT,
      actorId: USER,
      sourceKey: "two",
      text: "Hi",
      purpose: "marketing",
    });
    await ctx.db.query(
      "UPDATE company_openwa_jobs SET status='processing',claim_token=$1,claimed_until=now()+interval '1 minute' WHERE id=$2",
      [USER, two.id],
    );
    await stop();
    const rows = (await ctx.db.query<any>(
      "SELECT id,status FROM company_openwa_jobs ORDER BY source_key",
    )).rows;
    expect(rows).toEqual([{ id: one.id, status: "cancelled" }, {
      id: two.id,
      status: "processing",
    }]);
  });
  it("refuses a newly created contact if its phone was already suppressed before CRM creation", async () => {
    await stop();
    await ctx.db.query(
      "INSERT INTO marketing_contacts(id,company_id,phone,optout_whatsapp,marketing_consent) VALUES($1,$2,$3,false,true)",
      [CONTACT, A, PHONE],
    );
    await expect(
      enqueueCompanyOpenWa(admin, {
        companyId: A,
        sessionId: SESSION,
        contactId: CONTACT,
        actorId: USER,
        sourceKey: "new-contact",
        text: "Hi",
        purpose: "marketing",
      }),
    ).rejects.toThrow("non ricevere");
  });
  it("SQL enqueue independently enforces the suppression registry when JS is bypassed", async () => {
    await stop();
    await ctx.db.query(
      "INSERT INTO marketing_contacts(id,company_id,phone,optout_whatsapp,marketing_consent) VALUES($1,$2,$3,false,true)",
      [CONTACT, A, PHONE],
    );
    const r = await admin.rpc("company_openwa_enqueue_job", {
      p_company: A,
      p_session: SESSION,
      p_contact: CONTACT,
      p_actor: USER,
      p_source: "sql-only",
      p_fingerprint: "fingerprint",
      p_purpose: "marketing",
      p_body: "Hi",
      p_start: "08:00",
      p_end: "20:00",
      p_timezone: "Europe/Rome",
      p_flow: null,
      p_enrollment: null,
      p_queue: null,
    });
    expect(r.error?.message).toContain("recipient_suppressed");
  });
  it("worker honors the independent suppression registry even if a contact flag is absent", async () => {
    await ctx.db.query(
      "INSERT INTO marketing_contacts(id,company_id,phone,optout_whatsapp,marketing_consent) VALUES($1,$2,$3,false,true)",
      [CONTACT, A, PHONE],
    );
    await enqueueCompanyOpenWa(admin, {
      companyId: A,
      sessionId: SESSION,
      contactId: CONTACT,
      actorId: USER,
      sourceKey: "one",
      text: "Hi",
      purpose: "marketing",
    });
    await ctx.db.query(
      "INSERT INTO company_openwa_suppressions(company_id,recipient_phone,reason,source_session_id) VALUES($1,$2,'STOP',$3)",
      [A, PHONE, SESSION],
    );
    const send = vi.fn();
    expect(
      (await dispatchCompanyOpenWaQueue(admin, {
        send,
        now: () => new Date("2026-12-01T10:00:00Z"),
      })).cancelled,
    ).toBe(1);
    expect(send).not.toHaveBeenCalled();
  });
});
