import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { AUTHORIZATION_ACTIONS } from "../../../shared/authorization/catalog";
import {
  authorizationDatabaseFixture,
  AUTH_ADMIN,
  AUTH_STAFF,
  AUTH_COMPANY_A,
  AUTH_COMPANY_B,
  AUTH_OTHER_ADMIN,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const sql = async (q: string, args: unknown[] = []) => db.query(q, args);
const scalar = async (q: string, args: unknown[] = []) =>
  Object.values((await sql(q, args)).rows[0] as Record<string, unknown>)[0];
const actor = async (id: string) =>
  db.exec(
    `RESET ROLE;SELECT set_config('request.jwt.claim.sub','${id}',false);SET ROLE authenticated;`,
  );
const owner = () => db.exec("RESET ROLE");
const policy = (decision = "deny", scope = "legacy") => ({
  "can_view_orders.3": { decision, scope },
});
const save = (
  revision: number,
  legacy: Record<string, unknown> = {},
  changes: Record<string, unknown> = {},
) =>
  scalar(
    "SELECT public.authorization_save_user($1,$2,$3,$4::jsonb,$5::jsonb)",
    [
      AUTH_COMPANY_A,
      AUTH_STAFF,
      revision,
      JSON.stringify(legacy),
      JSON.stringify(changes),
    ],
  ) as Promise<{
    changed: boolean;
    revision: number;
    permissions: Record<string, unknown>;
  }>;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(
    readFileSync(
      "supabase/migrations/20290911010000_action_permissions_compatibility.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290913219900_action_permissions_work_report_catalog.sql",
      "utf8",
    ),
  );
}, 60000);
afterAll(async () => {
  await db?.close();
});

