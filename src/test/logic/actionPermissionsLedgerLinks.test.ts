import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { ledgerTestDatabase, type LedgerTestDatabase } from "../fixtures/authorizationLedgerTestDatabase";
import { authorizationLedgerLinksFixture } from "../fixtures/authorizationLedgerLinks";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U } from "../fixtures/authorizationDatabase";
let db: LedgerTestDatabase;
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const E = "ff500000-0000-4000-8000-000000000001", O = "ff500000-0000-4000-8000-000000000002", F = "ff500000-0000-4000-8000-000000000003", H = "ff500000-0000-4000-8000-000000000004", V = "ff500000-0000-4000-8000-000000000005", M = "ff500000-0000-4000-8000-000000000006";
const actor = async () => { await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);await db.exec("SET LOCAL ROLE authenticated"); };
const rule = async (edit = "allow", extra: Record<string, { decision: string; scope: string }> = {}) => {
  await db.exec("RESET ROLE");await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_prima_nota.%'");
  await q("UPDATE public.staff_permissions SET can_view_prima_nota=false,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [JSON.stringify({ version: 1, actions: { "can_view_prima_nota.1": { decision: "allow", scope: "company" }, "can_view_prima_nota.2": { decision: "deny", scope: "company" }, "can_view_prima_nota.3": { decision: edit, scope: "company" }, ...extra } }), U, A]);await actor();
};
const before: { order_id: string | null; notes: string | null; attachment_url: string | null } = { order_id: null, notes: "Original", attachment_url: null };
const update = (patch: Record<string, unknown>, expected = before) => q("SELECT public.authorization_ledger_links($1,$2,$3) result", [E, JSON.stringify(expected), JSON.stringify(patch)]);
const run = (fn: () => Promise<void>) => async () => { await db.exec("RESET ROLE;BEGIN");try { await fn(); } finally { await db.exec("ROLLBACK;RESET ROLE"); } };
const rejected = async (operation: () => Promise<unknown>, code = "42501") => {
  await db.exec("SAVEPOINT denied");try { await expect(operation()).rejects.toMatchObject({ code }); }
  finally { await db.exec("ROLLBACK TO denied;RELEASE denied"); }
};
beforeAll(async () => {
  db = await ledgerTestDatabase(authorizationLedgerLinksFixture(), "groups");
  await q("INSERT INTO public.orders(id,company_id,source_private,source_edit_denied) VALUES($1,$2,false,false),($3,$4,false,false),($5,$2,true,false),($6,$2,false,true)", [O, A, F, B, H, V]);
  await q("INSERT INTO public.prima_nota_entries(id,company_id,direction,entry_date,amount,description,notes,is_auto,auto_source) VALUES($1,$2,'uscita',current_date,25,'Native automatic source','Original',true,'native_source')", [E, A]);
  await q("INSERT INTO public.prima_nota_entries(id,company_id,direction,entry_date,amount,description,is_auto) VALUES($1,$2,'uscita',current_date,10,'Native manual source',false)", [M, A]);
}, 30_000);
afterAll(async () => { await db?.close(); });
describe("finite PN metadata editor retains both source boundaries", () => {
  it("edits links/notes/attachment with create denied and without changing money or origin", run(async () => {
    await rule();
    const r = await update({ order_id: O, notes: "Updated", attachment_url: `prima-nota-attachments/${A}/new.pdf`, attachment_name: "new.pdf" });
    expect(r.rows[0].result).toMatchObject({ id: E, company_id: A, saved: true });
    expect((await q("SELECT order_id,notes,amount,auto_source,is_auto FROM public.prima_nota_entries WHERE id=$1", [E])).rows).toEqual([{ order_id: O, notes: "Updated", amount: "25", auto_source: "native_source", is_auto: true }]);
    expect((await q("UPDATE public.prima_nota_entries SET notes='Raw positive write' WHERE id=$1 RETURNING id", [E])).rows).toEqual([]);
  }));
  it("refuses a known foreign or hidden new order, leaving the old source intact", run(async () => {
    await rule();
    for (const id of [F, H]) await rejected(() => update({ order_id: id }));
    expect((await q("SELECT order_id,notes FROM public.prima_nota_entries WHERE id=$1", [E])).rows).toEqual([{ order_id: null, notes: "Original" }]);
  }));
  it("retains the native UPDATE WITH CHECK against a visible source whose editing is denied", run(async () => {
    await rule();await rejected(() => update({ order_id: V }));
    expect((await q("SELECT order_id FROM public.prima_nota_entries WHERE id=$1", [E])).rows).toEqual([{ order_id: null }]);
  }));
  it("rejects financial, tenant and origin fields outside the four-field whitelist", run(async () => {
    await rule();
    for (const patch of [{ amount: 999 }, { company_id: B }, { is_auto: false }, { auto_source: "forged" }]) await rejected(() => update(patch), "22023");
  }));
  it("checks stale state and attachment tenant before applying anything", run(async () => {
    await rule();
    await rejected(() => update({ notes: "New" }, { ...before, notes: "Stale" }), "PT409");
    await rejected(() => update({ attachment_url: `prima-nota-attachments/${B}/foreign.pdf` }));
    await rejected(() => update({ attachment_url: `prima-nota-attachments/${A}/../foreign.pdf` }));
  }));
  it("refuses a saved edit denial before changing the row and exposes no executor membership", run(async () => {
    await rule("deny");await rejected(() => update({ notes: "Denied" }));
    expect((await q("SELECT pg_has_role('authenticated','eic_ledger_executor','MEMBER') member")).rows).toEqual([{ member: false }]);
    expect((await q("SELECT has_function_privilege('anon','public.authorization_ledger_links(uuid,jsonb,jsonb)','EXECUTE') allowed")).rows).toEqual([{ allowed: false }]);
  }));
  it("edits an existing manual entry through the real native body with manual creation denied", run(async () => {
    await rule();
    await q("SELECT public.authorization_ledger_edit($1,$2)", [M, JSON.stringify({ direction: "uscita", amount: 12, description: "Edited independently", entry_date: "2026-01-03" })]);
    await q("SELECT public.authorization_ledger_note($1,$2)", [M, "Independent note"]);
    expect((await q("SELECT amount,description,notes FROM public.prima_nota_entries WHERE id=$1", [M])).rows).toEqual([{ amount: "12.00", description: "Edited independently", notes: "Independent note" }]);
  }));
  it("deletes an existing manual entry with both create and edit denied, retaining its native tombstone", run(async () => {
    await rule("deny", { "can_view_prima_nota.5": { decision: "allow", scope: "company" } });
    expect((await q("UPDATE public.prima_nota_entries SET amount=999 WHERE id=$1 RETURNING id", [M])).rows).toEqual([]);
    await rejected(() => update({ notes: "Delete grant is not edit" }));
    const version = (await q("SELECT updated_at::text version FROM public.prima_nota_entries WHERE id=$1", [M])).rows[0].version;
    expect((await q("SELECT public.authorization_ledger_remove($1,$2) result", [M, version])).rows[0].result).toMatchObject({ eliminata: true });
    expect((await q("SELECT public.authorization_ledger_remove($1,$2) result", [M, version])).rows[0].result).toMatchObject({ gia_eliminata: true });
    expect((await q("SELECT id FROM public.prima_nota_entries WHERE id=$1", [M])).rows).toEqual([]);
    expect((await q("SELECT pg_has_role('authenticated','eic_ledger_delete_executor','MEMBER') member")).rows).toEqual([{ member: false }]);
    expect((await q("SELECT rolcanlogin OR rolbypassrls OR rolsuper OR rolcreaterole privileged FROM pg_roles WHERE rolname='eic_ledger_delete_executor'")).rows).toEqual([{ privileged: false }]);
  }));
});
