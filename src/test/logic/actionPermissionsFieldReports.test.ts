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
};
const insert = (payload: Payload = {}, user = U, company = A) =>
  q(
    "INSERT INTO campo_rapportini(id,company_id,order_id,user_id,fasi_lavorate,materiali_usati,campi_extra) VALUES(gen_random_uuid(),$1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb) RETURNING id",
    [
      company,
      O,
      user,
      JSON.stringify(payload.fasi_lavorate ?? null),
      JSON.stringify(payload.materiali_usati ?? null),
      JSON.stringify(payload.campi_extra ?? null),
    ],
  );
const phase = (id = F, children?: Record<string, unknown>) => ({
  fasi_lavorate: [{ phase_id: id, percentuale: 0, ...children }],
});
const policy = async (rules: Record<string, string>, ready = true) => {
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
    ["170000", "field_report_scope"],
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
