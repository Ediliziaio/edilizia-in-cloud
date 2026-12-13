import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_COMPANY_A as A,
  AUTH_ADMIN,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import { authorizationLegacyTriggerFixture } from "../fixtures/authorizationLegacyTrigger";
import baseline from "../fixtures/authorization-legacy-snapshots.json";
import current from "../fixtures/authorization-current-snapshots.json";
import { DEFAULT_PERMISSIONS } from "@/components/users/permissionsDefaults";
let db: PGlite;
const migration = () =>
  readFileSync(
    "supabase/migrations/20290911060000_action_permissions_preserve_inherited.sql",
    "utf8",
  );
const value = async (sql: string, args: unknown[] = []) =>
  Object.values(
    (await db.query(sql, args)).rows[0] as Record<string, unknown>,
  )[0];
const legacy = () =>
  value(
    "SELECT to_jsonb(s)-ARRAY['action_permissions','action_permissions_revision','updated_at'] FROM staff_permissions s WHERE user_id=$1 AND company_id=$2",
    [U, A],
  );
const isolated = (fn: () => Promise<void>) => async () => {
  await db.exec("BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("RESET ROLE;ROLLBACK");
  }
};
const save = async (
  patch: Record<string, unknown>,
  actions: Record<string, unknown>,
) => {
  const revision = await value(
    "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
    [U, A],
  );
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [
    AUTH_ADMIN,
  ]);
  await db.exec("SET ROLE authenticated");
  try {
    return await value(
      "SELECT authorization_save_user($1,$2,$3,$4::jsonb,$5::jsonb)",
      [A, U, revision, JSON.stringify(patch), JSON.stringify(actions)],
    );
  } finally {
    await db.exec("RESET ROLE");
  }
};
const drift = async () => {
  // A possible old import/service shape. Only the synthetic fixture bypasses
  // normalization to prove metadata changes cannot silently rewrite it.
  await db.exec(
    "ALTER TABLE staff_permissions DISABLE TRIGGER trg_permessi_modifica_segue_visibilita",
  );
  await db.query(
    "UPDATE staff_permissions SET can_edit_marketing=true,can_edit_marketing_contacts=false,can_edit_marketing_opportunities=false WHERE user_id=$1",
    [U],
  );
  await db.exec(
    "ALTER TABLE staff_permissions ENABLE TRIGGER trg_permessi_modifica_segue_visibilita",
  );
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  await db.exec(authorizationLegacyTriggerFixture());
  for (const [v, n] of [
    ["010000", "compatibility"],
    ["020000", "runtime"],
    ["030000", "delegation"],
    ["040000", "resource_bindings"],
    ["060000", "preserve_inherited"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20290911${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  // Attivazione solo sulla fixture isolata, dopo il controllo a freddo.
  await db.exec("DO $test$ BEGIN IF EXISTS (SELECT 1 FROM private.authorization_actions WHERE binding_ready) THEN RAISE EXCEPTION 'Premature activation'; END IF; END $test$; UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'trasversale.1.%';");
}, 60000);
afterAll(async () => {
  await db?.close();
});
describe("actual historical normalization trigger and metadata-only saves", () => {
  const cohorts: {
    name: string;
    cases: { sample: number; permissions: Record<string, unknown> }[];
  }[] = [
    { name: "initial 120 shapes /250 permission rows", cases: baseline.cases },
    {
      name: "fresh 118 shapes /247 permission rows, including SampleTenant",
      cases: current.cases,
    },
  ];
  for (const cohort of cohorts)
    it(
      `preserves every coarse value in ${cohort.name} after an actual RPC save`,
      isolated(async () => {
        const keys = Object.keys(DEFAULT_PERMISSIONS)
          .map((k) => '"' + k + '"')
          .join(",");
        for (const sample of cohort.cases) {
          await db.exec(
            "ALTER TABLE staff_permissions DISABLE TRIGGER trg_permessi_modifica_segue_visibilita",
          );
          await db.query(
            `UPDATE staff_permissions s SET (${keys})=(SELECT ${keys} FROM jsonb_populate_record(NULL::staff_permissions,$1::jsonb)),action_permissions=NULL WHERE user_id=$2 AND company_id=$3`,
            [
              JSON.stringify({ ...DEFAULT_PERMISSIONS, ...sample.permissions }),
              U,
              A,
            ],
          );
          await db.exec(
            "ALTER TABLE staff_permissions ENABLE TRIGGER trg_permessi_modifica_segue_visibilita",
          );
          const before = await legacy();
          await save(
            {},
            { "trasversale.1.1": { decision: "deny", scope: "company" } },
          );
          expect(await legacy(), `configuration ${sample.sample}`).toEqual(
            before,
          );
        }
        expect(
          await value(
            "SELECT count(*)::int FROM authorization_permission_audit a WHERE EXISTS(SELECT 1 FROM jsonb_object_keys(a.changes) k WHERE k<>'action_permissions')",
          ),
        ).toBe(0);
      }),
      15000,
    );
  it("keeps the original function attributes and ACL", async () => {
    expect(
      await value(
        "SELECT prosecdef FROM pg_proc WHERE oid='public.permessi_modifica_segue_visibilita()'::regprocedure",
      ),
    ).toBe(false);
    for (const role of ["anon", "authenticated"])
      expect(
        await value(
          "SELECT has_function_privilege($1,'public.permessi_modifica_segue_visibilita()','EXECUTE')",
          [role],
        ),
      ).toBe(false);
    expect(
      await value(
        "SELECT has_function_privilege('service_role','public.permessi_modifica_segue_visibilita()','EXECUTE')",
      ),
    ).toBe(true);
  });
  it(
    "preserves every coarse column when adding and removing an action override",
    isolated(async () => {
      await drift();
      const before = await legacy();
      await save(
        {},
        { "trasversale.1.1": { decision: "deny", scope: "company" } },
      );
      expect(await legacy()).toEqual(before);
      await save(
        {},
        { "trasversale.1.1": { decision: "inherit", scope: "legacy" } },
      );
      expect(await legacy()).toEqual(before);
    }),
  );
  it(
    "does not run normalization or audit for an unchanged draft",
    isolated(async () => {
      await drift();
      const before = await legacy();
      expect(await save({}, {})).toMatchObject({ changed: false });
      expect(await legacy()).toEqual(before);
      expect(
        await value("SELECT count(*)::int FROM authorization_permission_audit"),
      ).toBe(0);
    }),
  );
  it(
    "still normalizes an intentional coarse edit even when action metadata also changes",
    isolated(async () => {
      await drift();
      await save(
        { can_view_orders: false },
        { "trasversale.1.1": { decision: "deny", scope: "company" } },
      );
      expect(
        await value(
          "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",
          [U],
        ),
      ).toBe(false);
      expect(
        await value(
          "SELECT can_edit_marketing FROM staff_permissions WHERE user_id=$1",
          [U],
        ),
      ).toBe(false);
    }),
  );
  it(
    "keeps readonly protection and the original insert behavior",
    isolated(async () => {
      await save({ sola_lettura: true }, {});
      expect(
        await value(
          "SELECT can_edit_orders OR can_manage_payments OR can_edit_settings_orders FROM staff_permissions WHERE user_id=$1",
          [U],
        ),
      ).toBe(false);
      await db.query(
        "DELETE FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await db.query(
        "INSERT INTO staff_permissions(user_id,company_id,can_view_orders) VALUES($1,$2,true)",
        [U, A],
      );
      expect(
        await value(
          "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",
          [U],
        ),
      ).toBe(true);
    }),
  );
  it("is idempotent and refuses an unknown predecessor instead of patching blindly", async () => {
    const before = await value(
      "SELECT md5(prosrc) FROM pg_proc WHERE oid='public.permessi_modifica_segue_visibilita()'::regprocedure",
    );
    await db.exec(migration());
    expect(
      await value(
        "SELECT md5(prosrc) FROM pg_proc WHERE oid='public.permessi_modifica_segue_visibilita()'::regprocedure",
      ),
    ).toBe(before);
    await db.exec(
      "CREATE OR REPLACE FUNCTION public.permessi_modifica_segue_visibilita() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$BEGIN RETURN NEW;END$$",
    );
    await expect(db.exec(migration())).rejects.toThrow(
      /trigger precedente è cambiato/,
    );
    await db.exec("ROLLBACK");
  });
});
