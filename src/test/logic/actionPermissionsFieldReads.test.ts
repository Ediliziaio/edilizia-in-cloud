import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
  AUTH_ADMIN,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import {
  authorizationFieldFixture,
  authorizationFieldReadFixture,
} from "../fixtures/authorizationField";
let db: PGlite;
const O = "60000000-0000-4000-8000-000000000001",
  F = "60000000-0000-4000-8000-000000000002",
  F2 = "60000000-0000-4000-8000-000000000003",
  E = "60000000-0000-4000-8000-000000000004";
const q = (sql: string, args: unknown[] = []) => db.query(sql, args);
const val = async (sql: string, args: unknown[] = []) =>
  Object.values((await q(sql, args)).rows[0] as Record<string, unknown>)[0];
const owner = () => db.exec("RESET ROLE");
const actor = async (id = U) => {
  await owner();
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec("SET ROLE authenticated");
};
const read = () =>
  val("SELECT public.authorization_field_phases($1)", [O]) as Promise<
    Record<string, unknown>[]
  >;
const rejectsRead = async () => {
  await db.exec("SAVEPOINT field_rejection");
  await expect(read()).rejects.toMatchObject({
    code: "42501",
    message: expect.stringMatching(/Non puoi consultare/),
  });
  await db.exec(
    "ROLLBACK TO SAVEPOINT field_rejection;RELEASE SAVEPOINT field_rejection",
  );
};
const isolated = (fn: () => Promise<void>) => async () => {
  await owner();
  await db.exec("BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK");
    await owner();
  }
};
const override = async (
  decision = "allow",
  scope = "assigned",
  ready = true,
) => {
  await owner();
  await q(
    "UPDATE private.authorization_actions SET binding_ready=$1,scope_options=ARRAY['assigned'] WHERE action_id='trasversale.5.2'",
    [ready],
  );
  await q(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: { "trasversale.5.2": { decision, scope } },
      }),
      U,
      A,
    ],
  );
  await actor();
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  await db.exec(authorizationFieldFixture);
  for (const [v, n] of [
    ["010000", "compatibility"],
    ["020000", "runtime"],
    ["050000", "field_scopes"],
    ["070000", "field_reads"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20290809${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [U]);
  await q("INSERT INTO orders(id,company_id) VALUES($1,$2)", [O, A]);
  await q(
    "INSERT INTO order_work_phases(id,company_id,order_id,name,position,importo_venduto) VALUES($1,$3,$4,$5,0,12345),($2,$3,$4,$6,1,67890)",
    [F, F2, A, O, "Fase assegnata", "Altra fase"],
  );
  await q("INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)", [
    E,
    A,
    U,
  ]);
  await q(
    "INSERT INTO order_employees(order_id,employee_id,phase_id) VALUES($1,$2,$3)",
    [O, E, F],
  );
  await q(
    "INSERT INTO order_campo_assignments(company_id,order_id,user_id,da_lavori) VALUES($1,$2,$3,true)",
    [A, O, U],
  );
  await db.exec(authorizationFieldReadFixture);
  await q(
    "INSERT INTO private.authorization_test_field_source VALUES($1,true),($2,true)",
    [A, B],
  );
}, 60000);
afterAll(async () => {
  await db?.close();
});

describe("minimal field read facade before complete binding activation", () => {
  it(
    "inherits the exact existing RLS-visible phase set without narrowing old phase-derived assignments",
    isolated(async () => {
      await actor();
      expect((await read()).map((r) => r.id)).toEqual([F, F2]);
      expect(
        await val("SELECT public.authorization_field_phase_override($1)", [O]),
      ).toBeNull();
    }),
  );
  it(
    "keeps an inherited source denial instead of replacing it with a coarse module permission",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await actor();
      expect(await read()).toEqual([]);
    }),
  );
  it(
    "does not activate a saved positive rule while the resource contract is unready",
    isolated(async () => {
      await override("allow", "assigned", false);
      await rejectsRead();
    }),
  );
  it(
    "uses the authoritative assigned phase and returns only operational fields",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await override();
      const rows = await read();
      expect(rows).toHaveLength(1);
      expect(rows[0].id).toBe(F);
      expect(Object.keys(rows[0]).sort()).toEqual(
        ["id", "name", "status", "percentuale", "end_date"].sort(),
      );
      expect(rows[0]).not.toHaveProperty("importo_venduto");
    }),
  );
  it(
    "includes all operational phases for a genuine whole-order assignment",
    isolated(async () => {
      await q("UPDATE order_campo_assignments SET da_lavori=false");
      await override();
      expect((await read()).map((r) => r.id)).toEqual([F, F2]);
    }),
  );
  it(
    "rechecks assignment removal despite a stale materialized site access",
    isolated(async () => {
      await override();
      await owner();
      await q("DELETE FROM order_employees");
      await actor();
      await rejectsRead();
    }),
  );
  it(
    "does not turn a read grant into an office entry or an unrelated company grant",
    isolated(async () => {
      await override();
      await owner();
      await q("UPDATE user_roles SET role='company_staff' WHERE user_id=$1", [
        U,
      ]);
      await actor();
      await rejectsRead();
      await owner();
      await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [U]);
      await q("UPDATE profiles SET company_id=$1 WHERE id=$2", [B, U]);
      await actor();
      await rejectsRead();
    }),
  );
  it(
    "rechecks a blocked account and denies arbitrary unsupported scopes",
    isolated(async () => {
      await override();
      await owner();
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await rejectsRead();
      await owner();
      await q("UPDATE profiles SET is_blocked=false WHERE id=$1", [U]);
      await override("allow", "company");
      await rejectsRead();
    }),
  );
  it(
    "does not apply an inherited operational denial to a later administrator promotion",
    isolated(async () => {
      await override("deny");
      await rejectsRead();
      await owner();
      await q("UPDATE user_roles SET role='company_admin' WHERE user_id=$1", [
        U,
      ]);
      await actor();
      expect((await read()).map((r) => r.id)).toEqual([F, F2]);
    }),
  );
  it(
    "retains the original office administrator read path without an operational grant",
    isolated(async () => {
      await actor(AUTH_ADMIN);
      expect((await read()).map((r) => r.id)).toEqual([F, F2]);
    }),
  );
  it("does not offer an actor parameter or any data-changing function", async () => {
    await owner();
    expect(
      await val(
        "SELECT prosecdef FROM pg_proc WHERE oid='public.authorization_field_phases(uuid)'::regprocedure",
      ),
    ).toBe(false);
    expect(
      await val(
        "SELECT has_function_privilege('anon','public.authorization_field_phases(uuid)','EXECUTE')",
      ),
    ).toBe(false);
    expect(
      await val(
        "SELECT has_function_privilege('service_role','public.authorization_field_phase_override(uuid)','EXECUTE')",
      ),
    ).toBe(false);
    expect(
      await val(
        "SELECT binding_ready FROM private.authorization_actions WHERE action_id='trasversale.5.2'",
      ),
    ).toBe(false);
  });
});
