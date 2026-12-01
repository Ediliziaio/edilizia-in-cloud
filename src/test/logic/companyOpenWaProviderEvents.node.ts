// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { randomUUID } from "node:crypto";
import { openLocalDatabase } from "../../../dev/company-openwa-local/database";

const A = "3f52a5ed-0b4f-4f8f-8b92-a13f3361e474";
const B = "d2000000-0000-4000-a000-000000000002";
const CA = "aaaaaaaa-1111-4111-8111-111111111111", CB = "bbbbbbbb-1111-4111-8111-111111111111";
const SA = "aaaaaaaa-2222-4222-8222-222222222222", SB = "bbbbbbbb-2222-4222-8222-222222222222";
const NA = "aaaaaaaa-3333-4333-8333-333333333333", NB = "bbbbbbbb-3333-4333-8333-333333333333";
const PHONE = "393338765432";
let local: Awaited<ReturnType<typeof openLocalDatabase>>, directory: string;
interface ProviderEventRow { id: string; company_id: string; entity_id: string; trigger_event: string; created_at: Date | string; payload: Record<string, unknown> }
const events = async () => (await local.db.query<ProviderEventRow>("SELECT * FROM automation_trigger_events ORDER BY trigger_event,company_id")).rows;
async function locale(patch: Record<string, unknown> = {}) {
  const row = { id: randomUUID(), company_id: A, session_id: SA, contact_id: CA, provider_msg_id: randomUUID(), chat_id: `${PHONE}@c.us`, direction: "inbound", body: "Testo locale", status: "received", ...patch };
  const result = await local.admin.from("company_openwa_messages").insert(row);
  if (result.error) throw new Error(result.error.message);
  return row.id;
}
async function meta(patch: Record<string, unknown> = {}) {
  const row = { id: randomUUID(), company_id: A, contact_id: CA, wa_number_id: NA, session_id: null as string | null, wa_message_id: randomUUID(), direction: "inbound", from_phone: PHONE, to_phone: "393330000001", content_text: "Testo Meta", message_type: "text", delivery_status: "received", ...patch };
  const entries = Object.entries(row);
  await local.db.query(`INSERT INTO whatsapp_messages(${entries.map(([key]) => `"${key}"`).join(",")}) VALUES(${entries.map((_, i) => `$${i + 1}`).join(",")})`, entries.map(([, value]) => value));
  return row.id;
}
beforeAll(async () => {
  const scratch = resolve("work/next-review/provider-events"); await mkdir(scratch, { recursive: true });
  directory = await mkdtemp(join(scratch, "db-"));
  local = await openLocalDatabase(join(directory, "postgres"));
  await local.db.query("INSERT INTO marketing_contacts(id,company_id,phone) VALUES($1,$2,$3),($4,$5,$6)", [CA, A, PHONE, CB, B, "393338765433"]);
  await local.db.query("INSERT INTO company_openwa_sessions(id,company_id,provider_session_id,state,identity_verified,phone) VALUES($1,$2,'test-a','connected',true,'393330000001'),($3,$4,'test-b','connected',true,'393330000002')", [SA, A, SB, B]);
  // Bootstrap has no Meta table. Start with the historical schema before late CRM/receipt columns.
  await local.db.exec(`
    CREATE TABLE ai_whatsapp_numbers(id uuid PRIMARY KEY,company_id uuid NOT NULL REFERENCES companies(id),stato text DEFAULT 'active',numero text);
    CREATE TABLE whatsapp_sessions(id uuid PRIMARY KEY,company_id uuid NOT NULL REFERENCES companies(id));
    CREATE TABLE whatsapp_messages(id uuid PRIMARY KEY,company_id uuid NOT NULL REFERENCES companies(id),wa_number_id uuid REFERENCES ai_whatsapp_numbers(id),session_id uuid REFERENCES whatsapp_sessions(id),wa_message_id text NOT NULL UNIQUE,direction text NOT NULL,from_phone text NOT NULL,to_phone text NOT NULL,content_text text,message_type text NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
  `);
  await local.db.query("INSERT INTO ai_whatsapp_numbers(id,company_id,numero) VALUES($1,$2,'393339900001'),($3,$4,'393339900002')", [NA, A, NB, B]);
  await local.db.query("INSERT INTO whatsapp_sessions VALUES($1,$2),($3,$4)", [SA, A, SB, B]);
  await local.db.exec(`
    CREATE TABLE flow_execution_runs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,enrollment_id uuid,trigger_data jsonb,started_at timestamptz DEFAULT now());
    CREATE TABLE automation_queue(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,enrollment_id uuid,context_json jsonb,status text DEFAULT 'pending');
    CREATE TABLE automation_execution_log(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,enrollment_id uuid,input_json jsonb,output_json jsonb);
  `);
  const sql = await readFile("supabase/migrations/20261201204756_company_whatsapp_provider_automation_events.sql", "utf8");
  const historicalColumns = () => local.db.query<{column_name:string}>("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='whatsapp_messages' AND column_name IN('contact_id','delivery_status') ORDER BY column_name");
  expect((await historicalColumns()).rows).toHaveLength(0);
  const historicalGuard = sql.match(/ALTER TABLE IF EXISTS public\.whatsapp_messages[\s\S]*?;/)?.[0];
  expect(historicalGuard).toBeTruthy();
  await local.db.exec(historicalGuard!);
  expect((await historicalColumns()).rows.map(row => row.column_name)).toEqual(["contact_id", "delivery_status"]);
  // The same production guard remains harmless when current columns already exist.
  await local.db.exec(historicalGuard!);
  // Execute the production conditional attachment after the fixture's Meta schema exists.
  for (const block of sql.match(/DO \$\$ BEGIN[\s\S]*?END \$\$;/g) ?? []) {
    if (block.includes("ON public.whatsapp_messages")) await local.db.exec(block);
  }
  for (const block of sql.match(/DO \$\$[\s\S]*?END \$\$;/g) ?? []) {
    if (block.includes("company_whatsapp_guard_payload")) await local.db.exec(block);
  }
});
beforeEach(async () => {
  await local.db.exec("DELETE FROM automation_execution_log;DELETE FROM automation_queue;DELETE FROM flow_execution_runs;DELETE FROM automation_trigger_events;DELETE FROM company_whatsapp_automation_event_keys;DELETE FROM company_openwa_messages;DELETE FROM whatsapp_messages;DELETE FROM company_openwa_suppressions;UPDATE marketing_contacts SET optout_whatsapp=false;UPDATE company_openwa_access SET enabled=true,suspended=false;UPDATE companies SET status='active';UPDATE company_openwa_sessions SET identity_verified=true,revoked_at=NULL,revocation_pending=false,state='connected'");
});
afterAll(async () => { if (local) await local.close(); if (directory) await rm(directory, { recursive: true, force: true }); });

