import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { ledgerTestDatabase, type LedgerTestDatabase } from "../fixtures/authorizationLedgerTestDatabase";
import { authorizationLedgerGroupsFixture } from "../fixtures/authorizationLedgerGroups";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U, AUTH_ADMIN } from "../fixtures/authorizationDatabase";
import {readFileSync} from "node:fs";
let db: LedgerTestDatabase;
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []) => Object.values((await q(sql, args)).rows[0])[0];
const G = "ff470000-0000-4000-8000-000000000001", H = "ff470000-0000-4000-8000-000000000002", O = "ff470000-0000-4000-8000-000000000003";
const actor = async (user = U) => {
  await db.exec("RESET ROLE");
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const policy = async (legacy = false) => {
  await db.exec("RESET ROLE");
  await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_prima_nota.%'");
  await q("UPDATE public.staff_permissions SET can_view_prima_nota=$3,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2", [U, A, legacy,
    JSON.stringify({ version: 1, actions: { "can_view_prima_nota.1": { decision: "allow", scope: "company" }, "can_view_prima_nota.4": { decision: "allow", scope: "company" }, "can_view_prima_nota.3": { decision: "deny", scope: "company" }, "can_view_prima_nota.5": { decision: "deny", scope: "company" } } })]);
  await actor();
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try { await fn(); } finally { await db.exec("ROLLBACK;RESET ROLE"); }
};
const rejected = async (sql: string, args: unknown[] = []) => {
  await db.exec("SAVEPOINT denied");
  try { await expect(q(sql, args)).rejects.toMatchObject({ code: "42501" }); }
  finally { await db.exec("ROLLBACK TO denied;RELEASE denied"); }
};
const group = async (hidden = false, foreign = false) => {
  await db.exec(`INSERT INTO public.prima_nota_gruppi(id,company_id,direction,entry_date,importo,descrizione) VALUES('${G}','${A}','entrata','2026-01-03',25,'Mixed group');
INSERT INTO public.orders(id,company_id,source_private) VALUES('${O}','${foreign ? B : A}',${hidden});
INSERT INTO public.prima_nota_entries(company_id,gruppo_id,direction,entry_date,amount,description,order_id) VALUES
 ('${A}','${G}','entrata','2026-01-03',10,'Visible',NULL),('${foreign ? B : A}','${G}','entrata','2026-01-03',15,'Other source','${O}');`);
};
beforeAll(async () => { db = await ledgerTestDatabase(authorizationLedgerGroupsFixture()
 +readFileSync("supabase/migrations/20290912176000_action_permissions_ledger_consultation_dependency.sql","utf8")
 +readFileSync("supabase/migrations/20290912177000_action_permissions_ledger_grant_capacity.sql","utf8"), "groups"); }, 30_000);
afterAll(async () => { await db?.close(); });
describe("all PN group sources remain visible and atomic", () => {
  it("keeps native staff denial, then accepts a genuine PN4 grant while preserving the orders workspace denial",run(async()=>{
    await group();
    await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id IN('can_view_orders.1','can_view_prima_nota.1','can_view_prima_nota.4')");
    await q("UPDATE public.staff_permissions SET can_view_prima_nota=true,action_permissions=$3::jsonb WHERE user_id=$1 AND company_id=$2",[U,A,JSON.stringify({version:1,actions:{"can_view_orders.1":{decision:"deny",scope:"company"}}})]);
    await actor();
    expect((await value("SELECT public.authorization_ledger_group_reversal_access($1::uuid[])",[`{${G}}`]) as Record<string,{allowed:boolean}>)[G].allowed).toBe(false);
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Legacy staff is not a group administrator')",[G]);
    await actor(AUTH_ADMIN);
    const revision=await value("SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[U,A]);
    const grant=await value("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify({"can_view_prima_nota.1":{decision:"allow",scope:"company"},"can_view_prima_nota.4":{decision:"allow",scope:"company"}})]) as {changed:boolean};
    expect(grant.changed).toBe(true);await actor();
    expect(await value("SELECT action_permissions->'actions'->'can_view_orders.1'->>'decision' FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[U,A])).toBe("deny");
    expect((await value("SELECT public.authorization_ledger_group_reversal_access($1::uuid[])",[`{${G}}`]) as Record<string,{allowed:boolean}>)[G].allowed).toBe(true);
    expect(await value("SELECT public.authorization_ledger_reverse_group($1,'Genuine source grant remains independent')",[G])).toBe(2);
  }));
  it("does not reveal a group header or total from a partially visible source set", run(async () => {
    await group(true); await policy();
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE gruppo_id=$1", [G])).toBe(1);
    expect((await q("SELECT descrizione,importo FROM public.prima_nota_gruppi WHERE id=$1", [G])).rows).toEqual([]);
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Partial reversal')", [G]);
    await db.exec("RESET ROLE");
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE gruppo_id=$1", [G])).toBe(2);
    expect(await value("SELECT annullato_il IS NULL FROM public.prima_nota_gruppi WHERE id=$1", [G])).toBe(true);
  }));
  it("also rejects a mixed tenant set despite a known own-company group ID", run(async () => {
    await group(false, true); await policy();
    expect(await value("SELECT public.authorization_ledger_group_sources_visible($1,$2)", [A, G])).toBe(false);
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Foreign child')", [G]);
    await db.exec("RESET ROLE");
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE gruppo_id=$1", [G])).toBe(2);
  }));
  it("reverses all visible own sources without enabling raw editing/deletion", run(async () => {
    await group(); await policy();
    expect((await q("SELECT importo FROM public.prima_nota_gruppi WHERE id=$1", [G])).rows).toEqual([{ importo: "25" }]);
    expect((await q("DELETE FROM public.prima_nota_entries WHERE gruppo_id=$1 RETURNING id", [G])).rows).toEqual([]);
    expect(await value("SELECT public.authorization_ledger_reverse_group($1,'All visible')", [G])).toBe(2);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE gruppo_id=$1", [G])).toBe(0);
  }));
  it("retains source checks in tombstones when a completed group is consulted later", run(async () => {
    await group(); await policy();
    await q("SELECT public.authorization_ledger_reverse_group($1,'Completed')", [G]);
    await db.exec("RESET ROLE");
    await q("UPDATE public.orders SET source_private=true WHERE id=$1", [O]);
    await actor();
    expect((await q("SELECT importo FROM public.prima_nota_gruppi WHERE id=$1", [G])).rows).toEqual([]);
  }));
  it("retains receipt source visibility when a source callback removed its PN row", run(async () => {
    await group();
    await q("INSERT INTO private.prima_nota_divisa_comandi(company_id,chiave,utente,payload,esito) VALUES($1,$2,$3,$4,$5)", [A, H, U, JSON.stringify({ quote: [{ tipo: "libera", order_id: O, importo: 15 }] }), JSON.stringify({ gruppo_id: G })]);
    await db.exec(`DELETE FROM public.prima_nota_entries WHERE order_id='${O}';UPDATE public.orders SET source_private=true WHERE id='${O}';`);
    await policy();
    expect((await q("SELECT importo FROM public.prima_nota_gruppi WHERE id=$1", [G])).rows).toEqual([]);
  }));
  it("guards the command even when a native legacy header policy still reads the group", run(async () => {
    await group(true); await policy(true);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_gruppi WHERE id=$1", [G])).toBe(1);
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Not all sources')", [G]);
  }));
  it("rolls back native side effects if any source row survives the command", run(async () => {
    await group();
    await db.exec(`CREATE OR REPLACE FUNCTION private.authorization_ledger_reverse_group_native(p_gruppo uuid,p_motivo text)
 RETURNS integer LANGUAGE plpgsql SECURITY INVOKER AS $$BEGIN
 DELETE FROM public.prima_nota_entries WHERE gruppo_id=p_gruppo AND order_id IS NULL;
 UPDATE public.prima_nota_gruppi SET annullato_il=now(),annullato_motivo=p_motivo WHERE id=p_gruppo;RETURN 2;END$$;`);
    await policy();
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Incomplete native effect')", [G]);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE gruppo_id=$1", [G])).toBe(2);
    expect(await value("SELECT annullato_il IS NULL FROM public.prima_nota_gruppi WHERE id=$1", [G])).toBe(true);
  }));
  it("preserves legacy administrator consultation without opening the private preflight", run(async () => {
    await group(true); await actor(AUTH_ADMIN);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_gruppi WHERE id=$1", [G])).toBe(1);
    expect(await value("SELECT has_function_privilege('authenticated','private.authorization_ledger_group_rows(uuid,uuid,boolean)','EXECUTE')")).toBe(false);
    expect(await value("SELECT has_function_privilege('anon','public.authorization_ledger_group_sources_visible(uuid,uuid)','EXECUTE')")).toBe(false);
  }));
});
