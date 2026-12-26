// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { A, B, makeDb, USER } from "../helpers/companyOpenWaDb";
import { createCompanyOpenWaHandler, type CompanyOpenWaDeps } from "../../../supabase/functions/_shared/companyOpenWaHandler";
import { recordCompanyOpenWaStop } from "../../../supabase/functions/_shared/companyOpenWaSuppression";
const SESSION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  CONTACT = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  PHONE = "393339876543";
let ctx: Awaited<ReturnType<typeof makeDb>>,
  handler: ReturnType<typeof createCompanyOpenWaHandler>,
  superAdmin: Mock<CompanyOpenWaDeps["superAdmin"]>;
const call = (action: string, extra: any = {}) =>
  handler(
    new Request("https://test", {
      method: "POST",
      body: JSON.stringify({ action, company_id: A, ...extra }),
    }),
  );
const stop = () =>
  recordCompanyOpenWaStop(ctx.admin, {
    companyId: A,
    sessionId: SESSION,
    phone: PHONE,
    text: "STOP",
  });
async function version() {
  return (await ctx.db.query<any>(
    "SELECT version FROM company_openwa_suppressions WHERE company_id=$1",
    [A],
  )).rows[0].version;
}
const release = (v: number, patch: any = {}) =>
  call("admin_release_suppression", {
    phone: PHONE,
    version: v,
    confirmed: true,
    reference: "Richiesta cliente del 01/12/2026, ticket 42",
    ...patch,
  });
beforeEach(async () => {
  ctx = await makeDb();
  await ctx.db.query("INSERT INTO profiles(id,company_id)VALUES($1,$2)",[USER,A]);
  await ctx.db.exec(
    "ALTER TABLE marketing_contacts ADD COLUMN marketing_consent boolean DEFAULT false",
  );
  await ctx.db.query(
    "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true)",
    [A],
  );
  await ctx.db.query(
    "INSERT INTO company_openwa_sessions(id,company_id,provider_session_id,state,identity_verified) VALUES($1,$2,'test-a','connected',true)",
    [SESSION, A],
  );
  await ctx.db.query(
    "INSERT INTO marketing_contacts(id,company_id,phone) VALUES($1,$2,$3)",
    [CONTACT, A, PHONE],
  );
  superAdmin = vi.fn<CompanyOpenWaDeps["superAdmin"]>(async () => {});
  handler = createCompanyOpenWaHandler({
    authenticate: async () => ({ admin: ctx.admin, userId: USER }),
    superAdmin,
    authorize: async () => {},
    remote: async () => {
      throw Error("No provider call expected");
    },
    webhook: async () => ({ url: "https://test", secret: "test" }),
  });
});
afterEach(async () => {
  await ctx.db.close();
});
describe("Explicit Super Admin release of a WhatsApp opposition", () => {
  it("clears the registry and canonical flags atomically, records evidence and never grants marketing consent", async () => {
    await stop();
    expect((await release(await version())).status).toBe(200);
    expect(
      (await ctx.db.query("SELECT * FROM company_openwa_suppressions")).rows,
    ).toHaveLength(0);
    const contact =
      (await ctx.db.query<any>("SELECT * FROM marketing_contacts")).rows[0];
    expect(contact.optout_whatsapp).toBe(false);
    expect(contact.marketing_consent).toBe(false);
    expect(
      (await ctx.db.query<any>(
        "SELECT * FROM company_openwa_audit WHERE action='suppression_released'",
      )).rows[0],
    ).toMatchObject({
      actor_id: USER,
      company_id: A,
      details: { reference: "Richiesta cliente del 01/12/2026, ticket 42" },
    });
  });
  it("rejects stale confirmation after a repeated STOP", async () => {
    await stop();
    const old = await version();
    await stop();
    expect((await release(old)).status).toBe(409);
    expect(await version()).toBeGreaterThan(old);
  });
  it("rejects stale confirmation across release and a new STOP instead of resetting version", async () => {
    await stop();
    const old = await version();
    expect((await release(old)).status).toBe(200);
    await stop();
    expect((await release(old)).status).toBe(409);
    expect(await version()).toBeGreaterThan(old);
  });
  it("does not clear another company opposition", async () => {
    await stop();
    expect((await release(await version(), { company_id: B })).status).toBe(
      409,
    );
    expect(
      (await ctx.db.query("SELECT * FROM company_openwa_suppressions")).rows,
    ).toHaveLength(1);
  });
  it("requires fresh Super Admin authorization on both list and release", async () => {
    await stop();
    superAdmin.mockImplementation(async () => {
      throw new Response(null, { status: 403 });
    });
    expect((await call("admin_list_suppressions")).status).toBe(403);
    expect((await release(await version())).status).toBe(403);
  });
  it.each([{ confirmed: false }, { reference: "" }, { version: 0 }])(
    "requires documented confirmation %j",
    async (patch) => {
      await stop();
      expect((await release(await version(), patch)).status).toBe(400);
      expect(
        (await ctx.db.query("SELECT * FROM company_openwa_suppressions")).rows,
      ).toHaveLength(1);
    },
  );
  it("keeps previously cancelled jobs cancelled", async () => {
    await ctx.db.query(
      "INSERT INTO company_openwa_jobs(company_id,session_id,contact_id,recipient_phone,actor_id,source_key,fingerprint,purpose,body) VALUES($1,$2,$3,$4,$5,'pending','fp','transactional','Test')",
      [A, SESSION, CONTACT, PHONE, USER],
    );
    await stop();
    await release(await version());
    expect(
      (await ctx.db.query<any>("SELECT status FROM company_openwa_jobs"))
        .rows[0].status,
    ).toBe("cancelled");
  });
  it("does not expose the privileged SQL operation to browser database roles", async () => {
    const r = await ctx.db.query<any>(
      "SELECT has_function_privilege('authenticated','public.company_openwa_release_suppression(uuid,text,bigint,uuid,text)','EXECUTE') AS allowed",
    );
    expect(r.rows[0].allowed).toBe(false);
  });
  it("allows authorized historical views after disabling an existing integration", async () => {
    await ctx.db.query("UPDATE company_openwa_access SET enabled=false");
    expect(await (await call("status")).json()).toMatchObject({
      enabled: false,
      history_allowed: true,
      sessions: [],
    });
  });
});
