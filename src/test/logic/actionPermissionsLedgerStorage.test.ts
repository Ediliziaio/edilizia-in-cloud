import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { ledgerTestDatabase, type LedgerTestDatabase } from "../fixtures/authorizationLedgerTestDatabase";
import { authorizationLedgerStorageFixture } from "../fixtures/authorizationLedgerStorage";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U } from "../fixtures/authorizationDatabase";
let db: LedgerTestDatabase;
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const actor = async () => { await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);await db.exec("SET LOCAL ROLE authenticated"); };
const rule = async (actions: Record<string, string>, legacy = false) => {
  await db.exec("RESET ROLE");
  await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_prima_nota.%'");
  await q("UPDATE public.staff_permissions SET can_view_prima_nota=$3,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2", [U, A, legacy, JSON.stringify({ version: 1, actions: Object.fromEntries(Object.entries(actions).map(([id, decision]) => [id, { decision, scope: "company" }])) })]);
  await actor();
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try { await fn(); } finally { await db.exec("ROLLBACK;RESET ROLE"); }
};
const rejected = async (sql: string, args: unknown[] = []) => {
  await db.exec("SAVEPOINT denied");try { await expect(q(sql, args)).rejects.toMatchObject({ code: "42501" }); }
  finally { await db.exec("ROLLBACK TO denied;RELEASE denied"); }
};
beforeAll(async () => {
  db = await ledgerTestDatabase(authorizationLedgerStorageFixture(), "groups");
  await q("INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments',$1),('prima-nota-attachments',$2),('unrelated','existing.txt')", [`${A}/existing.pdf`, `${B}/foreign.pdf`]);
}, 30_000);
afterAll(async () => { await db?.close(); });
describe("PN attachment storage respects real action decisions", () => {
  it("preserves native tenant reads/uploads/deletions when overrides are absent", run(async () => {
    await actor();
    expect((await q("SELECT name FROM storage.objects WHERE bucket_id='prima-nota-attachments'")).rows).toEqual([{ name: `${A}/existing.pdf` }]);
    await q("INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments',$1)", [`${A}/legacy.pdf`]);
    expect((await q("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [`${A}/legacy.pdf`])).rows).toHaveLength(1);
  }));
  it("denies the actual SELECT used by download/signing and all uploads after read denial", run(async () => {
    await rule({ "can_view_prima_nota.1": "deny" }, true);
    expect((await q("SELECT name FROM storage.objects WHERE bucket_id='prima-nota-attachments'")).rows).toEqual([]);
    await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments',$1)", [`${A}/denied.pdf`]);
  }));
  it("supports independent read and create while edit denial cannot delete another attachment", run(async () => {
    await rule({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "allow", "can_view_prima_nota.3": "deny", "can_view_prima_nota.5": "deny" });
    await q("INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments',$1)", [`${A}/new.pdf`]);
    expect((await q("SELECT name FROM storage.objects WHERE name=$1", [`${A}/new.pdf`])).rows).toHaveLength(1);
    expect((await q("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [`${A}/existing.pdf`])).rows).toEqual([]);
  }));
  it("permits an edit upload independently from denied creation", run(async () => {
    await rule({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "deny", "can_view_prima_nota.3": "allow" });
    await q("INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments',$1)", [`${A}/edited.pdf`]);
    expect((await q("DELETE FROM storage.objects WHERE name=$1 RETURNING name", [`${A}/edited.pdf`])).rows).toHaveLength(1);
  }));
  it("cannot upload with read alone, nor bypass tenant boundaries with a positive action", run(async () => {
    await rule({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "deny", "can_view_prima_nota.3": "deny" });
    await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments',$1)", [`${A}/readonly.pdf`]);
    await rule({ "can_view_prima_nota.1": "allow", "can_view_prima_nota.2": "allow" });
    await rejected("INSERT INTO storage.objects(bucket_id,name) VALUES('prima-nota-attachments',$1)", [`${B}/forged.pdf`]);
  }));
  it("does not alter another bucket when PN read is denied", run(async () => {
    await rule({ "can_view_prima_nota.1": "deny" }, true);
    expect((await q("SELECT name FROM storage.objects WHERE bucket_id='unrelated'")).rows).toEqual([{ name: "existing.txt" }]);
    await q("INSERT INTO storage.objects(bucket_id,name) VALUES('unrelated','another.txt')");
  }));
});
