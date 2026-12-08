import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { authorizationDatabaseFixture, AUTH_ADMIN, AUTH_STAFF, AUTH_COMPANY_A as A } from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";

interface Database {
  exec(sql: string): Promise<unknown>;
  query<T extends Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}
interface NativeClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
let db: Database;
let nativeControl: NativeClient | undefined;
const child = "10000000-0000-4000-8000-000000000014", peer = "10000000-0000-4000-8000-000000000015";
const managerNode = "20000000-0000-4000-8000-000000000014", childNode = "20000000-0000-4000-8000-000000000015";
const ids = ["can_view_orders.1", "can_view_orders.2", "can_view_orders.3", "can_view_orders.4", "can_view_orders.5", "can_view_orders.6", "can_delete_orders.1"];
const query = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const scalar = async (sql: string, args: unknown[] = []) => Object.values((await query(sql, args)).rows[0])[0];
const actor = async (id: string) => {
  await db.exec("RESET ROLE");
  await query("SELECT set_config('request.jwt.claim.sub',$1,true)", [id]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const run = (check: () => Promise<void>) => async () => {
  await db.exec("BEGIN");
  try { await check(); } finally { await db.exec("ROLLBACK;RESET ROLE"); }
};
const rule = (decision: string, scope = "company") => ({ decision, scope });
const save = (changes: Record<string, unknown>, target = child, legacy: Record<string, unknown> = {}) =>
  scalar("SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$4::jsonb)", [A, target, JSON.stringify(legacy), JSON.stringify(changes)]);
const grant = async (actions = ids) => {
  await actor(AUTH_ADMIN);
  await scalar("SELECT public.authorization_save_delegation($1,$2,0,$3::text[],NULL,true,'company','branch','{}'::uuid[])", [A, AUTH_STAFF, actions]);
  await actor(AUTH_STAFF);
};
const deny = async (operation: () => Promise<unknown>) => {
  await db.exec("SAVEPOINT expected_denial");
  try { await expect(operation()).rejects.toMatchObject({ code: "42501" }); }
  finally { await db.exec("ROLLBACK TO expected_denial;RELEASE expected_denial"); }
};

beforeAll(async () => {
  if (process.env.EIC_AUTH_ORDER_DELEGATION_PG === "1") {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1") throw Error("Only the isolated local cluster is accepted");
    const { Client } = createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg")) as {
      Client: new (config: Record<string, unknown>) => NativeClient;
    };
    const config = { host: "127.0.0.1", port: Number(process.env.EIC_AUTH_ORDERS_PG_PORT ?? 6556), user: "postgres", connectionTimeoutMillis: 3000 };
    nativeControl = new Client({ ...config, database: "postgres" });
    await nativeControl.connect();
    expect(Object.values((await nativeControl.query("SHOW server_version")).rows[0])[0]).toMatch(/^17\./);
    await nativeControl.query("CREATE DATABASE authorization_order_delegation_fixture");
    const connection = new Client({ ...config, database: "authorization_order_delegation_fixture" });
    await connection.connect();
    db = { exec: sql => connection.query(sql), query: async <T extends Record<string, unknown>>(sql: string, args?: unknown[]) =>
      await connection.query(sql, args) as { rows: T[] }, close: () => connection.end() };
  } else db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  for (const [version, name] of [["20290901010000", "compatibility"], ["20290901020000", "runtime"], ["20290901030000", "delegation"], ["20290901040000", "resource_bindings"]])
    await db.exec(readFileSync(`supabase/migrations/${version}_action_permissions_${name}.sql`, "utf8"));
  const source = readFileSync("supabase/migrations/20290902120000_action_permissions_orders.sql", "utf8");
  for (const name of ["authorization_orders_snapshot", "authorization_order_allowed"]) {
    const definition = `CREATE FUNCTION private.${name}` + source.split(`CREATE FUNCTION private.${name}`)[1].split(`REVOKE ALL ON FUNCTION private.${name}`)[0];
    await db.exec(definition.replace("_action IN('can_view_orders.5','can_view_orders.6')", "_action IN('can_view_orders.4','can_view_orders.5','can_view_orders.6')"));
  }
  await db.exec(readFileSync("supabase/migrations/20290902162000_action_permissions_order_consultation_dependency.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290902163000_action_permissions_order_delegation_capacity.sql", "utf8"));
  expect(await scalar("SELECT count(*)::int FROM private.authorization_actions WHERE action_id=ANY($1) AND binding_ready", [ids])).toBe(0);
  // Only this synthetic laboratory activates the unfinished order contract.
  await query("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id=ANY($1)", [ids]);
  await query("INSERT INTO profiles(id,company_id) VALUES($1,$3),($2,$3)", [child, peer, A]);
  await query("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff'),($2,'company_staff')", [child, peer]);
  await query("INSERT INTO staff_permissions(user_id,company_id,can_view_orders,can_edit_orders,must_change_password) VALUES($1,$2,false,false,false)", [child, A]);
  await query("UPDATE staff_permissions SET must_change_password=false WHERE user_id=$1", [AUTH_STAFF]);
  await query("INSERT INTO hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$2,$3,NULL,'Manager','Synthetic'),($4,$2,$5,$1,'Child','Synthetic')", [managerNode, A, AUTH_STAFF, childNode, child]);
});
afterAll(async () => {
  await db?.close();
  if (nativeControl) { await nativeControl.query("DROP DATABASE IF EXISTS authorization_order_delegation_fixture"); await nativeControl.end(); }
});

it("delegates creation through the actual API without changing coarse recipient rights", run(async () => {
  await grant(["can_view_orders.2"]);
  expect(await save({ "can_view_orders.2": rule("allow") })).toMatchObject({ revision: 1, changed: true });
  await db.exec("RESET ROLE");
  expect(await scalar("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [child, A])).toBe(false);
  expect(await scalar("SELECT action_permissions->'actions'->'can_view_orders.2'->>'decision' FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [child, A])).toBe("allow");
}));
it("keeps creation delegable under its own grant while a general edit denial stops inherited specific capacities", run(async () => {
  await grant();
  await db.exec("RESET ROLE");
  await query("UPDATE staff_permissions SET can_edit_orders=false,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [
    JSON.stringify({ version: 1, actions: { "can_view_orders.2": rule("allow"), "can_view_orders.3": rule("deny") } }), AUTH_STAFF, A,
  ]);
  await actor(AUTH_STAFF);
  await deny(() => save({ "can_view_orders.3": rule("allow") }));
  await deny(() => save({ "can_view_orders.5": rule("allow") }));
  expect(await save({ "can_view_orders.2": rule("allow") })).toMatchObject({ changed: true });
}));
it("cannot widen recipient branch, confer an unlisted action, change coarse rights or grant an unsupported scope", run(async () => {
  await grant(["can_view_orders.2"]);
  await deny(() => save({ "can_view_orders.2": rule("allow") }, peer));
  await deny(() => save({ "can_view_orders.2": rule("allow") }, AUTH_STAFF));
  await deny(() => save({ "can_view_orders.3": rule("allow") }));
  await deny(() => save({ "can_view_orders.2": rule("allow", "branch") }));
  await deny(() => save({ "can_view_orders.2": rule("allow") }, child, { can_edit_orders: true }));
}));
it("loses write delegation immediately when the manager becomes read-only", run(async () => {
  await grant(["can_view_orders.2"]);
  await db.exec("RESET ROLE");
  await query("UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2", [AUTH_STAFF, A]);
  await actor(AUTH_STAFF);
  await deny(() => save({ "can_view_orders.2": rule("allow") }));
}));
it("rejects an unusable positive policy through the actual API and rolls back policy, revision and audit", run(async () => {
  await actor(AUTH_ADMIN);
  const audits = await scalar("SELECT count(*)::int FROM authorization_permission_audit WHERE target_user_id=$1", [child]);
  for (const action of ids.filter(id => id !== "can_view_orders.1" && id !== "can_view_orders.2")) {
    await db.exec("SAVEPOINT invalid_policy");
    await expect(save({ [action]: rule("allow") })).rejects.toMatchObject({ code: "22023" });
    await db.exec("ROLLBACK TO invalid_policy;RELEASE invalid_policy");
  }
  await db.exec("RESET ROLE");
  expect(await scalar("SELECT action_permissions_revision::integer FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [child, A])).toBe(0);
  expect(await scalar("SELECT action_permissions IS NULL FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [child, A])).toBe(true);
  expect(await scalar("SELECT count(*)::int FROM authorization_permission_audit WHERE target_user_id=$1", [child])).toBe(audits);
}));
it("validates the complete candidate when consultation and editing are granted in the same API call", run(async () => {
  await actor(AUTH_ADMIN);
  expect(await save({ "can_view_orders.1": rule("allow"), "can_view_orders.3": rule("allow") })).toMatchObject({ changed: true });
  await db.exec("RESET ROLE");
  expect(await scalar("SELECT can_view_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [child, A])).toBe(false);
}));
it("observes a coarse consultation change from the same candidate, without requiring a redundant action override", run(async () => {
  await actor(AUTH_ADMIN);
  expect(await save({ "can_view_orders.3": rule("allow") }, child, { can_view_orders: true })).toMatchObject({ changed: true });
}));
it("preserves an unchanged historical policy during no-op and unrelated updates", run(async () => {
  await db.exec("SET LOCAL session_replication_role=replica");
  await query("UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [
    JSON.stringify({ version: 1, actions: { "can_view_orders.3": rule("allow") } }), child, A,
  ]);
  await db.exec("SET LOCAL session_replication_role=origin");
  await query("UPDATE staff_permissions SET action_permissions=action_permissions,can_view_warehouse=NOT can_view_warehouse WHERE user_id=$1 AND company_id=$2", [child, A]);
  expect(await scalar("SELECT action_permissions->'actions'->'can_view_orders.3'->>'decision' FROM staff_permissions WHERE user_id=$1 AND company_id=$2", [child, A])).toBe("allow");
}));
it("rejects removal of consultation while a dependent positive policy remains", run(async () => {
  await actor(AUTH_ADMIN);
  await save({ "can_view_orders.3": rule("allow") }, child, { can_view_orders: true });
  await db.exec("SAVEPOINT remove_consultation");
  await expect(scalar("SELECT public.authorization_save_user($1,$2,1,'{\"can_view_orders\":false}','{}')", [A, child])).rejects.toMatchObject({ code: "22023" });
  await db.exec("ROLLBACK TO remove_consultation;RELEASE remove_consultation");
}));
