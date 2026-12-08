import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import { authorizationLegacyTriggerFixture } from "../fixtures/authorizationLegacyTrigger";
import {
  authorizationFieldFixture,
  authorizationFieldReadFixture,
  authorizationFieldLegacyPhaseReaderFixture,
  authorizationFieldLegacyQuantityReaderFixture,
  authorizationFieldLegacyRoleReaderFixture,
} from "../fixtures/authorizationField";
import { authorizationFieldStateFixture } from "../fixtures/authorizationFieldState";
import { authorizationFieldReportFixture } from "../fixtures/authorizationFieldReports";
import {
  authorizationFieldRollupFenceFixture,
  authorizationFieldNativeRollupFixture,
} from "../fixtures/authorizationFieldRollup";
const O = "af180000-0000-4000-8000-000000000001",
  F = "af180000-0000-4000-8000-000000000002",
  S = "af180000-0000-4000-8000-000000000003",
  E = "af180000-0000-4000-8000-000000000004",
  ROOT = "af180000-0000-4000-8000-000000000005",
  OTHER = "af180000-0000-4000-8000-000000000006",
  PIPE = "af180000-0000-4000-8000-000000000007";
let db: PGlite;
let reproduced: unknown;
let originalGuard: unknown;
const q = (sql: string, args: unknown[] = []) => db.query(sql, args);
const val = async (sql: string, args: unknown[] = []) =>
  Object.values((await q(sql, args)).rows[0] as Record<string, unknown>)[0];
