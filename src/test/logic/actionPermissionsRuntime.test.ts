import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { AUTHORIZATION_ACTIONS } from "../../../shared/authorization/catalog";
import {
  decideAction,
  parseActionPolicy,
} from "../../../shared/authorization/policy";
import {
  authorizationDatabaseFixture,
  AUTH_ADMIN,
  AUTH_STAFF,
  AUTH_COMPANY_A,
  AUTH_COMPANY_B,
} from "../fixtures/authorizationDatabase";
import type {
  AuthorizationResource,
  AuthorizationSubject,
} from "../../../shared/authorization/types";

let db: PGlite;
const child = "10000000-0000-4000-8000-000000000004";
const outsider = "10000000-0000-4000-8000-000000000005";
const rootNode = "20000000-0000-4000-8000-000000000001";
const childNode = "20000000-0000-4000-8000-000000000002";
const read = "can_view_orders.1";
const edit = "can_view_orders.3";
const sql = (q: string, args: unknown[] = []) => db.query(q, args);
const scalar = async (q: string, args: unknown[] = []) =>
  Object.values((await sql(q, args)).rows[0] as Record<string, unknown>)[0];
const actor = (id: string) =>
  db.exec(
    `RESET ROLE;SELECT set_config('request.jwt.claim.sub','${id}',false);SET ROLE authenticated;`,
  );
const owner = () => db.exec("RESET ROLE");
const setRule = async (id: string, decision: string, scope: string) => {
  await owner();
  await sql(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
    [
      JSON.stringify({ version: 1, actions: { [id]: { decision, scope } } }),
      AUTH_STAFF,
    ],
  );
  await actor(AUTH_STAFF);
};
const decide = (
  id = read,
  company = AUTH_COMPANY_A,
  legacy = true,
  domain = true,
  legacyScope = true,
  owned: string | null = null,
  assigned: string[] = [],
) =>
  scalar(
    "SELECT public.authorization_decide(public.authorization_snapshot(),$1,$2,$3,$4,$5,$6,$7::uuid[])",
    [id, company, legacy, domain, legacyScope, owned, assigned],
  );

beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(
    readFileSync(
      "supabase/migrations/20290901010000_action_permissions_compatibility.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290901020000_action_permissions_runtime.sql",
      "utf8",
    ),
  );
  // Keep the all-actions parity check on the real additive catalog migration.
  // The original compatibility migration stays byte-identical.
  await db.exec(
    readFileSync(
      "supabase/migrations/20290903219900_action_permissions_work_report_catalog.sql",
      "utf8",
    ),
  );
  await sql("INSERT INTO profiles(id,company_id) VALUES($1,$2),($3,$4)", [
    child,
    AUTH_COMPANY_A,
    outsider,
    AUTH_COMPANY_B,
  ]);
  await sql(
    "INSERT INTO hr_profili(id,company_id,user_id,responsabile_id) VALUES($1,$2,$3,NULL),($4,$2,$5,$1)",
    [rootNode, AUTH_COMPANY_A, AUTH_STAFF, childNode, child],
  );
}, 60000);
afterAll(async () => {
  await db?.close();
});

