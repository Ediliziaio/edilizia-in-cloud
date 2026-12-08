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
import { authorizationFieldStateFixture } from "../fixtures/authorizationFieldState";
import {
  authorizationFieldFixture,
  authorizationFieldReadFixture,
  authorizationFieldLegacyPhaseReaderFixture,
  authorizationFieldLegacyQuantityReaderFixture,
  authorizationFieldLegacyRoleReaderFixture,
} from "../fixtures/authorizationField";
let db: PGlite;
const O = "60000000-0000-4000-8000-000000000001",
  F = "60000000-0000-4000-8000-000000000002",
  F2 = "60000000-0000-4000-8000-000000000003",
  E = "60000000-0000-4000-8000-000000000004",
  S = "60000000-0000-4000-8000-000000000005",
  S2 = "60000000-0000-4000-8000-000000000006",
  S3 = "60000000-0000-4000-8000-000000000007";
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
const children = () =>
  val("SELECT public.authorization_field_subphases($1)", [O]) as Promise<
    Record<string, unknown>[]
  >;
const quantities = () =>
  val("SELECT public.authorization_field_quantities($1)", [O]) as Promise<
    Record<string, unknown>[]
  >;
const existingQuantities = () =>
  val(
    "SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.subphase_id),'[]'::jsonb) FROM public.campo_quantita_sottofasi($1) q",
    [O],
  ) as Promise<Record<string, unknown>[]>;
const rejectsRead = async (reader: () => Promise<unknown> = read) => {
  await db.exec("SAVEPOINT field_rejection");
  await expect(reader()).rejects.toMatchObject({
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
  child?: string,
) => {
  await owner();
  await q(
    "UPDATE private.authorization_actions SET binding_ready=$1,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.2','trasversale.5.3')",
    [ready],
  );
  await q(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: {
          "trasversale.5.2": { decision, scope },
          ...(child ? { "trasversale.5.3": { decision: child, scope } } : {}),
        },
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
    ["080000", "field_children"],
    ["090000", "field_assignment_batch"],
    ["100000", "field_progress_reads"],
    ["110000", "field_progress_children"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20290901${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  await db.exec(authorizationFieldLegacyPhaseReaderFixture);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290901120000_action_permissions_field_existing_phase_rpc.sql",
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
  await q(
    "INSERT INTO order_work_subphases(id,phase_id,name,position) VALUES($1,$4,'Posa',0),($2,$5,'Altra lavorazione',1),($3,$4,'Unità miste',2)",
    [S, S2, S3, F, F2],
  );
  await q(
    "INSERT INTO order_work_phase_voci(company_id,order_id,phase_id,subphase_id,quantita,unita) VALUES($1,$2,$3,$5,2,'m²'),($1,$2,$3,$5,3,'m²'),($1,$2,$4,$6,7,'kg'),($1,$2,$3,$7,1,'m'),($1,$2,$3,$7,1,'kg')",
    [A, O, F, F2, S, S2, S3],
  );
  await db.exec(authorizationFieldReadFixture);
  await db.exec(authorizationFieldLegacyQuantityReaderFixture);
  await db.exec(authorizationFieldLegacyRoleReaderFixture);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290901130000_action_permissions_field_existing_quantities_rpc.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290901140000_action_permissions_field_existing_role_rpc.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290901150000_action_permissions_field_raw_reads.sql",
      "utf8",
    ),
  );
  await db.exec(authorizationFieldStateFixture);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290901160000_action_permissions_field_state_commands.sql",
      "utf8",
    ),
  );
  await q(
    "INSERT INTO private.authorization_test_field_source(company_id,visible) VALUES($1,true),($2,true)",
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

describe("operational children and quantity contracts", () => {
  it(
    "inherits both parent and child RLS without substituting a phase-only check",
    isolated(async () => {
      await actor();
      expect((await children()).map((s) => s.id)).toEqual([S, S3, S2]);
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET children_visible=false",
      );
      await actor();
      expect(await children()).toEqual([]);
      expect(await read()).toHaveLength(2);
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false,children_visible=true",
      );
      await actor();
      expect(await children()).toEqual([]);
    }),
  );
  it(
    "inherits the native quantity RPC including its separate access and same-unit rules",
    isolated(async () => {
      await actor();
      const old = await val(
        "SELECT jsonb_agg(to_jsonb(q) ORDER BY q.subphase_id) FROM public.campo_quantita_sottofasi($1) q",
        [O],
      );
      expect(await quantities()).toEqual(old);
      expect((await quantities()).map((s) => s.subphase_id)).toEqual([S, S2]);
      await owner();
      await db.exec(
        "DELETE FROM order_campo_assignments;DELETE FROM order_employees",
      );
      await actor();
      expect(await quantities()).toEqual([]);
    }),
  );
  it(
    "returns only children of the assigned phase with an explicit field whitelist",
    isolated(async () => {
      await override("allow", "assigned", true, "allow");
      const rows = await children();
      expect(rows.map((s) => s.id)).toEqual([S, S3]);
      expect(Object.keys(rows[0]).sort()).toEqual(
        [
          "id",
          "phase_id",
          "name",
          "position",
          "peso",
          "fatta",
          "fatta_il",
          "percentuale",
          "quantita_fatta",
          "data_inizio",
          "data_fine",
          "giorni",
          "in_parallelo",
          "risorse",
          "iniziata_il",
          "giorni_lavorati",
        ].sort(),
      );
      expect(rows.every((s) => !("internal_secret" in s))).toBe(true);
      expect(await quantities()).toEqual([
        { subphase_id: S, quantita: 5, unita: "m²" },
      ]);
    }),
  );
  it(
    "includes all operational children for a whole-order assignment",
    isolated(async () => {
      await q("UPDATE order_campo_assignments SET da_lavori=false");
      await override("allow", "assigned", true, "allow");
      expect(await children()).toHaveLength(3);
      expect(await quantities()).toHaveLength(2);
    }),
  );
  it(
    "does not leak quantities from corrupted phase, order or company references",
    isolated(async () => {
      await q(
        "INSERT INTO order_work_phase_voci(company_id,order_id,phase_id,subphase_id,quantita,unita) VALUES($1,$2,$4,$5,1000,'m²'),($6,$2,$3,$5,2000,'m²'),($1,$7,$3,$5,3000,'m²')",
        [A, O, F, F2, S, B, AUTH_ADMIN],
      );
      await override("allow", "assigned", true, "allow");
      expect(await quantities()).toEqual([
        { subphase_id: S, quantita: 5, unita: "m²" },
      ]);
    }),
  );
  it(
    "rechecks assignment revocation and denial for both child entry points",
    isolated(async () => {
      await override("allow", "assigned", true, "allow");
      await owner();
      await q("DELETE FROM order_employees");
      await actor();
      await rejectsRead(children);
      await rejectsRead(quantities);
      await override("deny");
      await rejectsRead(children);
      await rejectsRead(quantities);
    }),
  );
  it(
    "keeps subphase denial separate from an allowed phase read",
    isolated(async () => {
      await override("allow", "assigned", true, "deny");
      expect(await read()).toHaveLength(1);
      await rejectsRead(children);
      await rejectsRead(quantities);
    }),
  );
  it(
    "does not derive an unrelated positive subphase grant from a phase grant",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET children_visible=false",
      );
      await override();
      expect(await read()).toHaveLength(1);
      expect(await children()).toEqual([]);
      expect(await quantities()).toEqual([]);
    }),
  );
  it(
    "supports an explicit assigned subphase read while preserving an inherited parent read",
    isolated(async () => {
      await override("inherit", "assigned", true, "allow");
      expect(await read()).toHaveLength(2);
      expect((await children()).map((s) => s.id)).toEqual([S, S3]);
      expect(await quantities()).toEqual([
        { subphase_id: S, quantita: 5, unita: "m²" },
      ]);
      await override("deny", "assigned", true, "allow");
      await rejectsRead(children);
      await rejectsRead(quantities);
    }),
  );
  it("does not expose child context internals to authenticated, anonymous or service callers", async () => {
    await owner();
    expect(
      await val(
        "SELECT has_function_privilege('authenticated','private.authorization_field_read_context(uuid,text)','EXECUTE')",
      ),
    ).toBe(false);
    for (const name of ["subphases", "quantities"]) {
      expect(
        await val(
          `SELECT prosecdef FROM pg_proc WHERE oid='public.authorization_field_${name}(uuid)'::regprocedure`,
        ),
      ).toBe(false);
      for (const role of ["anon", "service_role"])
        expect(
          await val(
            `SELECT has_function_privilege('${role}','public.authorization_field_${name}(uuid)','EXECUTE')`,
          ),
        ).toBe(false);
    }
  });
});

