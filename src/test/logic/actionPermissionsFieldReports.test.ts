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
import { authorizationFieldFixture } from "../fixtures/authorizationField";
import { authorizationFieldReportFixture } from "../fixtures/authorizationFieldReports";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
const O = "af170000-0000-4000-8000-000000000001",
  F = "af170000-0000-4000-8000-000000000002",
  F2 = "af170000-0000-4000-8000-000000000003",
  S = "af170000-0000-4000-8000-000000000004",
  S2 = "af170000-0000-4000-8000-000000000005",
  E = "af170000-0000-4000-8000-000000000006";
let db: PGlite;
const q = (sql: string, args: unknown[] = []) => db.query(sql, args);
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
type Payload = {
  fasi_lavorate?: unknown;
  materiali_usati?: unknown;
  campi_extra?: unknown;
  percentuale_avanzamento?: number;
};
const insert = (payload: Payload = {}, user = U, company = A) =>
  db.query<{ id: string }>(
    "INSERT INTO campo_rapportini(id,company_id,order_id,user_id,fasi_lavorate,materiali_usati,campi_extra,percentuale_avanzamento) VALUES(gen_random_uuid(),$1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7) RETURNING id",
    [
      company,
      O,
      user,
      JSON.stringify(payload.fasi_lavorate ?? null),
      JSON.stringify(payload.materiali_usati ?? null),
      JSON.stringify(payload.campi_extra ?? null),
      payload.percentuale_avanzamento ?? 0,
    ],
  );
