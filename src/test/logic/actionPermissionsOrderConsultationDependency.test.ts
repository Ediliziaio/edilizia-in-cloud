import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { authorizationDatabaseFixture, AUTH_STAFF, AUTH_COMPANY_A as A } from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";

let db: PGlite;
const query = async (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const scalar = async (sql: string, args: unknown[] = []) => Object.values((await query(sql, args)).rows[0])[0];
const actions = ["can_view_orders.1", "can_view_orders.2", "can_view_orders.3", "can_view_orders.4", "can_view_orders.5", "can_view_orders.6", "can_delete_orders.1"];
const decide = (action: string) => scalar("SELECT private.authorization_order_allowed(private.authorization_build_snapshot($1,$2),$2,$3)", [AUTH_STAFF, A, action]);
const policy = async (rules: Record<string, "allow" | "deny"> = {}) => {
  await query("UPDATE staff_permissions SET can_view_orders=false,can_edit_orders=true,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [
    Object.keys(rules).length ? JSON.stringify({ version: 1, actions: Object.fromEntries(Object.entries(rules).map(([id, decision]) => [id, { decision, scope: "company" }])) }) : null,
    AUTH_STAFF, A,
  ]);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  for (const [version, name] of [["20290809010000", "compatibility"], ["20290809020000", "runtime"], ["20290809030000", "delegation"], ["20290809040000", "resource_bindings"]])
    await db.exec(readFileSync(`supabase/migrations/${version}_action_permissions_${name}.sql`, "utf8"));
  // Exact native authorization adapter and the exact closure extension.
  // This suite tests its dependency; full-history tests exercise business writes.
  const source = readFileSync("supabase/migrations/20290810120000_action_permissions_orders.sql", "utf8");
  const original = "CREATE FUNCTION private.authorization_order_allowed" + source.split("CREATE FUNCTION private.authorization_order_allowed")[1].split("REVOKE ALL ON FUNCTION private.authorization_order_allowed")[0];
  await db.exec(original.replace("_action IN('can_view_orders.5','can_view_orders.6')", "_action IN('can_view_orders.4','can_view_orders.5','can_view_orders.6')"));
  await query("SELECT set_config('request.jwt.claim.sub',$1,false)", [AUTH_STAFF]);
  await query("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id=ANY($1)", [actions]);
  await policy({ "can_view_orders.1": "deny", "can_view_orders.3": "allow" });
  expect(await decide("can_view_orders.3")).toBe(true);
  await db.exec(readFileSync("supabase/migrations/20290810162000_action_permissions_order_consultation_dependency.sql", "utf8"));
});
afterAll(async () => db?.close());

it.each(["can_view_orders.3", "can_view_orders.4", "can_view_orders.5", "can_view_orders.6", "can_delete_orders.1"])("requires consultation for the new positive header command %s", async action => {
  await policy({ "can_view_orders.1": "deny", [action]: "allow" });
  expect(await decide(action)).toBe(false);
  await policy({ "can_view_orders.1": "allow", [action]: "allow" });
  expect(await decide(action)).toBe(true);
});
it("keeps creation independent from consultation", async () => {
  await policy({ "can_view_orders.1": "deny", "can_view_orders.2": "allow", "can_view_orders.3": "deny" });
  expect(await decide("can_view_orders.2")).toBe(true);
});
it("does not inherit a new edit grant into specific commands without consultation", async () => {
  await policy({ "can_view_orders.1": "deny", "can_view_orders.3": "allow" });
  for (const action of actions.slice(2, 6)) expect(await decide(action)).toBe(false);
});
it("preserves even the historical edit-without-view combination when no new positive rule exists", async () => {
  await policy();
  expect(await decide("can_view_orders.1")).toBe(false);
  for (const action of actions.slice(2, 6)) expect(await decide(action)).toBe(true);
});