interface ProgressPage {
  rows: Record<string, unknown>[];
  next: { position: number; id: string } | null;
}
const progress = (
  limit = 1000,
  position: number | null = null,
  id: string | null = null,
  company = A,
  order: string | null = null,
) =>
  val("SELECT public.authorization_field_progress($1,$2,$3,$4,$5)", [
    company,
    order,
    position,
    id,
    limit,
  ]) as Promise<ProgressPage>;
describe("paged operational progress projection", () => {
  it(
    "preserves inherited RLS and deterministic pagination without duplicates",
    isolated(async () => {
      await q("UPDATE order_work_phases SET position=0");
      await actor();
      const first = await progress(1);
      expect(first.rows.map((r) => r.id)).toEqual([F]);
      expect(first.next).toEqual({ position: 0, id: F });
      const second = await progress(1, first.next!.position, first.next!.id);
      expect(second.rows.map((r) => r.id)).toEqual([F2]);
      expect(second.next).toBeNull();
      expect(Object.keys(first.rows[0]).sort()).toEqual(
        [
          "id",
          "order_id",
          "name",
          "position",
          "status",
          "percentuale",
          "notes",
          "foto_urls",
          "completata_il",
          "start_date",
          "end_date",
        ].sort(),
      );
    }),
  );
  it(
    "does not replace an inherited source denial with broad office rights",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await actor();
      expect(await progress()).toEqual({ rows: [], next: null });
    }),
  );
  it(
    "uses the batched authoritative assignment and exposes no hidden cursor",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await override();
      const page = await progress(1);
      expect(page.rows.map((r) => r.id)).toEqual([F]);
      expect(page.next).toBeNull();
      expect(page.rows[0]).not.toHaveProperty("importo_venduto");
    }),
  );
  it(
    "supports real whole-order assignments while keeping company/order filters",
    isolated(async () => {
      await q("UPDATE order_campo_assignments SET da_lavori=false");
      await override();
      expect((await progress()).rows).toHaveLength(2);
      expect((await progress(1000, null, null, A, AUTH_ADMIN)).rows).toEqual(
        [],
      );
      expect((await progress(1000, null, null, B)).rows).toEqual([]);
    }),
  );
  it(
    "does not let an unready or denied action open the progress projection",
    isolated(async () => {
      await override("allow", "assigned", false);
      await rejectsRead(() => progress());
      await override("deny");
      await rejectsRead(() => progress());
    }),
  );
  it(
    "rechecks assignment removal and blocked accounts between pages",
    isolated(async () => {
      await override();
      await owner();
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await rejectsRead(() => progress());
      await owner();
      await q("UPDATE profiles SET is_blocked=false WHERE id=$1", [U]);
      await q("DELETE FROM order_employees");
      await actor();
      expect(await progress()).toEqual({ rows: [], next: null });
    }),
  );
  it(
    "rejects malformed or oversized pages without broad fallback",
    isolated(async () => {
      await actor();
      const invalidPages: [number, number | null, string | null][] = [
        [0, null, null],
        [1001, null, null],
        [1, 0, null],
        [1, null, F],
      ];
      for (const args of invalidPages) {
        await db.exec("SAVEPOINT invalid_page");
        await expect(progress(args[0], args[1], args[2])).rejects.toMatchObject(
          { code: "22023" },
        );
        await db.exec(
          "ROLLBACK TO SAVEPOINT invalid_page;RELEASE SAVEPOINT invalid_page",
        );
      }
    }),
  );
  it("keeps the inherited wrapper invoker and denies anonymous/service execution", async () => {
    await owner();
    const signature =
      "public.authorization_field_progress(uuid,uuid,integer,uuid,integer)";
    expect(
      await val("SELECT prosecdef FROM pg_proc WHERE oid=$1::regprocedure", [
        signature,
      ]),
    ).toBe(false);
    for (const role of ["anon", "service_role"])
      expect(
        await val("SELECT has_function_privilege($1,$2,'EXECUTE')", [
          role,
          signature,
        ]),
      ).toBe(false);
  });
});