const phase = (id = F, children?: Record<string, unknown>) => ({
  fasi_lavorate: [{ phase_id: id, percentuale: 0, ...children }],
});
const policy = async (rules: Record<string, string>, ready = true) => {
  await owner();
  await q(
    "UPDATE private.authorization_actions SET binding_ready=$1,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.2','trasversale.5.3','trasversale.5.5','trasversale.5.8')",
    [ready],
  );
  await q(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: Object.fromEntries(
          Object.entries(rules).map(([id, decision]) => [
            "trasversale.5." + id,
            { decision, scope: "assigned" },
          ]),
        ),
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
  await db.exec(authorizationFieldReportFixture);
  for (const [v, n] of [
    ["010000", "compatibility"],
    ["020000", "runtime"],
    ["050000", "field_scopes"],
    ["070000", "field_reads"],
    ["150000", "field_raw_reads"],
    ["170000", "field_report_scope"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20290911${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290912040000_action_permissions_field_report_progress.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290912060000_action_permissions_field_progress_permissions.sql",
      "utf8",
    ),
  );
  await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [U]);
  await q("INSERT INTO orders(id,company_id) VALUES($1,$2)", [O, A]);
  await q(
    "INSERT INTO order_work_phases(id,company_id,order_id) VALUES($1,$3,$4),($2,$3,$4)",
    [F, F2, A, O],
  );
  await q(
    "INSERT INTO order_work_subphases(id,phase_id) VALUES($1,$2),($3,$4)",
    [S, F, S2, F2],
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
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe("report progress permission without blocking hours or state ticks", () => {
  it(
    "treats a historical null and zero as the same absent global declaration",
    isolated(async () => {
      await actor();
      const id = (
        await insert(phase(F, { sottofasi_avanzate: [{ id: S, quantita: 2 }] }))
      ).rows[0].id;
      await owner();
      await q(
        "UPDATE campo_rapportini SET percentuale_avanzamento=NULL WHERE id=$1",
        [id],
      );
      await policy({ "5": "deny" });
      expect(
        (
          await q(
            "UPDATE campo_rapportini SET ore_lavorate=8,percentuale_avanzamento=0,fasi_lavorate=fasi_lavorate WHERE id=$1 RETURNING id",
            [id],
          )
        ).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "keeps inherited progress declarations unchanged",
    isolated(async () => {
      await actor();
      expect(
        (
          await insert(
            phase(F, { sottofasi_avanzate: [{ id: S, quantita: 2 }] }),
          )
        ).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "blocks a quantity declaration even when the phase read is inherited",
    isolated(async () => {
      await policy({ "5": "deny" });
      await expect(
        insert(phase(F, { sottofasi_avanzate: [{ id: S, quantita: 2 }] })),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "keeps hours and phase references available with zero progress",
    isolated(async () => {
      await policy({ "5": "deny" });
      expect((await insert(phase(F))).rows).toHaveLength(1);
    }),
  );
  it(
    "does not mistake the aggregate of state ticks for a quantity declaration",
    isolated(async () => {
      await policy({ "5": "deny" });
      expect(
        (await insert(phase(F, { percentuale: 100, sottofasi_fatte: [S] })))
          .rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "rejects a flat phase declaration without changing the report",
    isolated(async () => {
      await owner();
      await q("DELETE FROM order_work_subphases WHERE id=$1", [S]);
      await policy({ "5": "deny" });
      await expect(insert(phase(F, { percentuale: 25 }))).rejects.toMatchObject(
        { code: "42501" },
      );
    }),
  );
  it(
    "rejects order-wide progress for a phase-only execution grant",
    isolated(async () => {
      await policy({ "5": "allow" });
      await expect(
        insert({ percentuale_avanzamento: 25 }),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "permits the existing whole-order assignee to declare order progress",
    isolated(async () => {
      await owner();
      await q(
        "UPDATE order_campo_assignments SET da_lavori=false WHERE user_id=$1",
        [U],
      );
      await policy({ "5": "allow" });
      expect((await insert({ percentuale_avanzamento: 25 })).rows).toHaveLength(
        1,
      );
    }),
  );
  it(
    "accepts a measured child of the authoritative assigned phase",
    isolated(async () => {
      await policy({ "5": "allow" });
      expect(
        (
          await insert(
            phase(F, { sottofasi_avanzate: [{ id: S, quantita: 2 }] }),
          )
        ).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "rejects another phase when only progress has an explicit grant",
    isolated(async () => {
      await policy({ "5": "allow" });
      await expect(
        insert(phase(F2, { sottofasi_avanzate: [{ id: S2, quantita: 2 }] })),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "does not borrow a measured child from another parent",
    isolated(async () => {
      await policy({ "5": "allow" });
      await expect(
        insert(phase(F, { sottofasi_avanzate: [{ id: S2, quantita: 2 }] })),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "cannot turn stale materialized access into a current execution assignment",
    isolated(async () => {
      await owner();
      await q("DELETE FROM order_employees WHERE employee_id=$1", [E]);
      await policy({ "5": "allow" });
      await expect(
        insert(phase(F, { sottofasi_avanzate: [{ id: S, quantita: 2 }] })),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "keeps an unready positive progress binding closed",
    isolated(async () => {
      await policy({ "5": "allow" }, false);
      await expect(
        insert(phase(F, { sottofasi_avanzate: [{ id: S, quantita: 2 }] })),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "preserves saved declarations while only hours are corrected after a denial",
    isolated(async () => {
      await actor();
      const id = (
        await insert(phase(F, { sottofasi_avanzate: [{ id: S, quantita: 2 }] }))
      ).rows[0].id;
      await policy({ "5": "deny" });
      expect(
        (
          await q(
            "UPDATE campo_rapportini SET ore_lavorate=8,fasi_lavorate=fasi_lavorate WHERE id=$1 RETURNING id",
            [id],
          )
        ).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "does not grant progress through an explicit allow in read-only mode",
    isolated(async () => {
      await owner();
      await q(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await policy({ "5": "allow" });
      await expect(
        insert(phase(F, { sottofasi_avanzate: [{ id: S, quantita: 2 }] })),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
});

describe("bounded progress explanation for the current actor", () => {
  type Receipt = {
    actor: string;
    company: string;
    order: string;
    revision: number;
    mode: "inherit" | "explicit";
    order_progress: boolean | null;
    phases: { id: string; progress: boolean | null }[];
  };
  const permissions = async (phases = [F, F2]) =>
    (
      await db.query<{ receipt: Receipt }>(
        "SELECT public.authorization_field_progress_permissions($1,$2,$3::uuid[]) AS receipt",
        [A, O, phases],
      )
    ).rows[0].receipt;
  it(
    "keeps inheritance distinct from an explicit grant",
    isolated(async () => {
      await actor();
      expect(await permissions()).toEqual({
        actor: U,
        company: A,
        order: O,
        revision: 0,
        mode: "inherit",
        order_progress: null,
        phases: [
          { id: F, progress: null },
          { id: F2, progress: null },
        ],
      });
    }),
  );
  it(
    "returns only requested IDs and their verified progress decisions",
    isolated(async () => {
      await policy({ "5": "allow" });
      expect(await permissions([F2, F, F])).toMatchObject({
        mode: "explicit",
        order_progress: false,
        phases: [
          { id: F, progress: true },
          { id: F2, progress: false },
        ],
      });
    }),
  );
  it(
    "does not open a positive binding before its complete contract is ready",
    isolated(async () => {
      await policy({ "5": "allow" }, false);
      expect((await permissions()).phases).toEqual([
        { id: F, progress: false },
        { id: F2, progress: false },
      ]);
    }),
  );
  it(
    "separates a progress denial from hours and native report authority",
    isolated(async () => {
      await policy({ "5": "deny" });
      expect(await permissions()).toMatchObject({
        mode: "explicit",
        order_progress: false,
        phases: [
          { id: F, progress: false },
          { id: F2, progress: false },
        ],
      });
      expect((await insert()).rows).toHaveLength(1);
    }),
  );
  it(
    "intersects an explicit parent read denial",
    isolated(async () => {
      await policy({ "5": "allow", "2": "deny" });
      expect((await permissions()).phases[0].progress).toBe(false);
    }),
  );
  it(
    "intersects an explicit child read denial for measured children",
    isolated(async () => {
      await policy({ "5": "allow", "3": "deny" });
      expect((await permissions()).phases[0].progress).toBe(false);
    }),
  );
  it(
    "rechecks removal of the actual phase assignment",
    isolated(async () => {
      await owner();
      await q("DELETE FROM order_employees WHERE employee_id=$1", [E]);
      await policy({ "5": "allow" });
      expect((await permissions()).phases[0].progress).toBe(false);
    }),
  );
  it(
    "does not infer whole-order execution from one assigned phase",
    isolated(async () => {
      await policy({ "5": "allow" });
      expect((await permissions([])).order_progress).toBe(false);
    }),
  );
  it(
    "permits whole-order execution only from the actual general assignment",
    isolated(async () => {
      await owner();
      await q(
        "UPDATE order_campo_assignments SET da_lavori=false WHERE user_id=$1",
        [U],
      );
      await policy({ "5": "allow" });
      expect((await permissions()).order_progress).toBe(true);
    }),
  );
  it(
    "keeps coordination separate from personal phase execution",
    isolated(async () => {
      await owner();
      await q(
        "UPDATE order_campo_assignments SET is_capocantiere=true WHERE user_id=$1",
        [U],
      );
      await policy({ "5": "allow" });
      expect((await permissions()).phases[1].progress).toBe(true);
      await policy({ "5": "allow", "8": "deny" });
      expect((await permissions()).phases).toEqual([
        { id: F, progress: true },
        { id: F2, progress: false },
      ]);
    }),
  );
  it(
    "does not turn a foreign phase ID into a new row projection",
    isolated(async () => {
      await policy({ "5": "allow" });
      expect((await permissions([B])).phases).toEqual([
        { id: B, progress: false },
      ]);
    }),
  );
  it(
    "rejects null, multidimensional and oversized requests",
    isolated(async () => {
      await actor();
      for (const expression of [
        "NULL::uuid[]",
        `ARRAY[ARRAY['${F}'::uuid]]`,
        `array_fill('${F}'::uuid,ARRAY[1001])`,
      ]) {
        await db.exec("SAVEPOINT bounded");
        await expect(
          q(
            `SELECT public.authorization_field_progress_permissions($1,$2,${expression})`,
            [A, O],
          ),
        ).rejects.toMatchObject({ code: "22023" });
        await db.exec(
          "ROLLBACK TO SAVEPOINT bounded;RELEASE SAVEPOINT bounded",
        );
      }
    }),
  );
  it(
    "rejects a foreign company despite caller-supplied policy bounds",
    isolated(async () => {
      await actor();
      await expect(
        q(
          "SELECT public.authorization_field_progress_permissions($1,$2,$3::uuid[])",
          [B, O, [F]],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it("has no caller identity argument and excludes anonymous/service entry", async () => {
    await owner();
    expect(
      (
        await q(
          "SELECT proargnames FROM pg_proc WHERE oid='public.authorization_field_progress_permissions(uuid,uuid,uuid[])'::regprocedure",
        )
      ).rows,
    ).toEqual([{ proargnames: ["_company", "_order", "_phases"] }]);
    for (const role of ["anon", "service_role"])
      expect(
        (
          await q(
            "SELECT has_function_privilege($1,'public.authorization_field_progress_permissions(uuid,uuid,uuid[])','EXECUTE') AS callable",
            [role],
          )
        ).rows,
      ).toEqual([{ callable: false }]);
  });
});
describe("restrictive report payload scope, without a new report grant", () => {
  it(
    "inherits the original write unchanged with no active field rules",
    isolated(async () => {
      await actor();
      expect((await insert(phase(F2))).rows).toHaveLength(1);
    }),
  );
  it(
    "keeps hours-only reports independent from a phase read denial",
    isolated(async () => {
      await policy({ "2": "deny", "3": "deny" });
      expect((await insert()).rows).toHaveLength(1);
    }),
  );
  it(
    "accepts the authoritative assigned phase and its children",
    isolated(async () => {
      await policy({ "2": "allow", "3": "allow" });
      expect(
        (
          await insert(
            phase(F, {
              sottofasi_fatte: [S],
              sottofasi_lavorate: [S],
              sottofasi_avanzate: [{ id: S, percentuale: 10 }],
            }),
          )
        ).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "rejects a stale offline reference to an unassigned phase",
    isolated(async () => {
      await policy({ "2": "allow" });
      await expect(insert(phase(F2))).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "applies an explicit parent denial to the report too",
    isolated(async () => {
      await policy({ "2": "deny", "3": "allow" });
      await expect(insert(phase())).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "a child denial does not revoke a phase-only work entry",
    isolated(async () => {
      await policy({ "2": "allow", "3": "deny" });
      expect((await insert(phase())).rows).toHaveLength(1);
    }),
  );
  for (const key of [
    "sottofasi_fatte",
    "sottofasi_lavorate",
    "sottofasi_avanzate",
  ])
    it(
      `rejects denied children in ${key}`,
      isolated(async () => {
        await policy({ "2": "allow", "3": "deny" });
        await expect(
          insert(
            phase(F, {
              [key]:
                key === "sottofasi_avanzate" ? [{ id: S, quantita: 2 }] : [S],
            }),
          ),
        ).rejects.toMatchObject({ code: "42501" });
      }),
    );
  it(
    "cannot smuggle another parent’s child under the assigned phase",
    isolated(async () => {
      await policy({ "2": "allow", "3": "allow" });
      await expect(
        insert(phase(F, { sottofasi_fatte: [S2] })),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "a child-only rule bounds that child without silently granting its parent",
    isolated(async () => {
      await policy({ "3": "allow" });
      expect((await insert(phase(F2))).rows).toHaveLength(1);
      await expect(
        insert(phase(F2, { sottofasi_lavorate: [S2] })),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "bounds material phase references even without fasi_lavorate",
    isolated(async () => {
      await policy({ "2": "allow" });
      await expect(
        insert({
          materiali_usati: [{ nome: "Item", quantita: 1, fase_id: F2 }],
        }),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "bounds custom phase fields even without fasi_lavorate",
    isolated(async () => {
      await policy({ "2": "allow" });
      await expect(
        insert({
          campi_extra: [{ chiave: "nota", valore: "QA", phase_id: F2 }],
        }),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "preserves general materials and custom fields without phase references",
    isolated(async () => {
      await policy({ "2": "deny" });
      expect(
        (
          await insert({
            materiali_usati: [{ nome: "Item", quantita: 1 }],
            campi_extra: [{ chiave: "nota", valore: "QA" }],
          })
        ).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "rechecks revoked assignments when the queued report finally arrives",
    isolated(async () => {
      await policy({ "2": "allow" });
      await owner();
      await q("DELETE FROM order_employees WHERE employee_id=$1", [E]);
      await actor();
      await expect(insert(phase())).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "does not turn a positive field rule into an INSERT RLS grant",
    isolated(async () => {
      await policy({ "2": "allow" });
      await q(
        "SELECT set_config('authorization.test_native_report','false',true)",
      );
      await expect(insert(phase())).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "does not accept an unready positive binding",
    isolated(async () => {
      await policy({ "2": "allow" }, false);
      await expect(insert(phase())).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "retains the native blocked-user denial",
    isolated(async () => {
      await policy({ "2": "allow" });
      await owner();
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      await actor();
      await expect(insert(phase())).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "does not let a rule impersonate another report owner",
    isolated(async () => {
      await policy({ "2": "allow" });
      await expect(insert(phase(), AUTH_ADMIN)).rejects.toMatchObject({
        code: "42501",
      });
    }),
  );
  it(
    "retains native tenant isolation",
    isolated(async () => {
      await policy({ "2": "allow" });
      await expect(insert(phase(), U, B)).rejects.toMatchObject({
        code: "42501",
      });
    }),
  );
  it(
    "preserves the independent office report path despite a dormant field denial",
    isolated(async () => {
      await policy({ "2": "deny", "3": "deny" });
      await owner();
      await q("UPDATE user_roles SET role='company_staff' WHERE user_id=$1", [
        U,
      ]);
      await actor();
      expect((await insert(phase(F2))).rows).toHaveLength(1);
    }),
  );
  it(
    "rechecks payload scope on corrections, rather than only on INSERT",
    isolated(async () => {
      await policy({ "2": "allow" });
      const r = (await insert(phase())).rows[0] as { id: string };
      await expect(
        q("UPDATE campo_rapportini SET fasi_lavorate=$1::jsonb WHERE id=$2", [
          JSON.stringify(phase(F2).fasi_lavorate),
          r.id,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  for (const p of [
    { fasi_lavorate: {} },
    { fasi_lavorate: [{}] },
    phase("invalid"),
    phase(F, { sottofasi_fatte: { id: S } }),
    phase(F, { sottofasi_avanzate: [{ id: 2 }] }),
  ])
    it(
      "rejects malformed operational references explicitly",
      isolated(async () => {
        await policy({ "2": "allow", "3": "allow" });
        await expect(insert(p)).rejects.toMatchObject({ code: "22023" });
      }),
    );
  it(
    "exposes no callable actor/company override or trigger function",
    isolated(async () => {
      await owner();
      const r = await q(
        "SELECT has_function_privilege('authenticated','private.authorization_field_report_scope_guard()','EXECUTE') AS callable",
      );
      expect(r.rows).toEqual([{ callable: false }]);
    }),
  );
});
