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
import { authorizationFieldSitesFixture } from "../fixtures/authorizationFieldSites";

const O = "af190000-0000-4000-8000-000000000001",
  O2 = "af190000-0000-4000-8000-000000000002",
  OB = "af190000-0000-4000-8000-000000000003",
  F = "af190000-0000-4000-8000-000000000004",
  E = "af190000-0000-4000-8000-000000000005",
  SUB = "af190000-0000-4000-8000-000000000006",
  SHEET = "af190000-0000-4000-8000-000000000007",
  TEAM = "af190000-0000-4000-8000-000000000008";
let db: PGlite;
const q = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const val = async <T = unknown>(
  sql: string,
  args: unknown[] = [],
): Promise<T> =>
  Object.values((await q(sql, args)).rows[0] as Record<string, T>)[0];
const owner = () => db.exec("RESET ROLE");
const actor = async (id = U) => {
  await owner();
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [id]);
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
interface SitePage {
  mode: string;
  actor: string;
  company: string;
  rows: {
    id: string;
    order_id: string;
    is_capocantiere: boolean;
    sources: { kind: string; id: string }[];
    order: Record<string, unknown>;
  }[];
  next: string | null;
}
const sites = (
  order: string | null = null,
  after: string | null = null,
  limit: number | null = 200,
) =>
  val<SitePage>("SELECT public.authorization_field_sites($1,$2,$3,$4)", [
    A,
    order,
    after,
    limit,
  ]);