const progressChildren = (
  phases: (string | null)[] | null = [F, F2],
  limit = 1000,
  position: number | null = null,
  id: string | null = null,
  company = A,
) =>
  val(
    "SELECT public.authorization_field_progress_subphases($1,$2::uuid[],$3,$4,$5)",
    [company, phases, position, id, limit],
  ) as Promise<{
    rows: Record<string, unknown>[];
    next: { position: number; id: string } | null;
  }>;
describe("bounded progress child projection", () => {
  it(
    "keeps native RLS and pages all children deterministically, without an embedded row limit",
    isolated(async () => {
      await actor();
      const first = await progressChildren([F, F2], 1);
      expect(first.rows.map((row) => row.id)).toEqual([S]);
      expect(first.next).toEqual({ position: 0, id: S });
      const second = await progressChildren(
        [F, F2],
        1,
        first.next!.position,
        first.next!.id,
      );
      expect(second.rows.map((row) => row.id)).toEqual([S2]);
      const third = await progressChildren(
        [F, F2],
        1,
        second.next!.position,
        second.next!.id,
      );
      expect(third.rows.map((row) => row.id)).toEqual([S3]);
      expect(third.next).toBeNull();
      expect(first.rows[0]).not.toHaveProperty("internal_secret");
    }),
  );
  it(
    "does not reinterpret an empty phase list as all phases",
    isolated(async () => {
      await actor();
      expect(await progressChildren([])).toEqual({ rows: [], next: null });
      expect(await progressChildren([F, F2], 1000, null, null, B)).toEqual({
        rows: [],
        next: null,
      });
    }),
  );
  it(
    "retains child and parent source fences while inherited",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET children_visible=false",
      );
      await actor();
      expect(await progressChildren()).toEqual({ rows: [], next: null });
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET children_visible=true,visible=false",
      );
      await actor();
      expect(await progressChildren()).toEqual({ rows: [], next: null });
    }),
  );
  it(
    "applies both explicit grants only to the authoritative assigned phases",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false,children_visible=false",
      );
      await override("allow", "assigned", true, "allow");
      const first = await progressChildren([F, F2, F], 1);
      expect(first.rows.map((row) => row.id)).toEqual([S]);
      expect(first.next).toEqual({ position: 0, id: S });
      const second = await progressChildren(
        [F, F2],
        1,
        first.next!.position,
        first.next!.id,
      );
      expect(second.rows.map((row) => row.id)).toEqual([S3]);
      expect(second.next).toBeNull();
      expect(Object.keys(first.rows[0]).sort()).toEqual(
        Object.keys((await children())[0]).sort(),
      );
    }),
  );
  it(
    "does not invent a child grant from its parent and retains explicit child denials",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET children_visible=false",
      );
      await override();
      expect(await progressChildren()).toEqual({ rows: [], next: null });
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET children_visible=true",
      );
      await actor();
      expect((await progressChildren()).rows.map((row) => row.id)).toEqual([
        S,
        S3,
      ]);
      await override("allow", "assigned", true, "deny");
      await rejectsRead(() => progressChildren());
    }),
  );
  it(
    "rechecks assignment revocation and blocked membership before continuation",
    isolated(async () => {
      await override("allow", "assigned", true, "allow");
      const first = await progressChildren([F], 1);
      await owner();
      await q("DELETE FROM order_employees");
      await actor();
      expect(
        await progressChildren([F], 1, first.next!.position, first.next!.id),
      ).toEqual({ rows: [], next: null });
      await owner();
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await rejectsRead(() => progressChildren());
    }),
  );
  it(
    "fails closed on unready rules and malformed, null or oversized bounds",
    isolated(async () => {
      await override("allow", "assigned", false, "allow");
      await rejectsRead(() => progressChildren());
      await owner();
      await q(
        "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1",
        [U],
      );
      await actor();
      for (const phases of [null, [null], Array(1001).fill(F)] as (
        | (string | null)[]
        | null
      )[]) {
        await db.exec("SAVEPOINT invalid_children");
        await expect(progressChildren(phases)).rejects.toMatchObject({
          code: "22023",
        });
        await db.exec(
          "ROLLBACK TO SAVEPOINT invalid_children;RELEASE SAVEPOINT invalid_children",
        );
      }
    }),
  );
});

const existingPhases = () =>
  val("SELECT public.campo_mie_fasi($1)", [O]) as Promise<
    Record<string, unknown>[]
  >;