describe("Provider-specific automation events: real PostgreSQL triggers", () => {
  it("keeps original source time when yesterday's unmatched Locale and Meta messages are associated today", async () => {
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const localId = await locale({ contact_id: null, created_at: yesterday });
    const metaId = await meta({ contact_id: null, created_at: yesterday });
    expect(await events()).toHaveLength(0);
    await local.db.query("UPDATE company_openwa_messages SET contact_id=$1 WHERE id=$2", [CA, localId]);
    await local.db.query("UPDATE whatsapp_messages SET contact_id=$1 WHERE id=$2", [CA, metaId]);
    const rows = await events(); expect(rows).toHaveLength(2);
    expect(rows.every(row => new Date(row.created_at).toISOString() === yesterday)).toBe(true);
  });
  it("preserves legacy event timestamps when inserting and updating payload", async () => {
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    await local.db.query("INSERT INTO automation_trigger_events(company_id,trigger_event,entity_id,payload,created_at) VALUES($1,'whatsapp_message_received',$2,'{}',$3)", [A, CA, yesterday]);
    await local.db.query("UPDATE automation_trigger_events SET payload='{\"legacy\":true}' WHERE company_id=$1", [A]);
    expect(new Date((await events())[0].created_at).toISOString()).toBe(yesterday);
  });
  it("fails closed for canonical events with absent or mismatched provider, source, tenant or direction", async () => {
    const id = await locale();
    await local.db.query("DELETE FROM automation_trigger_events");
    const attempt = (event: string, payload: Record<string, unknown>) => local.db.query("INSERT INTO automation_trigger_events(company_id,trigger_event,entity_id,payload) VALUES($1,$2,$3,$4)", [A, event, CA, JSON.stringify(payload)]);
    for (const payload of [{}, { provider: "meta", message_id: id }, { provider: "openwa", message_id: randomUUID() }, { provider: "openwa", message_id: "invalid" }]) await attempt("company_whatsapp_locale_message_received", payload);
    await attempt("company_whatsapp_locale_message_sent", { provider: "openwa", message_id: id });
    const foreignId = await locale({ company_id: B, session_id: SB, contact_id: CB });
    await local.db.query("DELETE FROM automation_trigger_events");
    await attempt("company_whatsapp_locale_message_received", { provider: "openwa", message_id: foreignId });
    await attempt("company_whatsapp_meta_message_received", { provider: "meta", message_id: randomUUID() });
    expect(await events()).toHaveLength(0);
  });
  it("keeps Meta and company Locale distinct while preserving legacy rows", async () => {
    await local.db.query("INSERT INTO automation_trigger_events(company_id,trigger_event,entity_id,payload) VALUES($1,'whatsapp_message_received',$2,'{\"legacy\":true}')", [A, CA]);
    const sameId = randomUUID(); await locale({ id: sameId }); await meta({ id: sameId });
    const rows = await events(); expect(rows).toHaveLength(3);
    expect(rows.filter(row => row.trigger_event === "whatsapp_message_received")).toHaveLength(1);
    expect(rows.find(row => row.trigger_event === "company_whatsapp_locale_message_received")).toMatchObject({ company_id: A, entity_id: CA, payload: { provider: "openwa", channel: "company_whatsapp_locale", session_id: SA } });
    expect(rows.find(row => row.trigger_event === "company_whatsapp_meta_message_received")).toMatchObject({ company_id: A, entity_id: CA, payload: { provider: "meta", channel: "whatsapp_meta", session_id: NA } });
    expect((await local.db.query("SELECT * FROM company_whatsapp_automation_event_keys")).rows).toHaveLength(2);
  });
  it("isolates identical provider message IDs in two companies and sessions", async () => {
    await locale({ provider_msg_id: "same-provider-id" });
    await locale({ company_id: B, session_id: SB, contact_id: CB, provider_msg_id: "same-provider-id" });
    const rows = await events(); expect(rows).toHaveLength(2);
    expect(rows.map(row => [row.company_id, row.entity_id, row.payload.session_id])).toEqual([[A, CA, SA], [B, CB, SB]]);
  });
  it("emits outbound Locale sent only once across duplicate status, delivery and read receipts", async () => {
    const id = await locale({ direction: "outbound", status: "sending" }); expect(await events()).toHaveLength(0);
    for (const status of ["sent", "sent", "delivered", "read", "delivered"]) await local.db.query("UPDATE company_openwa_messages SET status=$1 WHERE id=$2", [status, id]);
    const rows = await events(); expect(rows).toHaveLength(1); expect(rows[0].trigger_event).toBe("company_whatsapp_locale_message_sent");
  });
  it("emits outbound Meta sent once and never treats pending/failed as sent", async () => {
    const id = await meta({ direction: "outbound", delivery_status: "pending" }); expect(await events()).toHaveLength(0);
    for (const status of ["failed", "sent", "delivered", "read", "failed"]) await local.db.query("UPDATE whatsapp_messages SET delivery_status=$1 WHERE id=$2", [status, id]);
    expect((await events()).map(row => row.trigger_event)).toEqual(["company_whatsapp_meta_message_sent"]);
  });
  it.each([null, CB])("does not emit for missing or foreign contact %s", async (contact) => {
    await locale({ contact_id: contact }); await meta({ contact_id: contact }); expect(await events()).toHaveLength(0);
  });
  it("emits exactly once when a previously unmatched inbound is associated to an owned contact", async () => {
    const id = await locale({ contact_id: null });
    await local.db.query("UPDATE company_openwa_messages SET contact_id=$1 WHERE id=$2", [CA, id]);
    await local.db.query("UPDATE company_openwa_messages SET contact_id=$1 WHERE id=$2", [CA, id]);
    expect(await events()).toHaveLength(1);
  });
  it.each(["unverified", "revoked", "disabled", "suspended", "inactive"])("does not emit Locale events for %s scope", async (scope) => {
    if (scope === "unverified") await local.db.query("UPDATE company_openwa_sessions SET identity_verified=false WHERE id=$1", [SA]);
    if (scope === "revoked") await local.db.query("UPDATE company_openwa_sessions SET revoked_at=now() WHERE id=$1", [SA]);
    if (scope === "disabled") await local.db.query("UPDATE company_openwa_access SET enabled=false WHERE company_id=$1", [A]);
    if (scope === "suspended") await local.db.query("UPDATE company_openwa_access SET suspended=true WHERE company_id=$1", [A]);
    if (scope === "inactive") await local.db.query("UPDATE companies SET status='suspended' WHERE id=$1", [A]);
    await locale(); expect(await events()).toHaveLength(0);
  });
  it.each([{ wa_number_id: NB }, { wa_number_id: NA, session_id: SB }, { wa_number_id: null, session_id: null }])("rejects foreign or missing Meta sender scope %j", async (scope) => {
    await meta(scope); expect(await events()).toHaveLength(0);
  });
  it("supports an owned legacy Meta session while keeping both number and session ownership enforced", async () => {
    await meta({ wa_number_id: null, session_id: SA });
    const rows = await events(); expect(rows).toHaveLength(1); expect(rows[0].payload.session_id).toBe(SA);
  });
  it.each(["12345@g.us", "12345@lid", "status@broadcast"])("does not emit for non-direct Locale chat %s", async (chat) => {
    await locale({ chat_id: chat }); expect(await events()).toHaveLength(0);
  });
  it("rejects a foreign company Locale session through the composite database constraint", async () => {
    await expect(locale({ session_id: SB })).rejects.toThrow(); expect(await events()).toHaveLength(0);
  });
  it("carries STOP opposition evidence separately for each provider", async () => {
    await local.db.query("INSERT INTO company_openwa_suppressions(company_id,recipient_phone,reason,source_session_id) VALUES($1,$2,'STOP',$3)", [A, PHONE, SA]);
    await local.db.query("UPDATE marketing_contacts SET optout_whatsapp=true WHERE id=$1", [CA]);
    await locale({ body: "STOP" }); await meta({ content_text: "STOP" });
    const rows = await events(); expect(rows).toHaveLength(2); expect(rows.every(row => row.payload.optout === true && row.payload.message === "STOP")).toBe(true);
  });
  it("rolls back message and dedup ledger atomically when event insertion fails", async () => {
    await local.db.exec("CREATE FUNCTION reject_provider_test_event() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'event-store-down';END$$;CREATE TRIGGER reject_provider_test_event BEFORE INSERT ON automation_trigger_events FOR EACH ROW EXECUTE FUNCTION reject_provider_test_event()");
    try { await expect(locale()).rejects.toThrow("event-store-down"); }
    finally { await local.db.exec("DROP TRIGGER reject_provider_test_event ON automation_trigger_events;DROP FUNCTION reject_provider_test_event()"); }
    expect((await local.db.query("SELECT * FROM company_openwa_messages")).rows).toHaveLength(0);
    expect((await local.db.query("SELECT * FROM company_whatsapp_automation_event_keys")).rows).toHaveLength(0);
  });
  it("does not retain message text or phone in provider event copies after explicit retention purge", async () => {
    const id = await locale({ body: "Private retained body", created_at: new Date(Date.now() - 90 * 86400000).toISOString() });
    await meta({ id, content_text: "Independent Meta event" });
    await local.db.query("UPDATE company_openwa_access SET retention_days=30 WHERE company_id=$1", [A]);
    const claimed = await local.admin.rpc("company_openwa_retention_claim", { p_limit: 50 });
    expect(claimed.error).toBeNull(); expect(Array.isArray(claimed.data) && claimed.data.length).toBe(1);
    const token = randomUUID();
    expect((await local.admin.rpc("company_openwa_retention_acquire", { p_company: A, p_token: token })).data).toBe(true);
    try { expect((await local.admin.rpc("company_openwa_retention_finish", { p_id: id, p_company: A, p_token: token })).data).toBe(true); }
    finally { await local.admin.rpc("company_openwa_retention_release", { p_company: A, p_token: token }); }
    expect((await local.db.query("SELECT id FROM company_openwa_messages WHERE id=$1", [id])).rows).toHaveLength(0);
    const remaining = await events();
    const copies = JSON.stringify(remaining.filter(row => row.payload.provider === "openwa"));
    expect(copies).not.toContain("Private retained body"); expect(copies).not.toContain(PHONE);
    expect(remaining.find(row => row.payload.provider === "meta")?.payload.message).toBe("Independent Meta event");
    expect((await local.db.query("SELECT * FROM company_whatsapp_automation_event_keys WHERE message_id=$1 AND provider='openwa'", [id])).rows).toHaveLength(1);
  });
  it("redacts existing automation copies atomically without affecting another company", async () => {
    const id = await locale({ body: "A private source" });
    const other = await locale({ company_id: B, session_id: SB, contact_id: CB, body: "B source remains" });
    const enrollment = randomUUID(), otherEnrollment = randomUUID();
    const doc = { payload: { provider: "openwa", message_id: id, message: "A private source", from: PHONE } };
    const otherDoc = { payload: { provider: "openwa", message_id: other, message: "B source remains" } };
    for (const [company, runId, data] of [[A, enrollment, doc], [B, otherEnrollment, otherDoc]] as const) {
      await local.db.query("INSERT INTO flow_execution_runs(company_id,enrollment_id,trigger_data) VALUES($1,$2,$3)", [company, runId, data]);
      await local.db.query("INSERT INTO automation_queue(company_id,enrollment_id,context_json) VALUES($1,$2,$3)", [company, runId, data]);
      await local.db.query("INSERT INTO automation_execution_log(company_id,enrollment_id,input_json,output_json) VALUES($1,$2,$3,$4)", [company, runId, { config: "input" }, { text: company === A ? "A private output" : "B output remains" }]);
    }
    await local.db.query("DELETE FROM company_openwa_messages WHERE id=$1", [id]);
    for (const table of ["flow_execution_runs", "automation_queue", "automation_execution_log"]) {
      const a = JSON.stringify((await local.db.query(`SELECT * FROM ${table} WHERE company_id=$1`, [A])).rows);
      expect(a).not.toContain("A private"); expect(a).not.toContain(PHONE); expect(a).toContain('"redacted":true');
      const b = JSON.stringify((await local.db.query(`SELECT * FROM ${table} WHERE company_id=$1`, [B])).rows);
      expect(b).toContain("B "); expect(b).not.toContain('"redacted":true');
    }
    expect((await local.db.query<{status:string}>("SELECT status FROM automation_queue WHERE company_id=$1", [A])).rows[0].status).toBe("cancelled");
  });
  it("does not resurrect purged content through late INSERT or UPDATE, including log fallback", async () => {
    const id = await locale(); await meta({ id, content_text: "Independent Meta message" });
    await local.db.query("DELETE FROM company_openwa_messages WHERE id=$1", [id]);
    const enrollment = randomUUID();
    const old = { payload: { provider: "openwa", message_id: id, message: "Late private payload", from: PHONE } };
    await local.db.query("INSERT INTO flow_execution_runs(company_id,enrollment_id,trigger_data) VALUES($1,$2,$3)", [A, enrollment, old]);
    await local.db.query("INSERT INTO automation_queue(company_id,enrollment_id,context_json) VALUES($1,$2,$3)", [A, enrollment, old]);
    await local.db.query("UPDATE automation_queue SET context_json=$1,status='processing' WHERE enrollment_id=$2", [old, enrollment]);
    await local.db.query("INSERT INTO automation_execution_log(company_id,enrollment_id,input_json,output_json) VALUES($1,$2,$3,$4)", [A, enrollment, { config: "no payload supplied" }, { message: "Late private output" }]);
    for (const table of ["flow_execution_runs", "automation_queue", "automation_execution_log"]) {
      const copy = JSON.stringify((await local.db.query(`SELECT * FROM ${table} WHERE enrollment_id=$1`, [enrollment])).rows);
      expect(copy).not.toContain("Late private"); expect(copy).not.toContain(PHONE); expect(copy).toContain('"redacted":true');
    }
    const metaDoc = { payload: { provider: "meta", message_id: id, message: "Meta payload preserved" } };
    const row = (await local.db.query<{context_json:unknown;status:string}>("INSERT INTO automation_queue(company_id,enrollment_id,context_json) VALUES($1,$2,$3) RETURNING context_json,status", [A, randomUUID(), metaDoc])).rows[0];
    expect(row.context_json).toEqual(metaDoc); expect(row.status).toBe("pending");
  });
  it("does not grant browser roles access to the ledger or trigger function", async () => {
    const row = (await local.db.query<{read:boolean;write:boolean;invoke:boolean}>("SELECT has_table_privilege('authenticated','company_whatsapp_automation_event_keys','SELECT') AS read,has_table_privilege('authenticated','company_whatsapp_automation_event_keys','INSERT') AS write,has_function_privilege('authenticated','company_whatsapp_provider_automation_event()','EXECUTE') AS invoke")).rows[0];
    expect(row).toEqual({ read: false, write: false, invoke: false });
  });
});