describe("server per-action runtime and trusted scopes", () => {
  it("keeps stale operational rules stored while inheriting a later administrator role only in that company", async () => {
    await owner();
    await db.exec("BEGIN");
    try {
      const rule = JSON.stringify({
        version: 1,
        actions: { [read]: { decision: "deny", scope: "company" } },
      });
      await sql(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
        [rule, AUTH_STAFF],
      );
      await sql(
        "INSERT INTO multi_company_access VALUES($1,$2,'company_admin','active',NULL)",
        [AUTH_STAFF, AUTH_COMPANY_B],
      );
      await sql(
        "INSERT INTO staff_permissions(user_id,company_id,action_permissions,sola_lettura) VALUES($1,$2,$3::jsonb,true)",
        [AUTH_STAFF, AUTH_COMPANY_B, rule],
      );
      await actor(AUTH_STAFF);
      expect(await decide(read)).toMatchObject({
        allowed: false,
        reason: "explicit-deny",
      });
      expect(await decide(read, AUTH_COMPANY_B)).toEqual({
        allowed: true,
        reason: "legacy",
      });
      expect(await decide(read, AUTH_COMPANY_B, false)).toEqual({
        allowed: false,
        reason: "legacy",
      });
      await owner();
      await sql("UPDATE user_roles SET role='company_admin' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor(AUTH_STAFF);
      expect(await decide(read)).toEqual({ allowed: true, reason: "legacy" });
      await owner();
      expect(
        await scalar(
          "SELECT action_permissions FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
          [AUTH_STAFF, AUTH_COMPANY_A],
        ),
      ).toEqual(JSON.parse(rule));
      await sql("UPDATE user_roles SET role='company_staff' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await sql(
        "UPDATE multi_company_access SET access_role='company_staff' WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, AUTH_COMPANY_B],
      );
      await actor(AUTH_STAFF);
      expect(await decide(read)).toMatchObject({
        allowed: false,
        reason: "explicit-deny",
      });
      expect(await decide(read, AUTH_COMPANY_B)).toMatchObject({
        allowed: false,
        reason: "explicit-deny",
      });
    } finally {
      await owner();
      await db.exec("ROLLBACK");
      await actor(AUTH_STAFF);
    }
  });
  it("inherits every old allow/deny and scope result, including read-only field work", async () => {
    await actor(AUTH_STAFF);
    const rows = (
      await sql(
        `SELECT a->>'key' AS id,l,s,(public.authorization_decide(snapshot,a->>'key',$1,l,true,s)->>'allowed')::boolean AS allowed
    FROM (SELECT public.authorization_snapshot() snapshot) own_snapshot,
    LATERAL jsonb_array_elements((SELECT jsonb_agg(jsonb_build_object('key',key)) FROM jsonb_object_keys(snapshot->'actions') key)) a,
    (VALUES(true),(false)) legacy(l),(VALUES(true),(false)) scopes(s)`,
        [AUTH_COMPANY_A],
      )
    ).rows;
    expect(rows).toHaveLength(AUTHORIZATION_ACTIONS.length * 4);
    for (const row of rows as { l: boolean; s: boolean; allowed: boolean }[])
      expect(row.allowed).toBe(row.l && row.s);
  });
  it("does not disclose another staff policy or accept a caller-selected identity", async () => {
    const snapshot = (await scalar(
      "SELECT public.authorization_snapshot()",
    )) as { user_id: string; companies: Record<string, unknown> };
    expect(snapshot.user_id).toBe(AUTH_STAFF);
    expect(Object.keys(snapshot.companies)).toEqual([AUTH_COMPANY_A]);
    expect(await decide(read, AUTH_COMPANY_B)).toEqual({
      allowed: false,
      reason: "outside-company",
    });
    await expect(
      sql("SELECT private.authorization_branch_users($1,$2)", [
        AUTH_COMPANY_A,
        AUTH_ADMIN,
      ]),
    ).rejects.toThrow(/permission denied/);
  });
  it("preserves the already-authorized platform path without promoting a company admin", async () => {
    await actor(AUTH_ADMIN);
    expect(
      ((await decide(read, AUTH_COMPANY_B, true)) as { allowed: boolean })
        .allowed,
    ).toBe(false);
    await owner();
    await sql("INSERT INTO user_roles(user_id,role) VALUES($1,'super_admin')", [
      AUTH_ADMIN,
    ]);
    await actor(AUTH_ADMIN);
    expect(await decide(read, AUTH_COMPANY_B, true)).toEqual({
      allowed: true,
      reason: "legacy",
    });
    expect(
      ((await decide(read, AUTH_COMPANY_B, false)) as { allowed: boolean })
        .allowed,
    ).toBe(false);
    await owner();
    await sql(
      "DELETE FROM user_roles WHERE user_id=$1 AND role='super_admin'",
      [AUTH_ADMIN],
    );
    await actor(AUTH_STAFF);
  });
  it("takes a service actor only from the verified service path and ignores browser spoofing", async () => {
    await actor(AUTH_STAFF);
    await sql("SELECT set_config('request.headers',$1,false)", [
      JSON.stringify({ "x-commercial-actor": AUTH_ADMIN }),
    ]);
    expect(
      (
        (await scalar("SELECT public.authorization_snapshot()")) as {
          user_id: string;
        }
      ).user_id,
    ).toBe(AUTH_STAFF);
    await owner();
    await db.exec(
      "SELECT set_config('request.jwt.claim.sub','',false);SET ROLE service_role",
    );
    expect(
      (
        (await scalar("SELECT public.authorization_snapshot()")) as {
          user_id: string;
        }
      ).user_id,
    ).toBe(AUTH_ADMIN);
    await owner();
    await sql("SELECT set_config('request.headers','{}',false)");
    await actor(AUTH_STAFF);
  });
  it("limits a read-only preview to the requested company without impersonating the target", async () => {
    await owner();
    await sql(
      "INSERT INTO multi_company_access(user_id,company_id,access_role,status) VALUES($1,$2,'company_staff','active')",
      [AUTH_STAFF, AUTH_COMPANY_B],
    );
    await actor(AUTH_ADMIN);
    const preview = (await scalar(
      "SELECT public.authorization_preview_snapshot($1,$2)",
      [AUTH_COMPANY_A, AUTH_STAFF],
    )) as { user_id: string; companies: Record<string, unknown> };
    expect(preview.user_id).toBe(AUTH_STAFF);
    expect(Object.keys(preview.companies)).toEqual([AUTH_COMPANY_A]);
    expect(
      (
        (await scalar("SELECT public.authorization_snapshot()")) as {
          user_id: string;
        }
      ).user_id,
    ).toBe(AUTH_ADMIN);
    await expect(
      sql("SELECT public.authorization_preview_snapshot($1,$2)", [
        AUTH_COMPANY_B,
        AUTH_STAFF,
      ]),
    ).rejects.toThrow(/Non puoi/);
    await owner();
    await sql(
      "DELETE FROM multi_company_access WHERE user_id=$1 AND company_id=$2",
      [AUTH_STAFF, AUTH_COMPANY_B],
    );
    await actor(AUTH_STAFF);
  });
  it("makes an explicit denial effective without suppressing a sibling action", async () => {
    await setRule(edit, "deny", "legacy");
    expect(await decide(edit)).toEqual({
      allowed: false,
      reason: "explicit-deny",
    });
    expect(await decide(read)).toEqual({ allowed: true, reason: "legacy" });
  });
  it("preserves active accountant delegations and rechecks their status and operating mode", async () => {
    const firm = "30000000-0000-4000-8000-000000000001";
    await owner();
    await sql(
      "INSERT INTO accountant_firm_members(firm_id,user_id,status) VALUES($1,$2,'active')",
      [firm, AUTH_STAFF],
    );
    await sql(
      "INSERT INTO accountant_company_access(firm_id,company_id,status,access_mode) VALUES($1,$2,'active','read_only')",
      [firm, AUTH_COMPANY_B],
    );
    await actor(AUTH_STAFF);
    const current = (await scalar(
      "SELECT public.authorization_snapshot()",
    )) as { companies: Record<string, { read_only: boolean }> };
    expect(current.companies[AUTH_COMPANY_B].read_only).toBe(true);
    expect(await decide(read, AUTH_COMPANY_B, true)).toEqual({
      allowed: true,
      reason: "legacy",
    });
    await owner();
    await sql(
      "UPDATE accountant_company_access SET access_mode='operational' WHERE firm_id=$1",
      [firm],
    );
    await actor(AUTH_STAFF);
    expect(
      (
        (await scalar(
          "SELECT public.authorization_snapshot()",
        )) as typeof current
      ).companies[AUTH_COMPANY_B].read_only,
    ).toBe(false);
    await owner();
    await sql(
      "UPDATE accountant_company_access SET status='suspended' WHERE firm_id=$1",
      [firm],
    );
    await actor(AUTH_STAFF);
    expect(
      (
        (await scalar(
          "SELECT public.authorization_snapshot()",
        )) as typeof current
      ).companies[AUTH_COMPANY_B],
    ).toBeUndefined();
    expect(
      ((await decide(read, AUTH_COMPANY_B)) as { allowed: boolean }).allowed,
    ).toBe(false);
    await owner();
    await sql("DELETE FROM accountant_company_access WHERE firm_id=$1", [firm]);
    await sql("DELETE FROM accountant_firm_members WHERE firm_id=$1", [firm]);
    await actor(AUTH_STAFF);
  });
  it("refuses positive rules before their domain binding is ready", async () => {
    await setRule(read, "allow", "company");
    expect(await decide(read)).toEqual({
      allowed: false,
      reason: "unavailable-action",
    });
    await owner();
    await db.exec(
      `UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company','branch','assigned','own']`,
    );
  });
  it("enforces immutable tenant/domain/read-only constraints on positive grants", async () => {
    await setRule(edit, "allow", "company");
    expect(await decide(edit, AUTH_COMPANY_A, false)).toEqual({
      allowed: true,
      reason: "explicit-allow",
    });
    expect(await decide(edit, AUTH_COMPANY_B)).toEqual({
      allowed: false,
      reason: "outside-company",
    });
    expect(await decide(edit, AUTH_COMPANY_A, true, false)).toEqual({
      allowed: false,
      reason: "domain-constraint",
    });
    await owner();
    await sql(
      "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1",
      [AUTH_STAFF],
    );
    await actor(AUTH_STAFF);
    expect(await decide(edit)).toEqual({ allowed: false, reason: "read-only" });
    await setRule("chat_team.3", "allow", "own");
    expect(
      await decide("chat_team.3", AUTH_COMPANY_A, true, true, true, AUTH_STAFF),
    ).toEqual({ allowed: true, reason: "explicit-allow" });
    await owner();
    await sql(
      "UPDATE staff_permissions SET sola_lettura=false WHERE user_id=$1",
      [AUTH_STAFF],
    );
  });
  it("separates ownership, direct assignment and hierarchy with actual HR edges", async () => {
    await setRule(read, "allow", "own");
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, child)) as {
          allowed: boolean;
        }
      ).allowed,
    ).toBe(false);
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, AUTH_STAFF)) as {
          allowed: boolean;
        }
      ).allowed,
    ).toBe(true);
    await setRule(read, "allow", "assigned");
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, null, [
          child,
        ])) as { allowed: boolean }
      ).allowed,
    ).toBe(false);
    await setRule(read, "allow", "branch");
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, null, [
          child,
        ])) as { allowed: boolean }
      ).allowed,
    ).toBe(true);
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, null, [
          outsider,
        ])) as { allowed: boolean }
      ).allowed,
    ).toBe(false);
  });
  it("fails closed for cyclic or duplicate HR identities without rewriting the organization", async () => {
    await owner();
    await sql("UPDATE hr_profili SET responsabile_id=$1 WHERE id=$2", [
      childNode,
      rootNode,
    ]);
    await actor(AUTH_STAFF);
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, null, [
          child,
        ])) as { allowed: boolean }
      ).allowed,
    ).toBe(false);
    await owner();
    await sql("UPDATE hr_profili SET responsabile_id=NULL WHERE id=$1", [
      rootNode,
    ]);
    await sql("INSERT INTO hr_profili(company_id,user_id) VALUES($1,$2)", [
      AUTH_COMPANY_A,
      AUTH_STAFF,
    ]);
    await actor(AUTH_STAFF);
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, null, [
          child,
        ])) as { allowed: boolean }
      ).allowed,
    ).toBe(false);
    await owner();
    await sql("DELETE FROM hr_profili WHERE user_id=$1 AND id<>$2", [
      AUTH_STAFF,
      rootNode,
    ]);
  });
  it("stops branch grants when someone moves out or loses company membership", async () => {
    await owner();
    await sql("UPDATE hr_profili SET responsabile_id=NULL WHERE id=$1", [
      childNode,
    ]);
    await actor(AUTH_STAFF);
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, null, [
          child,
        ])) as { allowed: boolean }
      ).allowed,
    ).toBe(false);
    await owner();
    await sql("UPDATE hr_profili SET responsabile_id=$1 WHERE id=$2", [
      rootNode,
      childNode,
    ]);
    await sql("UPDATE profiles SET company_id=$1 WHERE id=$2", [
      AUTH_COMPANY_B,
      child,
    ]);
    await actor(AUTH_STAFF);
    expect(
      (
        (await decide(read, AUTH_COMPANY_A, false, true, true, null, [
          child,
        ])) as { allowed: boolean }
      ).allowed,
    ).toBe(false);
    await owner();
    await sql("UPDATE profiles SET company_id=$1 WHERE id=$2", [
      AUTH_COMPANY_A,
      child,
    ]);
  });
  it("rejects blocked/anonymous actors, even if they formerly had a policy", async () => {
    await owner();
    await sql("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_STAFF]);
    await actor(AUTH_STAFF);
    const blocked = (await scalar(
      "SELECT public.authorization_snapshot()",
    )) as { blocked: boolean };
    expect(blocked.blocked).toBe(true);
    expect(((await decide()) as { allowed: boolean }).allowed).toBe(false);
    await owner();
    await sql("UPDATE profiles SET is_blocked=false WHERE id=$1", [AUTH_STAFF]);
    await actor("");
    expect(
      (
        (await scalar("SELECT public.authorization_snapshot()")) as {
          blocked: boolean;
        }
      ).blocked,
    ).toBe(true);
  });
  it("keeps company access expiry effective and allows no forged-snapshot RLS bypass", async () => {
    await owner();
    await sql(
      `INSERT INTO multi_company_access(user_id,company_id,access_role,status,expires_at) VALUES($1,$2,'company_staff','active',now()-interval '1 minute')`,
      [AUTH_STAFF, AUTH_COMPANY_B],
    );
    await db.exec(`CREATE TABLE protected_document(id int,company_id uuid,owner_id uuid,private_content boolean);
   INSERT INTO protected_document VALUES(1,'${AUTH_COMPANY_A}','${AUTH_STAFF}',false),(2,'${AUTH_COMPANY_B}','${outsider}',false),(3,'${AUTH_COMPANY_A}','${outsider}',true);
   ALTER TABLE protected_document ENABLE ROW LEVEL SECURITY;GRANT SELECT ON protected_document TO authenticated;
   CREATE POLICY action_contract ON protected_document FOR SELECT TO authenticated USING(public.authorization_allowed((SELECT public.authorization_snapshot()),'${read}',company_id,true,NOT private_content,true,owner_id));`);
    await setRule(read, "allow", "company");
    expect(await scalar("SELECT count(*)::int FROM protected_document")).toBe(
      1,
    );
    // A freely callable pure decision over fake data changes no resource policy.
    const forged = (await scalar(
      "SELECT public.authorization_snapshot()",
    )) as Record<string, unknown>;
    forged.user_id = outsider;
    await sql(
      "SELECT public.authorization_decide($1::jsonb,$2,$3,true,true,true)",
      [JSON.stringify(forged), read, AUTH_COMPANY_A],
    );
    expect(await scalar("SELECT count(*)::int FROM protected_document")).toBe(
      1,
    );
  });
  it("agrees with the shared client decision for all catalog actions and scopes", async () => {
    await setRule(read, "allow", "branch");
    const snapshot = (await scalar(
      "SELECT public.authorization_snapshot()",
    )) as { companies: Record<string, { policy: unknown }> };
    const subject: AuthorizationSubject = {
      companyId: AUTH_COMPANY_A,
      userId: AUTH_STAFF,
      role: "company_staff",
      blocked: false,
      readOnly: false,
      legacyAllowed: false,
    };
    const resource: AuthorizationResource = {
      companyId: AUTH_COMPANY_A,
      domainAllowed: true,
      legacyScopeAllowed: true,
      ownerUserId: AUTH_STAFF,
      assignedUserIds: [child],
      branchUserIds: [child],
    };
    const cases = AUTHORIZATION_ACTIONS.flatMap((action) =>
      (["inherit", "deny", "allow"] as const).flatMap((decision) =>
        (["legacy", "company", "own", "assigned", "branch"] as const).map(
          (scope) => ({ id: action.id, decision, scope }),
        ),
      ),
    );
    const rows = (
      await sql(
        `SELECT c.id,c.decision,c.scope,public.authorization_decide(jsonb_set($1::jsonb,ARRAY['companies',$2,'policy'],jsonb_build_object('version',1,'actions',jsonb_build_object(c.id,jsonb_build_object('decision',c.decision,'scope',c.scope)))) ,c.id,$2::uuid,false,true,true,$3::uuid,ARRAY[$4::uuid]) AS result
    FROM jsonb_to_recordset($5::jsonb) c(id text,decision text,scope text)`,
        [
          JSON.stringify(snapshot),
          AUTH_COMPANY_A,
          AUTH_STAFF,
          child,
          JSON.stringify(cases),
        ],
      )
    ).rows as {
      id: string;
      decision: string;
      scope: string;
      result: { allowed: boolean; reason: string };
    }[];
    expect(rows).toHaveLength(AUTHORIZATION_ACTIONS.length * 15);
    for (const row of rows) {
      const policy = parseActionPolicy({
        version: 1,
        actions: { [row.id]: { decision: row.decision, scope: row.scope } },
      });
      expect(row.result).toEqual(
        decideAction(row.id, policy, subject, resource),
      );
    }
  }, 30000);
});