describe("finite adapter on the existing phase timeline RPC", () => {
  it(
    "keeps inherited data and native source denial on the original endpoint",
    isolated(async () => {
      await actor();
      const rows = await existingPhases();
      expect(rows.map((row) => row.id)).toEqual([F, F2]);
      expect(
        rows.every((row) => row.squadra === "Legacy team" && row.tu === false),
      ).toBe(true);
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await actor();
      expect(await existingPhases()).toEqual([]);
    }),
  );
  it(
    "enforces positive phase scope and explicit denial on the old public name",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await override();
      const rows = await existingPhases();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: F,
        nome: "Fase assegnata",
        tu: true,
        squadra: null,
      });
      expect(Object.keys(rows[0]).sort()).toEqual(
        ["id", "nome", "dal", "al", "tu", "squadra"].sort(),
      );
      await override("deny");
      await rejectsRead(existingPhases);
    }),
  );
  it(
    "does not mark coordination-only visibility as personal execution of every phase",
    isolated(async () => {
      await q("UPDATE order_campo_assignments SET is_capocantiere=true");
      await override();
      expect(
        (await existingPhases()).map((row) => ({ id: row.id, tu: row.tu })),
      ).toEqual([
        { id: F, tu: true },
        { id: F2, tu: false },
      ]);
      await owner();
      await q("UPDATE order_campo_assignments SET da_lavori=false");
      await actor();
      expect((await existingPhases()).every((row) => row.tu === true)).toBe(
        true,
      );
    }),
  );
  it(
    "preserves trusted service dispatch and the original ACL/invoker boundary",
    isolated(async () => {
      await override("deny");
      await owner();
      await db.exec("SET ROLE service_role");
      const legacy = await val(
        "SELECT public.commercial_guard_rpc_770001($1)",
        [O],
      );
      expect(await existingPhases()).toEqual(legacy);
      await owner();
      expect(
        await val(
          "SELECT prosecdef FROM pg_proc WHERE oid='public.campo_mie_fasi(uuid)'::regprocedure",
        ),
      ).toBe(false);
      expect(
        await val(
          "SELECT has_function_privilege('anon','public.campo_mie_fasi(uuid)','EXECUTE')",
        ),
      ).toBe(false);
      expect(
        await val(
          "SELECT has_function_privilege('authenticated','public.campo_mie_fasi(uuid)','EXECUTE')",
        ),
      ).toBe(true);
      await q("SELECT set_config('authorization.test_restricted','true',true)");
      await db.exec("SET ROLE service_role;SAVEPOINT original_role_guard");
      await expect(existingPhases()).rejects.toMatchObject({
        code: "42501",
        message: "Authenticated resource-aware reader required",
      });
      await db.exec(
        "ROLLBACK TO SAVEPOINT original_role_guard;RELEASE SAVEPOINT original_role_guard",
      );
    }),
  );
  it(
    "keeps positive field scope inside an owner call without entering the invoker dispatcher",
    isolated(async () => {
      await db.exec(
        "CREATE FUNCTION private.authorization_test_owner_phases(uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS 'SELECT public.campo_mie_fasi($1)';REVOKE ALL ON FUNCTION private.authorization_test_owner_phases(uuid) FROM PUBLIC;GRANT EXECUTE ON FUNCTION private.authorization_test_owner_phases(uuid) TO authenticated",
      );
      await q("SELECT set_config('authorization.test_restricted','true',true)");
      await override();
      const rows = (await val(
        "SELECT private.authorization_test_owner_phases($1)",
        [O],
      )) as Record<string, unknown>[];
      expect(rows.map((row) => row.id)).toEqual([F]);
      expect(rows[0].tu).toBe(true);
    }),
  );
  it(
    "refuses an unknown dispatcher body rather than replacing it with a generic wrapper",
    isolated(async () => {
      const original = await val(
        "SELECT prosrc FROM pg_proc WHERE oid='public.campo_mie_fasi(uuid)'::regprocedure",
      );
      await db.exec("SAVEPOINT changed_source");
      await db.exec(
        "CREATE OR REPLACE FUNCTION public.campo_mie_fasi(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS 'BEGIN RETURN ''[]''::jsonb;END'",
      );
      const sql = readFileSync(
        "supabase/migrations/20290901120000_action_permissions_field_existing_phase_rpc.sql",
        "utf8",
      );
      await expect(
        db.exec(
          sql.slice(sql.indexOf("DO $guard$"), sql.lastIndexOf("COMMIT;")),
        ),
      ).rejects.toThrow(/source changed/);
      await db.exec(
        "ROLLBACK TO SAVEPOINT changed_source;RELEASE SAVEPOINT changed_source",
      );
      expect(
        await val(
          "SELECT prosrc FROM pg_proc WHERE oid='public.campo_mie_fasi(uuid)'::regprocedure",
        ),
      ).toBe(original);
    }),
  );
});

it(
  "keeps parent denials on directly invoked positive child and quantity helpers",
  isolated(async () => {
    await override("deny", "assigned", true, "allow");
    for (const name of ["subphase", "quantity"])
      await rejectsRead(() =>
        val(`SELECT public.authorization_field_${name}_override($1)`, [O]),
      );
  }),
);

describe("existing public quantity RPC", () => {
  it(
    "retains inherited native totals and mixed-unit exclusion",
    isolated(async () => {
      await actor();
      const native = await val(
        "SELECT jsonb_agg(to_jsonb(q) ORDER BY q.subphase_id) FROM public.commercial_guard_rpc_770002($1) q",
        [O],
      );
      expect(await existingQuantities()).toEqual(native);
      expect(
        (await existingQuantities()).map((row) => row.subphase_id),
      ).toEqual([S, S2]);
    }),
  );
  it(
    "applies explicit scope and rechecks assignment revocation",
    isolated(async () => {
      await override("allow", "assigned", true, "allow");
      expect(await existingQuantities()).toEqual([
        { subphase_id: S, quantita: 5, unita: "m²" },
      ]);
      await owner();
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await actor();
      await rejectsRead(existingQuantities);
    }),
  );
  it(
    "blocks both parent and child denials without native fallback",
    isolated(async () => {
      await override("deny", "assigned", true, "allow");
      await rejectsRead(existingQuantities);
      await override("allow", "assigned", true, "deny");
      await rejectsRead(existingQuantities);
    }),
  );
  it(
    "bounds parent-only grants while retaining child RLS",
    isolated(async () => {
      await override();
      expect(await existingQuantities()).toEqual([
        { subphase_id: S, quantita: 5, unita: "m²" },
      ]);
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET children_visible=false",
      );
      await actor();
      expect(await existingQuantities()).toEqual([]);
    }),
  );
  it(
    "preserves service dispatch and public ACL without definer conversion",
    isolated(async () => {
      await override("deny", "assigned", true, "deny");
      await owner();
      await db.exec("SET ROLE service_role");
      const native = await val(
        "SELECT jsonb_agg(to_jsonb(q) ORDER BY q.subphase_id) FROM public.commercial_guard_rpc_770002($1) q",
        [O],
      );
      expect(await existingQuantities()).toEqual(native);
      await owner();
      expect(
        await val(
          "SELECT prosecdef FROM pg_proc WHERE oid='public.campo_quantita_sottofasi(uuid)'::regprocedure",
        ),
      ).toBe(false);
      expect(
        await val(
          "SELECT has_function_privilege('anon','public.campo_quantita_sottofasi(uuid)','EXECUTE')",
        ),
      ).toBe(false);
      expect(
        await val(
          "SELECT has_function_privilege('authenticated','public.campo_quantita_sottofasi(uuid)','EXECUTE')",
        ),
      ).toBe(true);
      await q("SELECT set_config('authorization.test_restricted','true',true)");
      await db.exec("SET ROLE service_role;SAVEPOINT original_quantity_guard");
      await expect(existingQuantities()).rejects.toMatchObject({
        code: "42501",
        message: "Authenticated resource-aware reader required",
      });
      await db.exec(
        "ROLLBACK TO SAVEPOINT original_quantity_guard;RELEASE SAVEPOINT original_quantity_guard",
      );
    }),
  );
  it(
    "rejects an unknown quantity dispatcher before replacing its body",
    isolated(async () => {
      await db.exec("SAVEPOINT changed_quantity_source");
      await db.exec(
        "CREATE OR REPLACE FUNCTION public.campo_quantita_sottofasi(p_order_id uuid) RETURNS TABLE(subphase_id uuid,quantita numeric,unita text) LANGUAGE plpgsql STABLE SECURITY INVOKER AS 'BEGIN RETURN;END'",
      );
      const sql = readFileSync(
        "supabase/migrations/20290901130000_action_permissions_field_existing_quantities_rpc.sql",
        "utf8",
      );
      await expect(
        db.exec(
          sql.slice(sql.indexOf("DO $guard$"), sql.lastIndexOf("COMMIT;")),
        ),
      ).rejects.toThrow(/source changed/);
      await db.exec(
        "ROLLBACK TO SAVEPOINT changed_quantity_source;RELEASE SAVEPOINT changed_quantity_source",
      );
    }),
  );
});