describe("server action permissions persistence", () => {
  it("uses the same mutation and read-only semantics as the client catalog", async () => {
    await owner();
    const actual = (
      await sql(
        "SELECT action_id,mutation,read_only_blocked FROM private.authorization_actions ORDER BY action_id",
      )
    ).rows;
    const expected = AUTHORIZATION_ACTIONS.map((a) => ({
      action_id: a.id,
      mutation: a.mutation,
      read_only_blocked: a.readOnlyBlocked,
    })).sort((a, b) =>
      a.action_id < b.action_id ? -1 : a.action_id > b.action_id ? 1 : 0,
    );
    expect(actual).toEqual(expected);
  });
  it("adds no overrides and preserves existing staff rights during migration", async () => {
    await owner();
    expect(
      await scalar(
        "SELECT action_permissions IS NULL AND action_permissions_revision=0 AND can_view_orders AND can_edit_orders FROM staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(true);
    expect(
      await scalar("SELECT count(*)::int FROM private.authorization_actions"),
    ).toBe(AUTHORIZATION_ACTIONS.length);
  });
  it("is replayable without backfilling existing accounts", async () => {
    await owner();
    await db.exec(
      readFileSync(
        "supabase/migrations/20290911010000_action_permissions_compatibility.sql",
        "utf8",
      ),
    );
    expect(await scalar("SELECT count(*)::int FROM staff_permissions")).toBe(1);
  });
  it("does not turn a password-security update into a conflicting permission revision", async () => {
    await owner();
    await sql(
      "UPDATE staff_permissions SET must_change_password=NOT must_change_password WHERE user_id=$1",
      [AUTH_STAFF],
    );
    expect(
      await scalar(
        "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(0);
  });
  it("lets only an administrator of the target company save", async () => {
    await actor(AUTH_OTHER_ADMIN);
    await expect(save(0, {}, policy())).rejects.toThrow(/Non puoi/);
    await actor(AUTH_STAFF);
    await expect(save(0, {}, policy())).rejects.toThrow(/Non puoi/);
  });
  it("preserves the existing platform administrator path without widening tenant admins", async () => {
    await actor(AUTH_ADMIN);
    await expect(
      scalar(
        "SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$4::jsonb)",
        [
          AUTH_COMPANY_A,
          AUTH_ADMIN,
          JSON.stringify({ can_view_order_amounts: false }),
          "{}",
        ],
      ),
    ).rejects.toThrow(/mantiene l’accesso completo/);
    await owner();
    await sql("INSERT INTO user_roles(user_id,role) VALUES($1,'super_admin')", [
      AUTH_OTHER_ADMIN,
    ]);
    await actor(AUTH_OTHER_ADMIN);
    expect((await save(0)).changed).toBe(false);
    await expect(
      scalar("SELECT public.authorization_user_workspace($1,$2)", [
        AUTH_COMPANY_A,
        AUTH_STAFF,
      ]),
    ).resolves.toBeTruthy();
    await owner();
    await sql(
      "DELETE FROM user_roles WHERE user_id=$1 AND role='super_admin'",
      [AUTH_OTHER_ADMIN],
    );
  });
  it("does not rewrite an unchanged configuration or emit audit invalidations", async () => {
    await actor(AUTH_ADMIN);
    const result = await save(0);
    expect(result.changed).toBe(false);
    expect(result.revision).toBe(0);
    await owner();
    expect(
      await scalar("SELECT count(*)::int FROM authorization_permission_audit"),
    ).toBe(0);
  });
  it("does not let an incomplete deployment activate an unbound action", async () => {
    await actor(AUTH_ADMIN);
    await expect(save(0, {}, policy())).rejects.toThrow(
      /non sono ancora disponibili/,
    );
    await owner();
    expect(
      await scalar(
        "SELECT action_permissions IS NULL FROM staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(true);
    await db.exec(
      "UPDATE private.authorization_actions SET binding_ready=true WHERE action_id='can_view_orders.3'",
    );
  });
  it("saves action changes and legacy changes in a single transaction with audit", async () => {
    await actor(AUTH_ADMIN);
    const result = await save(0, { can_view_billing: true }, policy());
    expect(result.revision).toBe(1);
    expect(result.permissions.can_view_orders).toBe(true);
    expect(result.permissions.can_edit_orders).toBe(true);
    expect(result.permissions.can_view_billing).toBe(true);
    expect(result.permissions.action_permissions).toEqual({
      version: 1,
      actions: policy(),
    });
    await owner();
    expect(
      await scalar("SELECT count(*)::int FROM authorization_permission_audit"),
    ).toBe(1);
  });
  it("rejects stale clients without changing previously saved rules", async () => {
    await actor(AUTH_ADMIN);
    await expect(save(0, { can_view_orders: false }, {})).rejects.toThrow(
      /Ricarica/,
    );
    await owner();
    expect(
      await scalar(
        "SELECT can_view_orders FROM staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(true);
  });
  it("rejects unrecognized actions and injected identity fields atomically", async () => {
    await actor(AUTH_ADMIN);
    for (const [legacy, changes] of [
      [{ company_id: AUTH_COMPANY_B }, {}],
      [{ user_id: AUTH_ADMIN }, {}],
      [{ must_change_password: true }, {}],
      [{}, { unknown: { decision: "allow", scope: "company" } }],
      [{}, policy("inherit", "all-companies")],
    ])
      await expect(save(1, legacy, changes)).rejects.toThrow();
    await owner();
    expect(
      await scalar(
        "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(1);
  });
  it("blocks forged direct writes even for an authenticated company administrator", async () => {
    await actor(AUTH_ADMIN);
    await expect(
      sql(
        "UPDATE public.staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
        [JSON.stringify({ version: 1, actions: {} }), AUTH_STAFF],
      ),
    ).rejects.toThrow(/salvataggio verificato/);
  });
  it("restores inheritance without resetting unrelated old permissions", async () => {
    await actor(AUTH_ADMIN);
    const result = await save(1, {}, policy("inherit"));
    expect(result.revision).toBe(2);
    expect(result.permissions.action_permissions).toBeNull();
    expect(result.permissions.can_view_billing).toBe(true);
    expect(result.permissions.can_edit_orders).toBe(true);
  });
  it("keeps blocked managers and cross-company targets out of the workspace", async () => {
    await actor(AUTH_OTHER_ADMIN);
    await expect(
      scalar("SELECT public.authorization_user_workspace($1,$2)", [
        AUTH_COMPANY_A,
        AUTH_STAFF,
      ]),
    ).rejects.toThrow(/Non puoi/);
    await owner();
    await sql("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_ADMIN]);
    await actor(AUTH_ADMIN);
    await expect(save(2, {}, policy())).rejects.toThrow(/Non puoi/);
    await owner();
    await sql("UPDATE profiles SET is_blocked=false WHERE id=$1", [AUTH_ADMIN]);
  });
  it("creates a missing permission row only for an authorized atomic change", async () => {
    const imported = "10000000-0000-4000-8000-000000000099";
    await owner();
    await sql("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [
      imported,
      AUTH_COMPANY_A,
    ]);
    await actor(AUTH_ADMIN);
    const unchanged = (await scalar(
      "SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$3::jsonb)",
      [AUTH_COMPANY_A, imported, "{}"],
    )) as { changed: boolean };
    expect(unchanged.changed).toBe(false);
    await owner();
    expect(
      await scalar(
        "SELECT count(*)::int FROM staff_permissions WHERE user_id=$1",
        [imported],
      ),
    ).toBe(0);
    await actor(AUTH_ADMIN);
    expect(
      await scalar(
        "SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$4::jsonb)",
        [
          AUTH_COMPANY_A,
          imported,
          "{}",
          JSON.stringify({
            "can_view_orders.3": { decision: "inherit", scope: "legacy" },
          }),
        ],
      ),
    ).toMatchObject({ changed: false });
    await owner();
    expect(
      await scalar(
        "SELECT count(*)::int FROM staff_permissions WHERE user_id=$1",
        [imported],
      ),
    ).toBe(0);
    await actor(AUTH_ADMIN);
    expect(
      await scalar(
        "SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$4::jsonb)",
        [
          AUTH_COMPANY_A,
          imported,
          JSON.stringify({
            can_view_order_amounts: false,
            can_view_formazione: false,
          }),
          "{}",
        ],
      ),
    ).toMatchObject({ changed: false });
    await expect(
      scalar(
        "SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$4::jsonb)",
        [
          AUTH_COMPANY_A,
          imported,
          JSON.stringify({ must_change_password: false }),
          "{}",
        ],
      ),
    ).rejects.toThrow(/Campo dei permessi/);
    await owner();
    expect(
      await scalar(
        "SELECT count(*)::int FROM staff_permissions WHERE user_id=$1",
        [imported],
      ),
    ).toBe(0);
    await actor(AUTH_ADMIN);
    await scalar(
      "SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$4::jsonb)",
      [AUTH_COMPANY_A, imported, "{}", JSON.stringify(policy())],
    );
    await owner();
    expect(
      await scalar(
        "SELECT count(*)::int FROM staff_permissions WHERE user_id=$1",
        [imported],
      ),
    ).toBe(1);
    expect(
      await scalar(
        "SELECT NOT can_view_orders AND NOT can_edit_orders AND action_permissions_revision=1 FROM staff_permissions WHERE user_id=$1",
        [imported],
      ),
    ).toBe(true);
    expect(
      await scalar(
        "SELECT NOT can_view_formazione AND NOT can_view_order_amounts AND NOT can_view_order_payment_status AND NOT can_view_settings_people AND NOT must_change_password FROM staff_permissions WHERE user_id=$1",
        [imported],
      ),
    ).toBe(true);
  });
});