const deny = async (fn: () => Promise<unknown>, code = "42501") => {
  await db.exec("SAVEPOINT rejected");
  await expect(fn()).rejects.toMatchObject({ code });
  await db.exec("ROLLBACK TO SAVEPOINT rejected;RELEASE SAVEPOINT rejected");
};
const policy = async (decision = "allow", ready = true, scope = "assigned") => {
  await owner();
  await q(
    "UPDATE private.authorization_actions SET binding_ready=$1,scope_options=ARRAY['assigned'] WHERE action_id='trasversale.5.1'",
    [ready],
  );
  await q(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: { "trasversale.5.1": { decision, scope } },
      }),
      U,
      A,
    ],
  );
  await actor();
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
      authorizationFieldRollupFenceFixture +
      authorizationFieldSitesFixture,
  );
  for (const [v, n] of [
    ["000100", "compatibility"],
    ["000200", "runtime"],
    ["000300", "delegation"],
    ["000400", "resource_bindings"],
    ["000500", "field_scopes"],
    ["000600", "preserve_inherited"],
    ["000700", "field_reads"],
    ["000800", "field_children"],
    ["000900", "field_assignment_batch"],
    ["001000", "field_progress_reads"],
    ["001100", "field_progress_children"],
    ["001200", "field_existing_phase_rpc"],
    ["001300", "field_existing_quantities_rpc"],
    ["001400", "field_existing_role_rpc"],
    ["001500", "field_raw_reads"],
    ["001600", "field_state_commands"],
    ["001700", "field_report_scope"],
    ["001800", "field_progress_rollup"],
    ["001900", "field_sites"],
    ["002000", "field_existing_sites"],
    ["002100", "field_report_preflight"],
    ["002200", "field_site_headers"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20300131${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [U]);
  await q(
    "INSERT INTO orders(id,company_id,order_code,description,status,indirizzo_lavori,work_lat,work_lng) VALUES($1,$4,'10','Assigned operational title','in_corso','Site address',45,9),($2,$4,'2','Other site','in_corso',NULL,NULL,NULL),($3,$5,'B','Other company','in_corso',NULL,NULL,NULL)",
    [O, O2, OB, A, B],
  );
  await q(
    "INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",
    [F, A, O],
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
    "INSERT INTO private.authorization_test_field_source(company_id,visible,children_visible) VALUES($1,true,true),($2,true,true)",
    [A, B],
  );
  // Reproduce the original gap before installing the physical mutation fence:
  // the command rejects the saved state denial, while native raw UPDATE accepts.
  await db.exec("BEGIN");
  try {
    await q(
      "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id='trasversale.5.2'",
    );
    await q(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [
        JSON.stringify({
          version: 1,
          actions: {
            "trasversale.5.2": { decision: "allow", scope: "assigned" },
            "trasversale.5.4": { decision: "deny", scope: "assigned" },
          },
        }),
        U,
        A,
      ],
    );
    await actor();
    await deny(() =>
      val("SELECT public.authorization_field_state_command('phase',$1,true)", [
        F,
      ]),
    );
    expect(
      (
        await q(
          "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1 RETURNING id",
          [F],
        )
      ).rows.map((r) => r.id),
    ).toEqual([F]);
  } finally {
    await db.exec("ROLLBACK");
    await owner();
  }
  await db.exec(
    readFileSync(
      "supabase/migrations/20300131002300_action_permissions_field_mutation_fence.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20300131002400_action_permissions_field_atomic_photos.sql",
      "utf8",
    ),
  );
  // La versione veloce dell'elenco cantieri deve passare le stesse prove.
  await db.exec(
    readFileSync(
      "supabase/migrations/20300131143190_app_operaio_elenco_cantieri_veloce.sql",
      "utf8",
    ),
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});
describe("atomic inherited field photo commands", () => {
  const photo = (add: string[] = [], remove: string[] = [], id = F) =>
    val("SELECT public.authorization_field_photo_command($1,$2,$3)", [
      id,
      add,
      remove,
    ]);
  it(
    "appends without replacing photos added since the client read",
    isolated(async () => {
      await q(
        'UPDATE order_work_phases SET foto_urls=\'["original","other-person"]\' WHERE id=$1',
        [F],
      );
      await actor();
      expect(await photo(["new", "new"])).toEqual({
        id: F,
        added: 1,
        removed: 0,
        photo_count: 3,
      });
      expect(
        await val("SELECT foto_urls FROM order_work_phases WHERE id=$1", [F]),
      ).toEqual(["original", "other-person", "new"]);
    }),
  );
  it(
    "retries an append without duplicating an existing reference",
    isolated(async () => {
      await actor();
      await photo(["new"]);
      expect(await photo(["new"])).toEqual({
        id: F,
        added: 0,
        removed: 0,
        photo_count: 1,
      });
    }),
  );
  it(
    "removes only the requested reference and keeps later additions",
    isolated(async () => {
      await q(
        'UPDATE order_work_phases SET foto_urls=\'["old","other-person"]\' WHERE id=$1',
        [F],
      );
      await actor();
      expect(await photo([], ["old"])).toEqual({
        id: F,
        added: 0,
        removed: 1,
        photo_count: 1,
      });
      expect(
        await val("SELECT foto_urls FROM order_work_phases WHERE id=$1", [F]),
      ).toEqual(["other-person"]);
      expect(await photo([], ["old"])).toMatchObject({
        removed: 0,
        photo_count: 1,
      });
    }),
  );
  it(
    "normalizes historical non-string array values like the existing client",
    isolated(async () => {
      await q(
        "UPDATE order_work_phases SET foto_urls='[\"old\",null,12,{},false]' WHERE id=$1",
        [F],
      );
      await actor();
      await photo(["new"]);
      expect(
        await val("SELECT foto_urls FROM order_work_phases WHERE id=$1", [F]),
      ).toEqual(["old", "new"]);
    }),
  );
  it(
    "retains the native source read denial",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",
        [A],
      );
      await actor();
      await deny(() => photo(["no"]));
      await owner();
      expect(
        await val("SELECT foto_urls FROM order_work_phases WHERE id=$1", [F]),
      ).toEqual([]);
    }),
  );
  it(
    "does not turn a phase read into write permission",
    isolated(async () => {
      await q(
        "UPDATE staff_permissions SET can_edit_orders=false WHERE user_id=$1",
        [U],
      );
      await q("DELETE FROM order_campo_assignments WHERE user_id=$1", [U]);
      await actor();
      await deny(() => photo(["no"]));
      await owner();
      expect(
        await val("SELECT foto_urls FROM order_work_phases WHERE id=$1", [F]),
      ).toEqual([]);
    }),
  );
  it(
    "rejects blocked accounts even for repeated and empty commands",
    isolated(async () => {
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await deny(() => photo());
    }),
  );
  it(
    "returns an authorization failure for an absent phase",
    isolated(async () => {
      await actor();
      await deny(() => photo(["no"], [], OB));
    }),
  );
  it(
    "rejects ambiguous/null elements before any mutation",
    isolated(async () => {
      await actor();
      await deny(() => photo(["same"], ["same"]), "22023");
      await deny(() => photo([""]), "22023");
      await deny(
        () =>
          val("SELECT public.authorization_field_photo_command($1,NULL,'{}')", [
            F,
          ]),
        "22023",
      );
      await deny(
        () =>
          val(
            "SELECT public.authorization_field_photo_command($1,ARRAY[NULL]::text[],'{}')",
            [F],
          ),
        "22023",
      );
      await deny(
        () =>
          val(
            "SELECT public.authorization_field_photo_command($1,ARRAY[['one','two']],'{}')",
            [F],
          ),
        "22023",
      );
      await deny(
        () =>
          val(
            "SELECT public.authorization_field_photo_command(NULL,'{}','{}')",
          ),
        "22023",
      );
    }),
  );
  it(
    "keeps invoker execution and closes anonymous/service entrypoints",
    isolated(async () => {
      expect(
        await val(
          "SELECT NOT prosecdef FROM pg_proc WHERE oid='public.authorization_field_photo_command(uuid,text[],text[])'::regprocedure",
        ),
      ).toBe(true);
      for (const role of ["anon", "service_role"])
        expect(
          await val(
            "SELECT has_function_privilege($1,'public.authorization_field_photo_command(uuid,text[],text[])','EXECUTE')",
            [role],
          ),
        ).toBe(false);
      expect(
        await val(
          "SELECT has_function_privilege('authenticated','public.authorization_field_photo_command(uuid,text[],text[])','EXECUTE')",
        ),
      ).toBe(true);
      expect(
        await val(
          "SELECT binding_ready FROM private.authorization_actions WHERE action_id='trasversale.5.6'",
        ),
      ).toBe(false);
    }),
  );
});
describe("physical field state updates", () => {
  const child = "af230000-0000-4000-8000-000000000001";
  const rule = (decision = "allow") => ({ decision, scope: "assigned" });
  const mutationPolicy = async (
    changes: Record<string, { decision: string; scope: string }> = {},
  ) => {
    await owner();
    await q(
      "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id=ANY($1)",
      [
        [
          "trasversale.5.2",
          "trasversale.5.3",
          "trasversale.5.4",
          "trasversale.5.7",
          "trasversale.5.8",
        ],
      ],
    );
    await q(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [
        JSON.stringify({
          version: 1,
          actions: {
            "trasversale.5.2": rule(),
            "trasversale.5.3": rule(),
            "trasversale.5.4": rule(),
            "trasversale.5.7": rule(),
            ...changes,
          },
        }),
        U,
        A,
      ],
    );
    await actor();
  };
  const noFrames = async () => {
    await owner();
    expect(
      await val(
        "SELECT count(*)::integer FROM private.authorization_field_mutation_frames",
      ),
    ).toBe(0);
  };
  it(
    "rejects a denied state no-op before native update side effects",
    isolated(async () => {
      await q(
        "UPDATE order_work_phases SET status='in_corso',percentuale=10 WHERE id=$1",
        [F],
      );
      await mutationPolicy({ "trasversale.5.4": rule("deny") });
      await deny(() =>
        q("UPDATE order_work_phases SET status='in_corso' WHERE id=$1", [F]),
      );
      await noFrames();
    }),
  );
  it(
    "does not borrow a broad native UPDATE to cross the explicit readable phase scope",
    isolated(async () => {
      const other = "af230000-0000-4000-8000-000000000003";
      await q(
        "INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",
        [other, A, O],
      );
      const previous = await val(
        "SELECT status FROM order_work_phases WHERE id=$1",
        [F],
      );
      await mutationPolicy({ "trasversale.5.4": rule("inherit") });
      await deny(() =>
        q("UPDATE order_work_phases SET status='completata',percentuale=100"),
      );
      await noFrames();
      expect(
        await val("SELECT status FROM order_work_phases WHERE id=$1", [F]),
      ).toBe(previous);
    }),
  );
  it(
    "keeps actual coordination distinct from a denied coordination action on raw state changes",
    isolated(async () => {
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await q(
        "UPDATE order_campo_assignments SET is_capocantiere=true WHERE order_id=$1 AND user_id=$2",
        [O, U],
      );
      await mutationPolicy({ "trasversale.5.8": rule("deny") });
      await deny(() =>
        q(
          "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1",
          [F],
        ),
      );
      await noFrames();
      await mutationPolicy({ "trasversale.5.8": rule("inherit") });
      expect(
        (
          await q(
            "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1 RETURNING id",
            [F],
          )
        ).rows,
      ).toHaveLength(1);
      await noFrames();
    }),
  );
  it(
    "enforces a state denial on raw phase UPDATE while keeping native photo edits independent",
    isolated(async () => {
      await q(
        "UPDATE order_work_phases SET status='in_corso',percentuale=10 WHERE id=$1",
        [F],
      );
      await mutationPolicy({ "trasversale.5.4": rule("deny") });
      await deny(() =>
        q(
          "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1",
          [F],
        ),
      );
      expect(
        (
          await q(
            "UPDATE order_work_phases SET foto_urls='[\"synthetic-photo\"]' WHERE id=$1 RETURNING id",
            [F],
          )
        ).rows.map((r) => r.id),
      ).toEqual([F]);
      await noFrames();
      expect(
        await val("SELECT status FROM order_work_phases WHERE id=$1", [F]),
      ).toBe("in_corso");
    }),
  );
  it(
    "keeps an explicitly allowed raw native state update and cleans its context",
    isolated(async () => {
      await mutationPolicy();
      expect(
        (
          await q(
            "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1 RETURNING id",
            [F],
          )
        ).rows.map((r) => r.id),
      ).toEqual([F]);
      await noFrames();
    }),
  );
  it(
    "does not turn a positive field rule into a raw grant past native RLS",
    isolated(async () => {
      await db.exec(
        "CREATE POLICY test_update_denied ON order_work_phases AS RESTRICTIVE FOR UPDATE TO authenticated USING(false)",
      );
      await mutationPolicy();
      expect(
        (
          await q(
            "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1 RETURNING id",
            [F],
          )
        ).rows,
      ).toEqual([]);
      await noFrames();
    }),
  );
  it(
    "rejects raw state updates to another phase even when the inherited read is broad",
    isolated(async () => {
      const other = "af230000-0000-4000-8000-000000000002";
      await q(
        "INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$2,$3)",
        [other, A, O],
      );
      await mutationPolicy({ "trasversale.5.2": rule("inherit") });
      expect(
        (await q("SELECT id FROM order_work_phases WHERE id=$1", [other])).rows,
      ).toHaveLength(1);
      await deny(() =>
        q(
          "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1",
          [other],
        ),
      );
      await noFrames();
    }),
  );
  it(
    "rechecks revoked authoritative work despite a stale materialized site assignment",
    isolated(async () => {
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await mutationPolicy({ "trasversale.5.2": rule("inherit") });
      await deny(() =>
        q(
          "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1",
          [F],
        ),
      );
      await noFrames();
    }),
  );
  it(
    "enforces reopen denial without implicitly denying a previously incomplete state",
    isolated(async () => {
      await mutationPolicy({ "trasversale.5.7": rule("deny") });
      await q(
        "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1",
        [F],
      );
      await deny(() =>
        q("UPDATE order_work_phases SET status='in_corso' WHERE id=$1", [F]),
      );
      await noFrames();
    }),
  );
  it(
    "preserves independent inherited state changes with only an explicit reopen denial",
    isolated(async () => {
      await mutationPolicy({
        "trasversale.5.4": rule("inherit"),
        "trasversale.5.7": rule("deny"),
      });
      expect(
        (
          await q(
            "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1 RETURNING id",
            [F],
          )
        ).rows,
      ).toHaveLength(1);
      await deny(() =>
        q("UPDATE order_work_phases SET status='in_corso' WHERE id=$1", [F]),
      );
      await noFrames();
    }),
  );
  it(
    "checks read-only and unready action contexts before a raw state write",
    isolated(async () => {
      await mutationPolicy();
      await owner();
      await q(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await actor();
      await deny(() =>
        q(
          "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1",
          [F],
        ),
      );
      await owner();
      await q(
        "UPDATE staff_permissions SET sola_lettura=false WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await q(
        "UPDATE private.authorization_actions SET binding_ready=false WHERE action_id='trasversale.5.4'",
      );
      await actor();
      await deny(() =>
        q(
          "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1",
          [F],
        ),
      );
      await noFrames();
    }),
  );
  it(
    "preserves native office edit authority after a field-only denial",
    isolated(async () => {
      await q("UPDATE user_roles SET role='company_staff' WHERE user_id=$1", [
        U,
      ]);
      await mutationPolicy({
        "trasversale.5.2": rule("deny"),
        "trasversale.5.4": rule("deny"),
      });
      expect(
        (
          await q(
            "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1 RETURNING id",
            [F],
          )
        ).rows.map((r) => r.id),
      ).toEqual([F]);
      await noFrames();
    }),
  );
  it(
    "a read-only office alternative cannot bypass the assigned worker state denial",
    isolated(async () => {
      await q("UPDATE user_roles SET role='company_staff' WHERE user_id=$1", [
        U,
      ]);
      await q("INSERT INTO user_roles(user_id,role) VALUES($1,'employee')", [
        U,
      ]);
      await q(
        "UPDATE staff_permissions SET permessi_dettagliati=true,can_edit_orders=false WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await mutationPolicy({ "trasversale.5.4": rule("deny") });
      await deny(() =>
        q(
          "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1",
          [F],
        ),
      );
      await noFrames();
    }),
  );
  it(
    "covers child state and nested native parent rollup without leaving frames",
    isolated(async () => {
      await db.exec(authorizationFieldNativeRollupFixture);
      await q(
        "INSERT INTO order_work_subphases(id,phase_id,name,peso) VALUES($1,$2,'Synthetic child',1)",
        [child, F],
      );
      await mutationPolicy();
      expect(
        await val(
          "SELECT public.authorization_field_state_command('subphase',$1,true)->>'complete'",
          [child],
        ),
      ).toBe("true");
      await noFrames();
      expect(
        await val("SELECT status FROM order_work_phases WHERE id=$1", [F]),
      ).toBe("completata");
      await mutationPolicy({ "trasversale.5.7": rule("deny") });
      await deny(() =>
        q("UPDATE order_work_subphases SET fatta=false WHERE id=$1", [child]),
      );
      await noFrames();
    }),
  );
  it(
    "rejects a raw child state update after a saved denial",
    isolated(async () => {
      await q(
        "INSERT INTO order_work_subphases(id,phase_id,name,peso) VALUES($1,$2,'Synthetic child',1)",
        [child, F],
      );
      await mutationPolicy({ "trasversale.5.4": rule("deny") });
      await deny(() =>
        q("UPDATE order_work_subphases SET fatta=true WHERE id=$1", [child]),
      );
      await noFrames();
    }),
  );
  it(
    "retains the unchanged native state path after unrelated metadata and has no API context grants",
    isolated(async () => {
      await q(
        'UPDATE staff_permissions SET action_permissions=\'{"version":1,"actions":{"can_view_cruscotto.1":{"decision":"deny","scope":"legacy"}}}\' WHERE user_id=$1 AND company_id=$2',
        [U, A],
      );
      await actor();
      expect(
        (
          await q(
            "UPDATE order_work_phases SET status='completata',percentuale=100 WHERE id=$1 RETURNING id",
            [F],
          )
        ).rows,
      ).toHaveLength(1);
      await noFrames();
      for (const role of ["anon", "authenticated", "service_role"]) {
        expect(
          await val(
            "SELECT has_table_privilege($1,'private.authorization_field_mutation_frames','SELECT,INSERT,UPDATE,DELETE')",
            [role],
          ),
        ).toBe(false);
        for (const fn of ["begin", "guard", "end"])
          expect(
            await val("SELECT has_function_privilege($1,$2,'EXECUTE')", [
              role,
              "private.authorization_field_mutation_" + fn + "()",
            ]),
          ).toBe(false);
      }
    }),
  );
});
describe("bounded operational site headers", () => {
  const headers = (ids: string[] | null = [O, O2, OB]) =>
    val<Record<string, unknown>[]>(
      "SELECT public.authorization_field_site_headers($1,$2)",
      [A, ids],
    );
  it(
    "preserves inherited protected headers even without a field assignment",
    isolated(async () => {
      await actor();
      expect((await headers()).map((row) => row.id)).toEqual([O, O2]);
      expect(await headers([])).toEqual([]);
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",
        [A],
      );
      await actor();
      expect(await headers()).toEqual([]);
    }),
  );
  it(
    "projects only the assigned four-field header without granting the private CRM source",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",
        [A],
      );
      await policy();
      expect(await headers()).toEqual([
        {
          id: O,
          order_code: "10",
          description: "Assigned operational title",
          indirizzo_lavori: "Site address",
        },
      ]);
      expect((await q("SELECT id FROM orders WHERE id=$1", [O])).rows).toEqual(
        [],
      );
    }),
  );
  it(
    "rechecks header grants against revocation, source readiness and account blocks",
    isolated(async () => {
      await policy("allow", false);
      await deny(() => headers());
      await policy();
      await owner();
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await actor();
      expect(await headers()).toEqual([]);
      await owner();
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await deny(() => headers());
    }),
  );
  it(
    "enforces an explicit header denial on the public reader and its directly callable helper",
    isolated(async () => {
      await policy("deny");
      await deny(() => headers());
      await deny(() =>
        val("SELECT public.authorization_field_site_headers_override($1,$2)", [
          A,
          [O],
        ]),
      );
    }),
  );
  it(
    "rejects unbounded header input on both entry points",
    isolated(async () => {
      await actor();
      await deny(() => headers(null), "22023");
      await deny(() => headers(Array(1001).fill(O)), "22023");
      await deny(
        () =>
          val(
            "SELECT public.authorization_field_site_headers_override($1,NULL)",
            [A],
          ),
        "22023",
      );
      await deny(
        () =>
          val("SELECT public.authorization_field_site_headers($1,$2)", [
            A,
            [O, null],
          ]),
        "22023",
      );
      for (const role of ["anon", "service_role"])
        expect(
          await val(
            "SELECT has_function_privilege($1,'public.authorization_field_site_headers(uuid,uuid[])','EXECUTE')",
            [role],
          ),
        ).toBe(false);
    }),
  );
  const preflight = (order: string | null = O, company: string | null = A) =>
    val<{ actor: string; company: string; order: string; assigned: boolean }>(
      "SELECT public.authorization_field_report_preflight($1,$2)",
      [company, order],
    );
  it(
    "keeps report eligibility separate from a site-header denial",
    isolated(async () => {
      await policy("deny");
      await deny(() => sites());
      expect(await preflight()).toEqual({
        actor: U,
        company: A,
        order: O,
        assigned: true,
      });
      expect((await q("SELECT id FROM orders WHERE id=$1", [O])).rows).toEqual(
        [],
      );
      // Eligibility is not a new INSERT grant: the native report predicate wins.
      await q(
        "SELECT set_config('authorization.test_native_report','false',true)",
      );
      await deny(() =>
        q(
          "INSERT INTO campo_rapportini(id,company_id,user_id,order_id) VALUES(gen_random_uuid(),$1,$2,$3)",
          [A, U, O],
        ),
      );
    }),
  );
  it(
    "uses current source facts for explicit phase rules and legacy materialized access otherwise",
    isolated(async () => {
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await policy("deny");
      expect((await preflight()).assigned).toBe(true);
      await owner();
      await q(
        'UPDATE staff_permissions SET action_permissions=jsonb_set(action_permissions,\'{actions,trasversale.5.2}\',\'{"decision":"allow","scope":"assigned"}\') WHERE user_id=$1 AND company_id=$2',
        [U, A],
      );
      await actor();
      expect((await preflight()).assigned).toBe(false);
    }),
  );
  it(
    "checks own employee identity without requiring salary or site-header reads",
    isolated(async () => {
      await q("DELETE FROM order_campo_assignments WHERE order_id=$1", [O]);
      await policy("deny");
      expect((await q("SELECT id FROM employees")).rows).toEqual([]);
      expect((await preflight()).assigned).toBe(true);
    }),
  );
  it(
    "keeps own ongoing assignment eligibility without calling the denied site list",
    isolated(async () => {
      await q("DELETE FROM order_campo_assignments WHERE order_id=$1", [O]);
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await q(
        "INSERT INTO private.authorization_test_site_ongoing VALUES($1,$2,$3::jsonb)",
        [U, A, JSON.stringify([{ id: O, user_id: U, company_id: A }])],
      );
      await policy("deny");
      expect((await preflight()).assigned).toBe(true);
    }),
  );
  it(
    "does not reveal foreign, absent, unassigned or deleted orders",
    isolated(async () => {
      await actor();
      expect((await preflight(O2)).assigned).toBe(false);
      expect((await preflight(OB)).assigned).toBe(false);
      expect(
        (await preflight("af190000-0000-4000-8000-000000000099")).assigned,
      ).toBe(false);
      await owner();
      await q("UPDATE orders SET deleted_at=now() WHERE id=$1", [O]);
      await actor();
      expect((await preflight()).assigned).toBe(false);
      await deny(() => preflight(OB, B));
    }),
  );
  it(
    "rechecks blocked identities and rejects missing bounds",
    isolated(async () => {
      await actor();
      await deny(() => preflight(null), "22023");
      await deny(() => preflight(O, null), "22023");
      await owner();
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await deny(() => preflight());
    }),
  );
  it(
    "requires a current operational company role rather than a customer context",
    isolated(async () => {
      await q("UPDATE user_roles SET role='customer' WHERE user_id=$1", [U]);
      await actor();
      await deny(() => preflight());
      await owner();
      await q(
        "INSERT INTO multi_company_access(user_id,company_id,status,access_role) VALUES($1,$2,'active','employee')",
        [U, A],
      );
      await actor();
      expect((await preflight()).assigned).toBe(true);
      await owner();
      await q(
        "UPDATE multi_company_access SET expires_at=now()-interval '1 second' WHERE user_id=$1",
        [U],
      );
      await actor();
      await deny(() => preflight());
    }),
  );
  it(
    "does not expose service or anonymous preflight grants or accept an actor parameter",
    isolated(async () => {
      expect(
        await val(
          "SELECT has_function_privilege('anon','public.authorization_field_report_preflight(uuid,uuid)','EXECUTE')",
        ),
      ).toBe(false);
      expect(
        await val(
          "SELECT has_function_privilege('service_role','public.authorization_field_report_preflight(uuid,uuid)','EXECUTE')",
        ),
      ).toBe(false);
      expect(
        await val(
          "SELECT proargnames FROM pg_proc WHERE oid='public.authorization_field_report_preflight(uuid,uuid)'::regprocedure",
        ),
      ).toEqual(["_company", "_order"]);
      await q("SELECT set_config('request.jwt.claim.sub','',true)");
      await db.exec("SET LOCAL ROLE authenticated");
      await deny(() => preflight());
    }),
  );
  it(
    "keeps the protected employee identity source when raw HR rows are hidden",
    isolated(async () => {
      await q("DELETE FROM order_campo_assignments WHERE order_id=$1", [O]);
      await actor();
      expect((await q("SELECT id FROM employees")).rows).toEqual([]);
      expect(
        (await q("SELECT id FROM employees_visibili")).rows.map((r) => r.id),
      ).toEqual([E]);
      const page = await sites();
      expect(page.mode).toBe("inherit");
      expect(page.rows.map((r) => r.id)).toEqual([O]);
      expect(page.rows[0].sources.map((s) => s.kind)).toEqual(["employee"]);
      expect(page.rows[0].order).not.toHaveProperty("reserved_amount");
    }),
  );
  it(
    "keeps an explicit secondary-company assignment bounded by its live access role and expiry",
    isolated(async () => {
      await policy();
      await owner();
      const employee = "af190000-0000-4000-8000-000000000009";
      await q(
        "INSERT INTO multi_company_access(user_id,company_id,access_role,status) VALUES($1,$2,'employee','active')",
        [U, B],
      );
      await q("INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)", [
        employee,
        B,
        U,
      ]);
      await q(
        "INSERT INTO order_employees(order_id,employee_id) VALUES($1,$2)",
        [OB, employee],
      );
      await q(
        "INSERT INTO staff_permissions(user_id,company_id,action_permissions) VALUES($1,$2,$3::jsonb)",
        [
          U,
          B,
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.5.1": { decision: "allow", scope: "assigned" },
            },
          }),
        ],
      );
      await actor();
      const secondary = () =>
        val<SitePage>("SELECT public.authorization_field_sites($1)", [B]);
      expect((await secondary()).rows.map((r) => r.id)).toEqual([OB]);
      await owner();
      await q(
        "UPDATE multi_company_access SET access_role='company_staff' WHERE user_id=$1 AND company_id=$2",
        [U, B],
      );
      await actor();
      await deny(secondary);
      await owner();
      await q(
        "UPDATE multi_company_access SET access_role='employee',expires_at=now()-interval '1 hour' WHERE user_id=$1 AND company_id=$2",
        [U, B],
      );
      await actor();
      await deny(secondary);
      await owner();
      await q(
        "UPDATE multi_company_access SET expires_at=NULL,status='suspended' WHERE user_id=$1 AND company_id=$2",
        [U, B],
      );
      await actor();
      await deny(secondary);
    }),
  );
  it(
    "keeps physical order reads native in inheritance and narrows only the operational alternative",
    isolated(async () => {
      await actor();
      expect(
        (await q("SELECT id FROM orders ORDER BY id")).rows.map((r) => r.id),
      ).toEqual([O, O2]);
      await policy();
      expect(
        (await q("SELECT id FROM orders ORDER BY id")).rows.map((r) => r.id),
      ).toEqual([O]);
      await policy("deny");
      expect((await q("SELECT id FROM orders")).rows).toEqual([]);
    }),
  );
  it(
    "preserves the independent office order-read alternative",
    isolated(async () => {
      await q("UPDATE user_roles SET role='company_staff' WHERE user_id=$1", [
        U,
      ]);
      await policy("deny");
      expect(
        (await q("SELECT id FROM orders ORDER BY id")).rows.map((r) => r.id),
      ).toEqual([O, O2]);
      await deny(() => sites());
    }),
  );
  it(
    "the original scheduling RPC obeys a field deny and a grant without private CRM",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",
        [A],
      );
      await policy();
      const rows = await val<Record<string, unknown>[]>(
        "SELECT public.programmazione_miei_cantieri()",
      );
      expect(rows.map((r) => r.id)).toEqual([O]);
      expect(rows[0].user_id).toBe(U);
      expect(rows[0]).not.toHaveProperty("reserved_amount");
      await policy("deny");
      await deny(() => val("SELECT public.programmazione_miei_cantieri()"));
      await deny(() =>
        val("SELECT public.programmazione_miei_cantieri('2030-01-01'::date)"),
      );
    }),
  );
  it(
    "does not turn a positive header grant into raw source visibility",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",
        [A],
      );
      await policy();
      expect((await q("SELECT id FROM orders")).rows).toEqual([]);
      expect((await sites()).rows.map((r) => r.id)).toEqual([O]);
    }),
  );
  it(
    "rechecks assignment revocation in both old and physical readers",
    isolated(async () => {
      await policy();
      await owner();
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await actor();
      expect(await val("SELECT public.programmazione_miei_cantieri()")).toEqual(
        [],
      );
      expect((await q("SELECT id FROM orders")).rows).toEqual([]);
    }),
  );
  it(
    "keeps the native scheduling body, execution mode and private adapter ACL",
    isolated(async () => {
      const body = await val<string>(
        "SELECT prosrc FROM pg_proc WHERE oid='public.programmazione_miei_cantieri(date)'::regprocedure",
      );
      expect(body).toContain("v_authorized_site_list");
      expect(body).toContain(
        "private.programmazione_incarichi_utenti(o.id,v_oggi)",
      );
      expect(
        await val(
          "SELECT prosecdef FROM pg_proc WHERE oid='public.programmazione_miei_cantieri(date)'::regprocedure",
        ),
      ).toBe(true);
      for (const role of ["anon", "authenticated", "service_role"])
        expect(
          await val(
            "SELECT has_function_privilege($1,'private.authorization_field_existing_sites_override(uuid)','EXECUTE')",
            [role],
          ),
        ).toBe(false);
    }),
  );
  it(
    "keeps native RLS, all source IDs and operational columns for unchanged users",
    isolated(async () => {
      await actor();
      const p = await sites();
      expect(p.mode).toBe("inherit");
      expect(p.actor).toBe(U);
      expect(p.rows.map((r) => r.id)).toEqual([O]);
      expect(p.rows[0].sources.map((s) => s.kind).sort()).toEqual([
        "direct",
        "employee",
      ]);
      expect(p.rows[0].order.description).toBe("Assigned operational title");
      expect(p.rows[0].order).not.toHaveProperty("reserved_amount");
      expect(p.rows[0].order).not.toHaveProperty("commercial_pipeline_id");
    }),
  );
  it(
    "does not turn a hidden legacy order into an owned fallback",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await actor();
      expect((await sites()).rows).toEqual([]);
    }),
  );
  it(
    "keeps legacy inactive employee rows if the existing RLS permits them",
    isolated(async () => {
      await q("UPDATE employees SET is_active=false WHERE id=$1", [E]);
      await q("DELETE FROM order_campo_assignments WHERE order_id=$1", [O]);
      await actor();
      expect((await sites()).rows.map((r) => r.id)).toEqual([O]);
    }),
  );
  it(
    "keeps active contracts and team sources independently, without a chief promotion",
    isolated(async () => {
      await q(
        "INSERT INTO subappaltatori(id,company_id,user_id) VALUES($1,$2,$3)",
        [SUB, A, U],
      );
      await q(
        "INSERT INTO subappaltatori_sicurezza(id,company_id,campo_subappaltatore_id) VALUES($1,$2,$3)",
        [SHEET, A, SUB],
      );
      await q(
        "INSERT INTO contratti_subappalto(id,company_id,order_id,subappaltatore_id) VALUES(gen_random_uuid(),$1,$2,$3)",
        [A, O2, SHEET],
      );
      await q(
        "INSERT INTO external_teams(id,company_id,subappaltatore_id) VALUES($1,$2,$3)",
        [TEAM, A, SUB],
      );
      await q(
        "INSERT INTO order_external_teams(order_id,external_team_id) VALUES($1,$2)",
        [O2, TEAM],
      );
      await actor();
      const r = (await sites()).rows[1];
      expect(r.id).toBe(O2);
      expect(r.sources.map((s) => s.kind).sort()).toEqual([
        "contract",
        "subcontractor_team",
      ]);
      expect(r.is_capocantiere).toBe(false);
    }),
  );
  it(
    "preserves source-aware scheduling headers when ordinary orders are hidden",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await q(
        "INSERT INTO private.authorization_test_site_ongoing VALUES($1,$2,$3::jsonb)",
        [
          U,
          A,
          JSON.stringify([
            {
              id: O2,
              company_id: A,
              user_id: U,
              description: "Scheduling header",
              is_capocantiere: true,
              secret: "must not leak",
            },
          ]),
        ],
      );
      await actor();
      const r = (await sites()).rows[0];
      expect(r.id).toBe(O2);
      expect(r.is_capocantiere).toBe(true);
      expect(r.order.description).toBe("Other site");
      expect(r.order).not.toHaveProperty("secret");
    }),
  );
  it(
    "pages by authorized IDs only, with no duplicate header or source loss",
    isolated(async () => {
      await q(
        "INSERT INTO order_campo_assignments(company_id,order_id,user_id) VALUES($1,$2,$3)",
        [A, O2, U],
      );
      await actor();
      const p = await sites(null, null, 1);
      expect(p.rows.map((r) => r.id)).toEqual([O]);
      expect(p.next).toBe(O);
      const p2 = await sites(null, p.next, 1);
      expect(p2.rows.map((r) => r.id)).toEqual([O2]);
      expect(p2.next).toBeNull();
      expect((await sites(O2)).rows.map((r) => r.id)).toEqual([O2]);
    }),
  );
  it(
    "explicit assigned access works without CRM while returning no financial columns",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await policy();
      const p = await sites();
      expect(p.mode).toBe("assigned");
      expect(p.rows.map((r) => r.id)).toEqual([O]);
      expect(p.rows[0].sources).toEqual([{ kind: "operational", id: O }]);
      expect(p.rows[0].order).not.toHaveProperty("reserved_amount");
      expect(p.rows[0].is_capocantiere).toBe(false);
    }),
  );
  it(
    "a derived access row alone cannot keep an explicitly revoked phase assignment",
    isolated(async () => {
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await policy();
      expect((await sites()).rows).toEqual([]);
    }),
  );
  it(
    "rejects an explicit denial, wrong scope, unready binding and blocked identity",
    isolated(async () => {
      await policy("deny");
      await deny(() => sites());
      await policy("allow", false);
      await deny(() => sites());
      await policy("allow", true, "company");
      await deny(() => sites());
      await policy();
      await owner();
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await deny(() => sites());
    }),
  );
  it(
    "leaves unrelated metadata and explicit inherit on the native path",
    isolated(async () => {
      await policy("inherit");
      expect((await sites()).mode).toBe("inherit");
    }),
  );
  it(
    "never discovers a foreign tenant or an arbitrary actor",
    isolated(async () => {
      await policy();
      expect(
        (
          await val<SitePage>("SELECT public.authorization_field_sites($1)", [
            B,
          ])
        ).rows,
      ).toEqual([]);
      await deny(() =>
        val(
          "SELECT private.authorization_field_assignment_rows($1,$2,NULL,current_date,true)",
          [A, AUTH_ADMIN],
        ),
      );
      expect((await sites(OB)).rows).toEqual([]);
    }),
  );
  it(
    "actual administrators keep their native alternative despite a stored field deny",
    isolated(async () => {
      await q(
        "INSERT INTO staff_permissions(user_id,company_id,action_permissions) VALUES($1,$2,$3::jsonb) ON CONFLICT(user_id,company_id) DO UPDATE SET action_permissions=EXCLUDED.action_permissions",
        [
          AUTH_ADMIN,
          A,
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.5.1": { decision: "deny", scope: "assigned" },
            },
          }),
        ],
      );
      await q(
        "INSERT INTO order_campo_assignments(company_id,order_id,user_id) VALUES($1,$2,$3)",
        [A, O, AUTH_ADMIN],
      );
      await actor(AUTH_ADMIN);
      expect((await sites()).mode).toBe("inherit");
      expect((await sites()).rows.map((r) => r.id)).toEqual([O]);
    }),
  );
  it(
    "enforces bounded parameters even on the directly callable override",
    isolated(async () => {
      await policy();
      await deny(() => sites(null, null, 0), "22023");
      await deny(() => sites(null, null, 1001), "22023");
      await deny(() => sites(null, null, null), "22023");
      await deny(
        () =>
          val(
            "SELECT public.authorization_field_sites_override($1,NULL,NULL,NULL)",
            [A],
          ),
        "22023",
      );
    }),
  );
  it(
    "keeps the existing null/empty assignment batch semantics and private discovery ACL",
    isolated(async () => {
      expect(
        await val(
          "SELECT count(*)::integer FROM private.authorization_field_assignments($1,$2,NULL)",
          [A, U],
        ),
      ).toBe(0);
      expect(
        await val(
          "SELECT count(*)::integer FROM private.authorization_field_assignments($1,$2,'{}')",
          [A, U],
        ),
      ).toBe(0);
      for (const role of ["anon", "authenticated", "service_role"])
        expect(
          await val(
            "SELECT has_function_privilege($1,'private.authorization_field_assignment_rows(uuid,uuid,uuid[],date,boolean)','EXECUTE')",
            [role],
          ),
        ).toBe(false);
      for (const role of ["anon", "service_role"])
        expect(
          await val(
            "SELECT has_function_privilege($1,'public.authorization_field_sites(uuid,uuid,uuid,integer)','EXECUTE')",
            [role],
          ),
        ).toBe(false);
    }),
  );
});