describe("existing public field role RPC", () => {
  const H = "60000000-0000-4000-8000-000000000010",
    H2 = "60000000-0000-4000-8000-000000000011",
    T = "60000000-0000-4000-8000-000000000012",
    G = "60000000-0000-4000-8000-000000000013",
    I = "60000000-0000-4000-8000-000000000014";
  const role = () =>
    val("SELECT public.campo_mio_ruolo($1)", [O]) as Promise<
      Record<string, unknown>
    >;
  const nobody = {
    capocantiere: false,
    esiste_capo: false,
    caposquadra: false,
  };
  const people = async () =>
    q(
      "INSERT INTO hr_profili(id,company_id,user_id) VALUES($1,$2,$3),($4,$2,NULL)",
      [H, A, U, H2],
    );
  it(
    "retains the inherited role source and its RLS denial",
    isolated(async () => {
      await actor();
      expect(await role()).toEqual(
        await val("SELECT public.commercial_guard_rpc_770003($1)", [O]),
      );
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await actor();
      expect(await role()).toBeNull();
    }),
  );
  it(
    "reads only operational booleans independently from CRM visibility",
    isolated(async () => {
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await override();
      expect(await role()).toEqual(nobody);
      expect(
        await val("SELECT public.authorization_field_role_override($1)", [O]),
      ).toEqual(nobody);
    }),
  );
  it(
    "distinguishes a named coordinator from an ordinary phase worker",
    isolated(async () => {
      await q(
        "INSERT INTO order_campo_assignments(company_id,order_id,user_id,is_capocantiere) VALUES($1,$2,$3,true)",
        [A, O, AUTH_ADMIN],
      );
      await override();
      expect(await role()).toEqual({ ...nobody, esiste_capo: true });
      await owner();
      await q(
        "UPDATE order_campo_assignments SET is_capocantiere=true WHERE user_id=$1",
        [U],
      );
      await actor();
      expect(await role()).toEqual({
        ...nobody,
        capocantiere: true,
        esiste_capo: true,
      });
    }),
  );
  it(
    "rechecks an ongoing custom responsibility and its revocation",
    isolated(async () => {
      await people();
      await q(
        "INSERT INTO programmazione_incarichi_cantiere(company_id,order_id,hr_profilo_id,ruolo) VALUES($1,$2,$3,'responsabile_personalizzato')",
        [A, O, H],
      );
      await override();
      expect(await role()).toEqual({
        ...nobody,
        capocantiere: true,
        esiste_capo: true,
      });
      await owner();
      await q("UPDATE programmazione_incarichi_cantiere SET attivo=false");
      await actor();
      expect(await role()).toEqual(nobody);
    }),
  );
  it(
    "does not mistake a responsible person without a login for an absent coordinator",
    isolated(async () => {
      await people();
      await q(
        "INSERT INTO programmazione_incarichi_cantiere(company_id,order_id,hr_profilo_id,ruolo,fino_chiusura) VALUES($1,$2,$3,'responsabile',true)",
        [A, O, H2],
      );
      await override();
      expect(await role()).toEqual({ ...nobody, esiste_capo: true });
      await owner();
      await q("UPDATE orders SET status='chiuso' WHERE id=$1", [O]);
      await actor();
      expect(await role()).toEqual(nobody);
      await owner();
      await q(
        "UPDATE programmazione_incarichi_cantiere SET fino_chiusura=false,dal=(now() AT TIME ZONE 'Europe/Rome')::date+1",
      );
      await actor();
      expect(await role()).toEqual(nobody);
      await owner();
      await q(
        "UPDATE programmazione_incarichi_cantiere SET dal=NULL,al=(now() AT TIME ZONE 'Europe/Rome')::date-1",
      );
      await actor();
      expect(await role()).toEqual(nobody);
    }),
  );
  it(
    "recognizes the team coordinator without promoting all team members",
    isolated(async () => {
      await people();
      await q(
        "INSERT INTO external_teams(id,company_id,kind,responsabile_hr_profilo_id) VALUES($1,$2,'interna',$3)",
        [T, A, H2],
      );
      await q(
        "INSERT INTO squadre_componenti(company_id,squadra_id,hr_profilo_id) VALUES($1,$2,$3)",
        [A, T, H],
      );
      await q(
        "INSERT INTO squadre_commesse(company_id,squadra_id,order_id,phase_id,capocantiere) VALUES($1,$2,$3,$4,true)",
        [A, T, O, F],
      );
      await override();
      expect(await role()).toEqual({ ...nobody, esiste_capo: true });
      await owner();
      await q(
        "UPDATE external_teams SET responsabile_hr_profilo_id=$1 WHERE id=$2",
        [H, T],
      );
      await actor();
      expect(await role()).toEqual({
        capocantiere: true,
        esiste_capo: true,
        caposquadra: true,
      });
      await owner();
      await q("UPDATE external_teams SET is_active=false");
      await actor();
      expect(await role()).toEqual(nobody);
    }),
  );
  it(
    "counts only today's published daily coordinator on the actual intervention",
    isolated(async () => {
      await people();
      await q(
        "INSERT INTO programmazione_giornate(id,company_id,giorno,stato) VALUES($1,$2,(now() AT TIME ZONE 'Europe/Rome')::date,'bozza')",
        [G, A],
      );
      await q(
        "INSERT INTO programmazione_interventi(id,company_id,giornata_id,order_id,fase_id,capo_hr_profilo_id) VALUES($1,$2,$3,$4,$5,$6)",
        [I, A, G, O, F, H2],
      );
      await q(
        "INSERT INTO programmazione_persone(intervento_id,company_id,hr_profilo_id) VALUES($1,$2,$3)",
        [I, A, H2],
      );
      await override();
      expect(await role()).toEqual(nobody);
      await owner();
      await q("UPDATE programmazione_giornate SET stato='pubblicata'");
      await actor();
      expect(await role()).toEqual({ ...nobody, esiste_capo: true });
      await owner();
      await q("DELETE FROM programmazione_persone");
      await actor();
      expect(await role()).toEqual(nobody);
      await owner();
      await q(
        "INSERT INTO programmazione_persone(intervento_id,company_id,hr_profilo_id) VALUES($1,$2,$3)",
        [I, A, H2],
      );
      await q("UPDATE programmazione_giornate SET giorno=giorno+1");
      await actor();
      expect(await role()).toEqual(nobody);
    }),
  );
  it(
    "retains explicit denial, readiness and assignment checks at the old name",
    isolated(async () => {
      await override("deny");
      await rejectsRead(role);
      await override("allow", "assigned", false);
      await rejectsRead(role);
      await override();
      await owner();
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await actor();
      await rejectsRead(role);
    }),
  );
  it(
    "does not derive operational authority from an HR hierarchy alone",
    isolated(async () => {
      await people();
      await q("UPDATE hr_profili SET responsabile_id=$1 WHERE id=$2", [H2, H]);
      await override();
      expect(await role()).toEqual(nobody);
    }),
  );
  it(
    "ignores foreign-company, ceased and expired coordinator sources",
    isolated(async () => {
      await people();
      await q(
        "INSERT INTO programmazione_incarichi_cantiere(company_id,order_id,hr_profilo_id,ruolo) VALUES($1,$2,$3,'responsabile')",
        [B, O, H2],
      );
      await override();
      expect(await role()).toEqual(nobody);
      await owner();
      await q("UPDATE programmazione_incarichi_cantiere SET company_id=$1", [
        A,
      ]);
      await q(
        "UPDATE hr_profili SET data_cessazione=(now() AT TIME ZONE 'Europe/Rome')::date-1 WHERE id=$1",
        [H2],
      );
      await actor();
      expect(await role()).toEqual(nobody);
      await owner();
      await q("UPDATE hr_profili SET data_cessazione=NULL WHERE id=$1", [H2]);
      await q(
        "UPDATE programmazione_incarichi_cantiere SET al=(now() AT TIME ZONE 'Europe/Rome')::date-1",
      );
      await actor();
      expect(await role()).toEqual(nobody);
    }),
  );
  it(
    "leaves trusted service, source guards and ACL intact",
    isolated(async () => {
      await override("deny");
      await owner();
      await db.exec("SET ROLE service_role");
      expect(await role()).toEqual(
        await val("SELECT public.commercial_guard_rpc_770003($1)", [O]),
      );
      await owner();
      expect(
        await val(
          "SELECT prosecdef FROM pg_proc WHERE oid='public.campo_mio_ruolo(uuid)'::regprocedure",
        ),
      ).toBe(false);
      expect(
        await val(
          "SELECT has_function_privilege('anon','public.campo_mio_ruolo(uuid)','EXECUTE')",
        ),
      ).toBe(false);
      expect(
        await val(
          "SELECT has_function_privilege('authenticated','private.authorization_field_has_coordinator(uuid,uuid,date)','EXECUTE')",
        ),
      ).toBe(false);
      await q("SELECT set_config('authorization.test_restricted','true',true)");
      await db.exec(
        "SET ROLE service_role;SAVEPOINT original_field_role_guard",
      );
      await expect(role()).rejects.toMatchObject({
        code: "42501",
        message: "Authenticated resource-aware reader required",
      });
      await db.exec(
        "ROLLBACK TO SAVEPOINT original_field_role_guard;RELEASE SAVEPOINT original_field_role_guard",
      );
    }),
  );
  it(
    "refuses an unknown role dispatcher source",
    isolated(async () => {
      await db.exec("SAVEPOINT changed_field_role_source");
      await db.exec(
        "CREATE OR REPLACE FUNCTION public.campo_mio_ruolo(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE AS 'BEGIN RETURN NULL;END'",
      );
      const sql = readFileSync(
        "supabase/migrations/20290901140000_action_permissions_field_existing_role_rpc.sql",
        "utf8",
      );
      await expect(
        db.exec(
          sql.slice(sql.indexOf("DO $guard$"), sql.lastIndexOf("COMMIT;")),
        ),
      ).rejects.toThrow(/source changed/);
      await db.exec(
        "ROLLBACK TO SAVEPOINT changed_field_role_source;RELEASE SAVEPOINT changed_field_role_source",
      );
    }),
  );
});