const owner = () => db.exec("RESET ROLE");
const actor = async () => {
  await owner();
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
  await db.exec("SET LOCAL ROLE authenticated");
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
const state = (complete = true) =>
  q("SELECT public.authorization_field_state_command('subphase',$1,$2)", [
    S,
    complete,
  ]);
const denied = async (fn: () => Promise<unknown>, code = "42501") => {
  await db.exec("SAVEPOINT denial");
  await expect(fn()).rejects.toMatchObject({ code });
  await db.exec("ROLLBACK TO SAVEPOINT denial;RELEASE SAVEPOINT denial");
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    authorizationDatabaseFixture() +
      authorizationLocationsFixture +
      authorizationFieldFixture +
      authorizationFieldReadFixture +
      authorizationLegacyTriggerFixture() +
      authorizationFieldLegacyPhaseReaderFixture +
      authorizationFieldLegacyQuantityReaderFixture +
      authorizationFieldLegacyRoleReaderFixture +
      authorizationFieldStateFixture +
      authorizationFieldReportFixture +
      authorizationFieldRollupFenceFixture,
  );
  for (const [v, n] of [
    ["010000", "compatibility"],
    ["020000", "runtime"],
    ["030000", "delegation"],
    ["040000", "resource_bindings"],
    ["050000", "field_scopes"],
    ["060000", "preserve_inherited"],
    ["070000", "field_reads"],
    ["080000", "field_children"],
    ["090000", "field_assignment_batch"],
    ["100000", "field_progress_reads"],
    ["110000", "field_progress_children"],
    ["120000", "field_existing_phase_rpc"],
    ["130000", "field_existing_quantities_rpc"],
    ["140000", "field_existing_role_rpc"],
    ["150000", "field_raw_reads"],
    ["160000", "field_state_commands"],
    ["170000", "field_report_scope"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20290809${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  await db.exec(authorizationFieldNativeRollupFixture);
  await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [U]);
  await q(
    "INSERT INTO orders(id,company_id,commercial_pipeline_id,description,percentuale_avanzamento) VALUES($1,$4,$5,$6,0),($2,$4,$5,$6,0),($3,$4,$5,$6,0)",
    [O, ROOT, OTHER, A, PIPE, "Unchanged description"],
  );
  await q(
    "INSERT INTO order_work_phases(id,company_id,order_id,status) VALUES($1,$2,$3,'in_corso')",
    [F, A, O],
  );
  await q(
    "INSERT INTO order_work_subphases(id,phase_id,name) VALUES($1,$2,$3)",
    [S, F, "Assigned work"],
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
  await q(
    "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7')",
  );
  await q(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: Object.fromEntries(
          ["2", "3", "4", "7"].map((n) => [
            "trasversale.5." + n,
            { decision: "allow", scope: "assigned" },
          ]),
        ),
      }),
      U,
      A,
    ],
  );
  await q(
    "INSERT INTO private.authorization_test_field_source(company_id,visible,children_visible) VALUES($1,false,false)",
    [A],
  );
  await db.exec(
    "ALTER TABLE orders ENABLE ROW LEVEL SECURITY;GRANT SELECT,UPDATE,INSERT ON orders TO authenticated;CREATE POLICY native_order_tenant ON orders FOR ALL TO authenticated USING(company_id=public.get_my_company_id() AND NOT public.utente_bloccato()) WITH CHECK(company_id=public.get_my_company_id() AND NOT public.utente_bloccato());",
  );
  originalGuard = await val(
    "SELECT jsonb_build_object('body',md5(prosrc),'acl',proacl::text,'owner',proowner,'definer',prosecdef) FROM pg_proc WHERE oid='private.commercial_scope_guard()'::regprocedure",
  );
  await db.exec("BEGIN");
  await actor();
  try {
    await state();
  } catch (error) {
    reproduced = {
      code: (error as { code: string }).code,
      message: (error as Error).message,
    };
  }
  await db.exec("ROLLBACK");
  await owner();
  await db.exec(
    readFileSync(
      "supabase/migrations/20290901180000_action_permissions_field_progress_rollup.sql",
      "utf8",
    ),
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});
describe("owned field state and the native order rollup", () => {
  it.each([true, false])(
    "preserves the native checkbox behavior and protected measurement basis when complete=%s",
    async (complete) => {
      await isolated(async () => {
        // The new state grant is not a measurement/ledger command. Preserve the
        // native checkbox contract; do not silently invent movements, change
        // the frozen contract basis or add a new denial to inherited workflows.
        await q("UPDATE orders SET commercial_pipeline_id=NULL WHERE id=$1", [
          O,
        ]);
        await q(
          "UPDATE private.authorization_test_field_source SET visible=true,children_visible=true WHERE company_id=$1",
          [A],
        );
        const outcomes = [];
        for (const explicit of [false, true]) {
          await owner();
          await q(
            "UPDATE order_work_subphases SET a_movimenti=true,modo_avanzamento='quantita',quantita_contratto=10,unita_contratto='m²',quantita_fatta=4,fatta=$2,percentuale=$3 WHERE id=$1",
            [S, !complete, complete ? 40 : 100],
          );
          await q(
            "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
            [
              explicit
                ? JSON.stringify({
                    version: 1,
                    actions: Object.fromEntries(
                      ["2", "3", "4", "7"].map((n) => [
                        "trasversale.5." + n,
                        { decision: "allow", scope: "assigned" },
                      ]),
                    ),
                  })
                : null,
              U,
              A,
            ],
          );
          await actor();
          await state(complete);
          await owner();
          outcomes.push(
            (
              await q(
                "SELECT fatta,percentuale,quantita_fatta,a_movimenti,modo_avanzamento,quantita_contratto,unita_contratto,fatta_da FROM order_work_subphases WHERE id=$1",
                [S],
              )
            ).rows[0],
          );
        }
        expect(outcomes[1]).toEqual(outcomes[0]);
        expect(outcomes[1]).toMatchObject({
          a_movimenti: true,
          modo_avanzamento: "quantita",
          quantita_contratto: "10",
          quantita_fatta: "4",
          unita_contratto: "m²",
        });
      })();
    },
  );
  it("reproduces the original internal CRM source denial before the fix", () => {
    expect(reproduced).toEqual({
      code: "42501",
      message: "Commercial source scope denied",
    });
  });
  it(
    "completes the assigned child, native parent and derived order percentage",
    isolated(async () => {
      await actor();
      await state();
      await owner();
      expect(
        (
          await q(
            "SELECT fatta,percentuale,fatta_da FROM order_work_subphases WHERE id=$1",
            [S],
          )
        ).rows,
      ).toEqual([{ fatta: true, percentuale: 100, fatta_da: U }]);
      expect(
        (
          await q(
            "SELECT status,percentuale FROM order_work_phases WHERE id=$1",
            [F],
          )
        ).rows,
      ).toEqual([{ status: "completata", percentuale: 100 }]);
      expect(
        await val("SELECT percentuale_avanzamento FROM orders WHERE id=$1", [
          O,
        ]),
      ).toBe(100);
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "reopens the real chain without leaving a reusable write context",
    isolated(async () => {
      await actor();
      await state();
      await state(false);
      await owner();
      expect(
        await val("SELECT percentuale_avanzamento FROM orders WHERE id=$1", [
          O,
        ]),
      ).toBe(0);
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "keeps both native and scoped access denied on another unassigned order",
    isolated(async () => {
      await actor();
      await denied(() =>
        q("UPDATE orders SET percentuale_avanzamento=90 WHERE id=$1", [OTHER]),
      );
    }),
  );
  it(
    "does not authorize a manual percentage edit before or after a legitimate command",
    isolated(async () => {
      await actor();
      await denied(() =>
        q("UPDATE orders SET percentuale_avanzamento=17 WHERE id=$1", [O]),
      );
      await state();
      await denied(() =>
        q("UPDATE orders SET percentuale_avanzamento=17 WHERE id=$1", [O]),
      );
    }),
  );
  it(
    "retains the native tuple conflict when the same SQL statement rewrites its updated order",
    isolated(async () => {
      await actor();
      await denied(
        () =>
          q(
            "WITH done AS MATERIALIZED(SELECT public.authorization_field_state_command('subphase',$1,true)) UPDATE orders SET percentuale_avanzamento=17 FROM done WHERE id=$2",
            [S, O],
          ),
        "27000",
      );
      await owner();
      expect(
        await val("SELECT fatta FROM order_work_subphases WHERE id=$1", [S]),
      ).toBe(false);
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "closes the private context before a same-statement manual edit of an unchanged ancestor",
    isolated(async () => {
      await owner();
      await q("UPDATE orders SET commessa_generale_id=$1 WHERE id=$2", [
        ROOT,
        O,
      ]);
      await q("UPDATE orders SET percentuale_avanzamento=100 WHERE id=$1", [
        ROOT,
      ]);
      await actor();
      await denied(() =>
        q(
          "WITH done AS MATERIALIZED(SELECT public.authorization_field_state_command('subphase',$1,true)) UPDATE orders SET description='Manual ancestor edit' FROM done WHERE id=$2",
          [S, ROOT],
        ),
      );
      await owner();
      expect(
        await val("SELECT fatta FROM order_work_subphases WHERE id=$1", [S]),
      ).toBe(false);
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "rejects an unrelated native callback write even while the genuine context is active",
    isolated(async () => {
      await owner();
      await db.exec(`CREATE FUNCTION pg_temp.field_unrelated_write() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$BEGIN UPDATE public.orders SET description='Unrelated callback' WHERE id=NEW.order_id;RETURN NEW;END$$;
    CREATE TRIGGER zz_unrelated_native_write BEFORE UPDATE ON order_work_phases FOR EACH ROW EXECUTE FUNCTION pg_temp.field_unrelated_write();`);
      await actor();
      await denied(() => state());
      await owner();
      expect(
        await val("SELECT fatta FROM order_work_subphases WHERE id=$1", [S]),
      ).toBe(false);
      expect(await val("SELECT description FROM orders WHERE id=$1", [O])).toBe(
        "Unchanged description",
      );
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "does not accept an invented progress GUC or backend header",
    isolated(async () => {
      await actor();
      await q(
        "SELECT set_config('authorization.field_progress','true',true),set_config('request.headers','{\"x-field-progress\":true}',true)",
      );
      await denied(() =>
        q("UPDATE orders SET percentuale_avanzamento=90 WHERE id=$1", [O]),
      );
    }),
  );
  it(
    "keeps the private context and both producer helpers inaccessible to data API roles",
    isolated(async () => {
      await owner();
      for (const role of ["anon", "authenticated", "service_role"]) {
        expect(
          await val(
            `SELECT has_table_privilege('${role}','private.authorization_field_progress_context','INSERT')`,
          ),
        ).toBe(false);
        for (const n of ["open", "close"])
          expect(
            await val(
              `SELECT has_function_privilege('${role}','private.authorization_field_progress_${n}(uuid,uuid,uuid)','EXECUTE')`,
            ),
          ).toBe(false);
      }
      await actor();
      await denied(() =>
        q("SELECT private.authorization_field_progress_open($1,$2,$3)", [
          A,
          O,
          U,
        ]),
      );
    }),
  );
  it(
    "only exempts the exact computed columns while a genuine private context is active",
    isolated(async () => {
      await actor();
      await owner();
      await q("SELECT private.authorization_field_progress_open($1,$2,$3)", [
        A,
        O,
        U,
      ]);
      await actor();
      await q("UPDATE orders SET percentuale_avanzamento=25 WHERE id=$1", [O]);
      await denied(() =>
        q("UPDATE orders SET description='Manual edit' WHERE id=$1", [O]),
      );
      await denied(() =>
        q("UPDATE orders SET commercial_pipeline_id=NULL WHERE id=$1", [O]),
      );
      await denied(() =>
        q("UPDATE orders SET percentuale_avanzamento=25 WHERE id=$1", [OTHER]),
      );
      await owner();
      await q("SELECT private.authorization_field_progress_close($1,$2,$3)", [
        A,
        O,
        U,
      ]);
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "rejects a context row from another backend or transaction",
    isolated(async () => {
      await actor();
      await owner();
      await q(
        "INSERT INTO private.authorization_field_progress_context VALUES(pg_backend_pid()+1,txid_current(),$1,$2,$3,$3)",
        [U, A, O],
      );
      await q(
        "INSERT INTO private.authorization_field_progress_context VALUES(pg_backend_pid(),txid_current()+1,$1,$2,$3,$3)",
        [U, A, O],
      );
      await actor();
      await denied(() =>
        q("UPDATE orders SET percentuale_avanzamento=25 WHERE id=$1", [O]),
      );
    }),
  );
  it(
    "propagates native progress to a same-company general order without granting its read or edit module",
    isolated(async () => {
      await owner();
      await q("UPDATE orders SET commessa_generale_id=$1 WHERE id=$2", [
        ROOT,
        O,
      ]);
      await actor();
      await state();
      await denied(() =>
        q("UPDATE orders SET description='Root edit' WHERE id=$1", [ROOT]),
      );
      await owner();
      expect(
        await val("SELECT percentuale_avanzamento FROM orders WHERE id=$1", [
          ROOT,
        ]),
      ).toBe(100);
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "rejects cross-company ancestors before changing any phase state",
    isolated(async () => {
      await owner();
      await q("UPDATE orders SET company_id=$1 WHERE id=$2", [B, ROOT]);
      await q("UPDATE orders SET commessa_generale_id=$1 WHERE id=$2", [
        ROOT,
        O,
      ]);
      await actor();
      await denied(() => state(), "23514");
      await owner();
      expect(
        await val("SELECT fatta FROM order_work_subphases WHERE id=$1", [S]),
      ).toBe(false);
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "rejects a cyclic general-order graph without leaving capability rows",
    isolated(async () => {
      await owner();
      await q("UPDATE orders SET commessa_generale_id=$1 WHERE id=$2", [
        ROOT,
        O,
      ]);
      await q("UPDATE orders SET commessa_generale_id=$1 WHERE id=$2", [
        O,
        ROOT,
      ]);
      await actor();
      await denied(() => state(), "22023");
      await owner();
      expect(
        await val(
          "SELECT count(*)::int FROM private.authorization_field_progress_context",
        ),
      ).toBe(0);
    }),
  );
  it(
    "retains the original global guard body, owner and ACL exactly",
    isolated(async () => {
      await owner();
      expect(
        await val(
          "SELECT jsonb_build_object('body',md5(prosrc),'acl',proacl::text,'owner',proowner,'definer',prosecdef) FROM pg_proc WHERE oid='private.commercial_scope_guard()'::regprocedure",
        ),
      ).toEqual(originalGuard);
      expect(
        await val(
          "SELECT tgfoid::regprocedure::text FROM pg_trigger WHERE tgrelid='public.orders'::regclass AND tgname='a_commercial_scope_guard'",
        ),
      ).toBe("private.authorization_orders_field_progress_scope_guard()");
    }),
  );
});