describe("physical operational read policies", () => {
  const rawPhases = async () =>
    (
      await db.query<{ id: string }>(
        "SELECT id FROM public.order_work_phases ORDER BY id",
      )
    ).rows.map((row) => row.id);
  const rawChildren = async () =>
    (
      await db.query<{ id: string }>(
        "SELECT id FROM public.order_work_subphases ORDER BY id",
      )
    ).rows.map((row) => row.id);
  it(
    "keeps native physical reads unchanged without an explicit rule",
    isolated(async () => {
      await actor();
      expect(
        await val("SELECT public.authorization_field_table_context()"),
      ).toEqual({});
      expect(await rawPhases()).toEqual([F, F2]);
      expect(await rawChildren()).toEqual([S, S2, S3]);
    }),
  );
  it(
    "bounds both physical readers to the authoritative assigned phase",
    isolated(async () => {
      await override();
      expect(await rawPhases()).toEqual([F]);
      expect(await rawChildren()).toEqual([S, S3]);
      const context = (await val(
        "SELECT public.authorization_field_table_context()",
      )) as Record<string, { phases: Record<string, boolean> }>;
      expect(context[A].phases).toEqual({ [F]: true });
    }),
  );
  it(
    "does not turn a positive operational rule into a native source grant",
    isolated(async () => {
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await override();
      expect(await rawPhases()).toEqual([]);
      expect(await rawChildren()).toEqual([]);
      expect((await read()).map((row) => row.id)).toEqual([F]);
    }),
  );
  it(
    "keeps independent phase and child denials on the physical tables",
    isolated(async () => {
      await override("deny");
      expect(await rawPhases()).toEqual([]);
      expect(await rawChildren()).toEqual([]);
      await override("allow", "assigned", true, "deny");
      expect(await rawPhases()).toEqual([F]);
      expect(await rawChildren()).toEqual([]);
      await owner();
      await q(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.5.3": { decision: "deny", scope: "assigned" },
            },
          }),
          U,
          A,
        ],
      );
      await actor();
      expect(await rawPhases()).toEqual([F, F2]);
      expect(await rawChildren()).toEqual([]);
    }),
  );
  it(
    "keeps the office's independent order-reader alternative",
    isolated(async () => {
      await owner();
      await q("UPDATE user_roles SET role='company_staff' WHERE user_id=$1", [
        U,
      ]);
      await q(
        "UPDATE staff_permissions SET can_view_orders=true WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await override("deny");
      expect(await rawPhases()).toEqual([F, F2]);
      expect(await rawChildren()).toEqual([S, S2, S3]);
      await rejectsRead();
    }),
  );
  it(
    "does not turn a worker's coarse flag into an office entry role",
    isolated(async () => {
      await q(
        "UPDATE staff_permissions SET can_view_orders=true WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await override();
      expect(await rawPhases()).toEqual([F]);
      expect(await rawChildren()).toEqual([S, S3]);
    }),
  );
  it(
    "leaves the platform administrator's native alternatives untouched",
    isolated(async () => {
      await q("UPDATE profiles SET company_id=$1 WHERE id=$2", [B, AUTH_ADMIN]);
      await q("UPDATE user_roles SET role='super_admin' WHERE user_id=$1", [
        AUTH_ADMIN,
      ]);
      await q(
        "INSERT INTO staff_permissions(user_id,company_id,action_permissions) VALUES($1,$2,$3::jsonb) ON CONFLICT(user_id,company_id) DO UPDATE SET action_permissions=EXCLUDED.action_permissions",
        [
          AUTH_ADMIN,
          A,
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.5.2": { decision: "deny", scope: "assigned" },
            },
          }),
        ],
      );
      await actor(AUTH_ADMIN);
      expect(
        await val("SELECT public.authorization_field_table_context()"),
      ).toEqual({});
    }),
  );
  it(
    "rechecks assignment revocation and unready field rules on raw reads",
    isolated(async () => {
      await override("allow", "assigned", false);
      expect(await rawPhases()).toEqual([]);
      expect(await rawChildren()).toEqual([]);
      await override();
      await owner();
      await q("DELETE FROM order_employees WHERE order_id=$1", [O]);
      await actor();
      expect(await rawPhases()).toEqual([]);
      expect(await rawChildren()).toEqual([]);
    }),
  );
});

describe("bounded field state commands", () => {
  const command = (kind = "subphase", id = S, complete = true) =>
    val("SELECT public.authorization_field_state_command($1,$2,$3)", [
      kind,
      id,
      complete,
    ]);
  const statePolicy = async (
    extra: Record<string, { decision: string; scope: string }> = {},
    readOnly = false,
  ) => {
    await owner();
    await q(
      "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7','trasversale.5.8')",
    );
    await q(
      "UPDATE staff_permissions SET sola_lettura=$1,action_permissions=$2::jsonb WHERE user_id=$3 AND company_id=$4",
      [
        readOnly,
        JSON.stringify({
          version: 1,
          actions: {
            "trasversale.5.4": { decision: "allow", scope: "assigned" },
            ...extra,
          },
        }),
        U,
        A,
      ],
    );
    await actor();
  };
  const denied = async (fn: () => Promise<unknown>) => {
    await db.exec("SAVEPOINT state_denial");
    await expect(fn()).rejects.toMatchObject({ code: "42501" });
    await db.exec(
      "ROLLBACK TO SAVEPOINT state_denial;RELEASE SAVEPOINT state_denial",
    );
  };
  it(
    "keeps inherited writes inside the native invoker guard",
    isolated(async () => {
      await actor();
      expect(await command()).toEqual({
        id: S,
        kind: "subphase",
        complete: true,
      });
      await owner();
      expect(
        await val("SELECT percentuale FROM order_work_subphases WHERE id=$1", [
          S,
        ]),
      ).toBe(100);
      expect(
        await val("SELECT fatta_da FROM order_work_subphases WHERE id=$1", [S]),
      ).toBe(U);
    }),
  );
  it(
    "allows explicit assigned completion with hidden CRM without exposing finance",
    isolated(async () => {
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await statePolicy();
      expect(await command()).toEqual({
        id: S,
        kind: "subphase",
        complete: true,
      });
      await owner();
      expect(
        await val("SELECT percentuale FROM order_work_subphases WHERE id=$1", [
          S,
        ]),
      ).toBe(100);
      expect(
        await val(
          "SELECT importo_venduto::text FROM order_work_phases WHERE id=$1",
          [F],
        ),
      ).toBe("12345");
    }),
  );
  it(
    "refuses an unassigned phase even though a derived site access row remains",
    isolated(async () => {
      await statePolicy();
      await denied(() => command("subphase", S2));
      await owner();
      expect(
        await val("SELECT fatta FROM order_work_subphases WHERE id=$1", [S2]),
      ).toBe(false);
    }),
  );
  it(
    "rechecks blocked identities, readiness and readonly",
    isolated(async () => {
      await statePolicy({}, true);
      await denied(() => command());
      await statePolicy();
      await owner();
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await denied(() => command());
      await owner();
      await q("UPDATE profiles SET is_blocked=false WHERE id=$1", [U]);
      await q(
        "UPDATE private.authorization_actions SET binding_ready=false WHERE action_id='trasversale.5.4'",
      );
      await actor();
      await denied(() => command());
    }),
  );
  it(
    "keeps a dedicated reopen denial and cannot trust an inherited missing grant",
    isolated(async () => {
      await statePolicy({
        "trasversale.5.7": { decision: "deny", scope: "assigned" },
      });
      await command();
      await denied(() => command("subphase", S, false));
      await owner();
      await q(
        "UPDATE private.authorization_test_field_source SET visible=false",
      );
      await statePolicy();
      await denied(() => command("subphase", S, false));
      await statePolicy({
        "trasversale.5.7": { decision: "allow", scope: "assigned" },
      });
      expect(await command("subphase", S, false)).toEqual({
        id: S,
        kind: "subphase",
        complete: false,
      });
    }),
  );
  it(
    "honors a reopen-only denial even when state permission is inherited",
    isolated(async () => {
      await actor();
      await command();
      await owner();
      await q(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.5.7": { decision: "deny", scope: "assigned" },
            },
          }),
          U,
          A,
        ],
      );
      await actor();
      await denied(() => command("subphase", S, false));
    }),
  );
  it(
    "preserves a legitimate native reopen when its separate rule is inherited",
    isolated(async () => {
      await statePolicy();
      await command();
      expect(await command("subphase", S, false)).toEqual({
        id: S,
        kind: "subphase",
        complete: false,
      });
    }),
  );
  it(
    "honors explicit parent and child read denials before any write",
    isolated(async () => {
      await statePolicy({
        "trasversale.5.2": { decision: "deny", scope: "assigned" },
      });
      await denied(() => command());
      await statePolicy({
        "trasversale.5.3": { decision: "deny", scope: "assigned" },
      });
      await denied(() => command());
    }),
  );
  it(
    "applies the company rule using operational nominations",
    isolated(async () => {
      await q(
        "INSERT INTO company_fasi_settings(company_id,chi_spunta) VALUES($1,'capi')",
        [A],
      );
      await q(
        "INSERT INTO order_campo_assignments(company_id,order_id,user_id,is_capocantiere) VALUES($1,$2,$3,true)",
        [A, O, AUTH_ADMIN],
      );
      await statePolicy();
      await denied(() => command());
      await owner();
      await q(
        "UPDATE company_fasi_settings SET chi_spunta='chi_la_fa' WHERE company_id=$1",
        [A],
      );
      await actor();
      expect(await command()).toEqual({
        id: S,
        kind: "subphase",
        complete: true,
      });
    }),
  );
  it(
    "does not let a state command close a parent instead of its children",
    isolated(async () => {
      await statePolicy();
      await db.exec("SAVEPOINT parent_with_children");
      await expect(command("phase", F)).rejects.toMatchObject({
        code: "22023",
      });
      await db.exec(
        "ROLLBACK TO SAVEPOINT parent_with_children;RELEASE SAVEPOINT parent_with_children",
      );
      await owner();
      await q("DELETE FROM order_work_subphases WHERE phase_id=$1", [F]);
      await actor();
      expect(await command("phase", F)).toEqual({
        id: F,
        kind: "phase",
        complete: true,
      });
      await owner();
      expect(
        await val("SELECT completata_da FROM order_work_phases WHERE id=$1", [
          F,
        ]),
      ).toBe(U);
    }),
  );
  it(
    "retains the native guard source rather than testing a simplified replacement",
    isolated(async () => {
      expect(
        await val(
          "SELECT md5(prosrc) FROM pg_proc WHERE oid='public.fase_campi_protetti()'::regprocedure",
        ),
      ).toBe("d6e2a005774717410e141de7858e72d1");
      expect(
        await val(
          "SELECT md5(prosrc) FROM pg_proc WHERE oid='public.sottofase_guardia()'::regprocedure",
        ),
      ).toBe("00bda1b3c688a3965acb176408f1206c");
    }),
  );
  it.each([false, true])(
    "does not repeat native write effects for an already applied completion, explicit=%s",
    async (explicit) =>
      isolated(async () => {
        await db.exec(
          "CREATE TEMP TABLE state_write_effects(n integer);INSERT INTO state_write_effects VALUES(0);CREATE FUNCTION pg_temp.state_effect_counter() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS 'BEGIN UPDATE pg_temp.state_write_effects SET n=n+1;RETURN NEW;END';CREATE TRIGGER state_effect_count AFTER UPDATE ON public.order_work_subphases FOR EACH ROW EXECUTE FUNCTION pg_temp.state_effect_counter()",
        );
        if (explicit) await statePolicy();
        else await actor();
        await command();
        await command();
        await owner();
        expect(await val("SELECT n FROM state_write_effects")).toBe(1);
      })(),
  );
  it(
    "retains the native UPDATE policy even for a request that would not change state",
    isolated(async () => {
      await db.exec(
        "CREATE POLICY state_test_no_update ON public.order_work_subphases AS RESTRICTIVE FOR UPDATE TO authenticated USING(false) WITH CHECK(false)",
      );
      await actor();
      await denied(() => command("subphase", S, false));
    }),
  );
});
