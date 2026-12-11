import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
import { authorizationFieldFixture } from "../fixtures/authorizationField";
let db: PGlite;
const id = (n: number) =>
  `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [O, O2, OB, F, F2, F3, FB, E, H, T, H2, S, G, I] = Array.from(
  { length: 14 },
  (_, n) => id(n + 1),
);
const day = "2026-12-04";
const q = <T>(sql: string, args: unknown[] = []) => db.query<T>(sql, args);
const val = async (sql: string, args: unknown[] = []) =>
  Object.values((await q(sql, args)).rows[0] as Record<string, unknown>)[0];
type Context = {
  assigned: boolean;
  whole_order: boolean;
  execution_whole_order: boolean;
  coordinator: boolean;
  team_leader: boolean;
  phase_ids: string[];
};
const context = async (
  company = A,
  order = O,
  user = U,
  date: string | null = day,
): Promise<Context> => {
  const previous = await val(
    "SELECT private.authorization_field_assignment($1,$2,$3,$4::date)",
    [company, user, order, date],
  );
  const batched = await q<{ context: Context }>(
    "SELECT context FROM private.authorization_field_assignments($1,$2,ARRAY[$3::uuid],$4::date)",
    [company, user, order, date],
  );
  const next = batched.rows[0]?.context ?? noAccess;
  expect(next).toEqual(previous);
  return next;
};
const isolated = (fn: () => Promise<void>) => async () => {
  await db.exec("BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK");
  }
};
const noAccess: Context = {
  assigned: false,
  whole_order: false,
  execution_whole_order: false,
  coordinator: false,
  team_leader: false,
  phase_ids: [],
};
const addManual = (flags = "") =>
  q(
    `INSERT INTO order_campo_assignments(company_id,order_id,user_id${flags ? ", " + flags.split("=")[0] : ""}) VALUES($1,$2,$3${flags ? ", " + flags.split("=")[1] : ""})`,
    [A, O, U],
  );
const addPersonPhase = (phase = F) =>
  q(
    "INSERT INTO order_employees(order_id,employee_id,phase_id) VALUES($1,$2,$3)",
    [O, E, phase],
  );
const addTeam = (leader = false) =>
  q(
    "INSERT INTO external_teams(id,company_id,kind,responsabile_hr_profilo_id) VALUES($1,$2,'interna',$3)",
    [T, A, leader ? H : H2],
  );
const addTeamMember = () =>
  q(
    "INSERT INTO squadre_componenti(company_id,squadra_id,hr_profilo_id) VALUES($1,$2,$3)",
    [A, T, H],
  );
const addTeamAssignment = (phase: string | null = F) =>
  q(
    "INSERT INTO squadre_commesse(company_id,squadra_id,order_id,phase_id) VALUES($1,$2,$3,$4)",
    [A, T, O, phase],
  );
const addOngoing = (team = false, role = "operaio") =>
  q(
    "INSERT INTO programmazione_incarichi_cantiere(company_id,order_id,hr_profilo_id,squadra_id,ruolo) VALUES($1,$2,$3,$4,$5)",
    [A, O, team ? null : H, team ? T : null, role],
  );
const addSubcontract = async (state = "attivo") => {
  await q(
    "INSERT INTO subappaltatori(id,company_id,user_id) VALUES($1,$2,$3)",
    [S, A, U],
  );
  await q(
    "INSERT INTO subappaltatori_sicurezza(id,company_id,campo_subappaltatore_id) VALUES($1,$2,$3)",
    [id(70), A, S],
  );
  await q(
    "INSERT INTO contratti_subappalto(id,company_id,order_id,subappaltatore_id,stato) VALUES($1,$2,$3,$4,$5)",
    [id(71), A, O, id(70), state],
  );
};
const addDaily = async (published = true, leader = false) => {
  await q(
    "INSERT INTO programmazione_giornate(id,company_id,giorno,stato) VALUES($1,$2,$3,$4)",
    [G, A, day, published ? "pubblicata" : "bozza"],
  );
  await q(
    "INSERT INTO programmazione_interventi(id,company_id,giornata_id,order_id,fase_id,capo_hr_profilo_id) VALUES($1,$2,$3,$4,$5,$6)",
    [I, A, G, O, F, leader ? H : H2],
  );
  await q(
    "INSERT INTO programmazione_persone(intervento_id,company_id,hr_profilo_id) VALUES($1,$2,$3)",
    [I, A, H],
  );
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationFieldFixture);
  for (const name of [
    "20290911010000_action_permissions_compatibility.sql",
    "20290911050000_action_permissions_field_scopes.sql",
    "20290911090000_action_permissions_field_assignment_batch.sql",
  ])
    await db.exec(readFileSync(`supabase/migrations/${name}`, "utf8"));
  await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [U]);
  await q("INSERT INTO orders(id,company_id) VALUES($1,$4),($2,$4),($3,$5)", [
    O,
    O2,
    OB,
    A,
    B,
  ]);
  await q(
    "INSERT INTO order_work_phases(id,order_id,company_id) VALUES($1,$5,$8),($2,$5,$8),($3,$6,$8),($4,$7,$9)",
    [F, F2, F3, FB, O, O2, OB, A, B],
  );
  await q("INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)", [
    E,
    A,
    U,
  ]);
  await q(
    "INSERT INTO hr_profili(id,company_id,user_id) VALUES($1,$2,$3),($4,$2,NULL)",
    [H, A, U, H2],
  );
}, 60000);
afterAll(async () => {
  await db?.close();
});

describe("operational assignment facts without changing inherited authorization", () => {
  it(
    "preserves the existing active subcontract source through the security-to-login link",
    isolated(async () => {
      await addSubcontract();
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        whole_order: true,
        execution_whole_order: true,
      });
    }),
  );
  for (const state of ["bozza", "sospeso", "risolto", "completato"])
    it(
      `does not treat a ${state} subcontract as an active assignment`,
      isolated(async () => {
        await addSubcontract(state);
        expect(await context()).toEqual(noAccess);
      }),
    );
  it(
    "rechecks subcontract suspension and deletion instead of retaining a derived assignment",
    isolated(async () => {
      await addSubcontract();
      expect((await context()).assigned).toBe(true);
      await db.exec("UPDATE contratti_subappalto SET stato='sospeso'");
      expect(await context()).toEqual(noAccess);
      await db.exec(
        "UPDATE contratti_subappalto SET stato='attivo';DELETE FROM contratti_subappalto",
      );
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "does not turn planned subcontract dates into a new permission expiry",
    isolated(async () => {
      await addSubcontract();
      await db.exec(
        "UPDATE contratti_subappalto SET data_inizio='2027-01-01',data_fine_prevista='2027-06-01'",
      );
      expect((await context()).assigned).toBe(true);
      await db.exec(
        "UPDATE contratti_subappalto SET data_inizio='2026-01-01',data_fine_prevista='2026-06-01'",
      );
      expect((await context()).assigned).toBe(true);
    }),
  );
  for (const table of [
    "contratti_subappalto",
    "subappaltatori_sicurezza",
    "subappaltatori",
  ])
    it(
      `rejects a foreign company in the ${table} subcontract identity chain`,
      isolated(async () => {
        await addSubcontract();
        await q(`UPDATE ${table} SET company_id=$1`, [B]);
        expect(await context()).toEqual(noAccess);
      }),
    );
  it(
    "requires the real active login link and does not infer a contractor from a matching UUID",
    isolated(async () => {
      await addSubcontract();
      await q(
        "UPDATE subappaltatori_sicurezza SET campo_subappaltatore_id=NULL",
      );
      expect(await context()).toEqual(noAccess);
      await q(
        "UPDATE subappaltatori_sicurezza SET campo_subappaltatore_id=$1",
        [S],
      );
      await db.exec("UPDATE subappaltatori SET is_active=false");
      expect(await context()).toEqual(noAccess);
    }),
  );
  it("has no assignment without a source", async () =>
    expect(await context()).toEqual(noAccess));
  it(
    "treats a genuine manual whole-order assignment as all operational phases",
    isolated(async () => {
      await addManual();
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        whole_order: true,
        execution_whole_order: true,
      });
    }),
  );
  it(
    "does not expire a manual assignment because its planned completion passed",
    isolated(async () => {
      await addManual();
      await db.exec(
        "UPDATE order_campo_assignments SET data_fine_prevista='2020-01-01'",
      );
      expect((await context()).whole_order).toBe(true);
    }),
  );
  it(
    "keeps a phase-derived materialized access limited to its actual phase",
    isolated(async () => {
      await addManual("da_lavori=true");
      await addPersonPhase();
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        phase_ids: [F],
      });
    }),
  );
  it(
    "does not turn a stale materialized access into a fresh assignment",
    isolated(async () => {
      await addManual("da_lavori=true");
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "unions distinct phases and ignores economic phase deadlines",
    isolated(async () => {
      await addPersonPhase();
      await addPersonPhase(F2);
      await addPersonPhase();
      await db.exec("UPDATE order_work_phases SET end_date='2020-01-01'");
      expect((await context()).phase_ids).toEqual([F, F2]);
      expect((await context()).whole_order).toBe(false);
    }),
  );
  it(
    "recognizes a phase executor without needing an economic manpower row",
    isolated(async () => {
      await q(
        "INSERT INTO order_phase_assignments(company_id,order_id,phase_id,employee_id) VALUES($1,$2,$3,$4)",
        [A, O, F, E],
      );
      expect((await context()).phase_ids).toEqual([F]);
    }),
  );
  it(
    "rejects inactive employees, wrong-tenant employee links and invalid phase references",
    isolated(async () => {
      await addPersonPhase(FB);
      expect(await context()).toEqual(noAccess);
      await db.exec("DELETE FROM order_employees");
      await addPersonPhase(F3);
      expect(await context()).toEqual(noAccess);
      await db.exec("DELETE FROM order_employees");
      await addPersonPhase();
      await q("UPDATE employees SET company_id=$1", [B]);
      expect(await context()).toEqual(noAccess);
      await q("UPDATE employees SET company_id=$1,is_active=false", [A]);
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "gives an ordinary team member the team's phase",
    isolated(async () => {
      await addTeam();
      await addTeamMember();
      await addTeamAssignment();
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        phase_ids: [F],
      });
    }),
  );
  it(
    "gives an ordinary member the whole order only for a whole-order team assignment",
    isolated(async () => {
      await addTeam();
      await addTeamMember();
      await addTeamAssignment(null);
      expect((await context()).whole_order).toBe(true);
      expect((await context()).execution_whole_order).toBe(true);
    }),
  );
  it(
    "recognizes the current team leader and rechecks membership after a change",
    isolated(async () => {
      await addTeam(true);
      await addTeamAssignment();
      expect((await context()).team_leader).toBe(true);
      expect((await context()).whole_order).toBe(true);
      expect((await context()).execution_whole_order).toBe(false);
      await q("UPDATE external_teams SET responsabile_hr_profilo_id=$1", [H2]);
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "keeps a named capocantiere independent from phase-only provenance",
    isolated(async () => {
      await addManual("da_lavori=true");
      await db.exec("UPDATE order_campo_assignments SET is_capocantiere=true");
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        whole_order: true,
        coordinator: true,
      });
    }),
  );
  it(
    "does not widen the team's phase because a derived order-access row exists",
    isolated(async () => {
      await addTeam();
      await addTeamMember();
      await addTeamAssignment();
      await q(
        "INSERT INTO order_campo_assignments(company_id,order_id,user_id,da_squadra_id) VALUES($1,$2,$3,$4)",
        [A, O, U, T],
      );
      expect((await context()).whole_order).toBe(false);
    }),
  );
  it(
    "keeps a true general work assignment when the same person also coordinates the site",
    isolated(async () => {
      await addManual("is_capocantiere=true");
      const assigned = await context();
      expect(assigned.coordinator).toBe(true);
      expect(assigned.whole_order).toBe(true);
      expect(assigned.execution_whole_order).toBe(true);
    }),
  );
  it(
    "does not turn leadership visibility into execution of unassigned phases",
    isolated(async () => {
      await addTeam(true);
      await addTeamAssignment(F);
      const assigned = await context();
      expect(assigned.whole_order).toBe(true);
      expect(assigned.execution_whole_order).toBe(false);
      expect(assigned.phase_ids).toEqual([F]);
      await addManual();
      expect((await context()).execution_whole_order).toBe(true);
    }),
  );
  it(
    "honors actual team assignment dates, activation and tenant boundaries",
    isolated(async () => {
      await addTeam();
      await addTeamMember();
      await addTeamAssignment();
      await db.exec("UPDATE squadre_commesse SET al='2020-01-01'");
      expect(await context()).toEqual(noAccess);
      await db.exec(
        "UPDATE squadre_commesse SET al=NULL;UPDATE external_teams SET is_active=false",
      );
      expect(await context()).toEqual(noAccess);
      await q("UPDATE external_teams SET is_active=true,company_id=$1", [B]);
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "supports an external firm's assigned phase without promoting its contact to coordinator",
    isolated(async () => {
      await q(
        "INSERT INTO subappaltatori(id,company_id,user_id) VALUES($1,$2,$3)",
        [S, A, U],
      );
      await q(
        "INSERT INTO external_teams(id,company_id,kind,subappaltatore_id) VALUES($1,$2,'esterna',$3)",
        [T, A, S],
      );
      await q(
        "INSERT INTO order_external_teams(order_id,external_team_id,phase_id) VALUES($1,$2,$3)",
        [O, T, F],
      );
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        phase_ids: [F],
      });
      await db.exec("UPDATE subappaltatori SET is_active=false");
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "does not replace a named external leader with a different firm contact",
    isolated(async () => {
      await q(
        "INSERT INTO subappaltatori(id,company_id,user_id) VALUES($1,$2,$3)",
        [S, A, U],
      );
      await q(
        "INSERT INTO external_teams(id,company_id,kind,subappaltatore_id,leader_user_id) VALUES($1,$2,'esterna',$3,$4)",
        [T, A, S, id(90)],
      );
      await q(
        "INSERT INTO order_external_teams(order_id,external_team_id,phase_id) VALUES($1,$2,$3)",
        [O, T, F],
      );
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "supports a general ongoing appointment and a custom responsibility role",
    isolated(async () => {
      await addOngoing(false, "responsabile_personalizzato");
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        whole_order: true,
        execution_whole_order: true,
        coordinator: true,
      });
    }),
  );
  it(
    "does not make every member the responsible person of a continuously assigned team",
    isolated(async () => {
      await addTeam();
      await addTeamMember();
      await addOngoing(true, "responsabile");
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        whole_order: true,
        execution_whole_order: true,
      });
    }),
  );
  it(
    "honors ongoing expiration, revocation and until-closure appointments",
    isolated(async () => {
      await addOngoing();
      await db.exec(
        "UPDATE programmazione_incarichi_cantiere SET al='2020-01-01'",
      );
      expect(await context()).toEqual(noAccess);
      await db.exec(
        "UPDATE programmazione_incarichi_cantiere SET al=NULL,attivo=false",
      );
      expect(await context()).toEqual(noAccess);
      await db.exec(
        "UPDATE programmazione_incarichi_cantiere SET attivo=true,fino_chiusura=true;UPDATE orders SET status='completato'",
      );
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "reads published daily assignments from their phase, not their cached order access",
    isolated(async () => {
      await addManual("da_programmazione=true");
      await addDaily();
      expect(await context()).toEqual({
        ...noAccess,
        assigned: true,
        phase_ids: [F],
      });
      expect(await context(A, O, U, "2026-12-05")).toEqual(noAccess);
    }),
  );
  it(
    "rejects unpublished daily assignments and honors their current leader",
    isolated(async () => {
      await addDaily(false, true);
      expect(await context()).toEqual(noAccess);
      await db.exec("UPDATE programmazione_giornate SET stato='pubblicata'");
      expect((await context()).coordinator).toBe(true);
      expect((await context()).whole_order).toBe(true);
    }),
  );
  it(
    "rechecks current HR activation/cessation before team and scheduling facts",
    isolated(async () => {
      await addOngoing();
      await db.exec("UPDATE hr_profili SET attivo=false");
      expect(await context()).toEqual(noAccess);
      await db.exec(
        "UPDATE hr_profili SET attivo=true,data_cessazione='2020-01-01'",
      );
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "rejects blocked accounts, customers, deleted orders and cross-company probes",
    isolated(async () => {
      await addManual();
      expect(await context(B, O)).toEqual(noAccess);
      expect(await context(A, OB)).toEqual(noAccess);
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);
      expect(await context()).toEqual(noAccess);
      await q("UPDATE profiles SET is_blocked=false WHERE id=$1", [U]);
      await q("UPDATE user_roles SET role='customer' WHERE user_id=$1", [U]);
      expect(await context()).toEqual(noAccess);
      await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [U]);
      await db.exec("UPDATE orders SET deleted_at=now()");
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "uses the actual active role in a secondary company and rechecks its suspension",
    isolated(async () => {
      await addManual();
      await q("UPDATE profiles SET company_id=$1 WHERE id=$2", [B, U]);
      expect(await context()).toEqual(noAccess);
      await q(
        "INSERT INTO multi_company_access VALUES($1,$2,'employee','active',NULL)",
        [U, A],
      );
      expect((await context()).whole_order).toBe(true);
      await q(
        "UPDATE multi_company_access SET access_role='customer' WHERE user_id=$1",
        [U],
      );
      expect(await context()).toEqual(noAccess);
      await q(
        "UPDATE multi_company_access SET access_role='employee',status='suspended' WHERE user_id=$1",
        [U],
      );
      expect(await context()).toEqual(noAccess);
    }),
  );
  it(
    "does not require or grant commercial visibility and never writes existing permissions",
    isolated(async () => {
      await addPersonPhase();
      const before = await val(
        "SELECT to_jsonb(s) FROM staff_permissions s WHERE user_id=$1",
        [U],
      );
      const result = await context();
      expect(result.assigned).toBe(true);
      expect(Object.keys(result).sort()).toEqual(Object.keys(noAccess).sort());
      expect(
        await val(
          "SELECT to_jsonb(s) FROM staff_permissions s WHERE user_id=$1",
          [U],
        ),
      ).toEqual(before);
      expect(
        await val(
          "SELECT binding_ready FROM private.authorization_actions WHERE action_id='trasversale.5.2'",
        ),
      ).toBe(false);
    }),
  );
  it(
    "keeps mixed whole-order, phase-specific and unassigned contexts separate in one batch",
    isolated(async () => {
      await addPersonPhase();
      await q(
        "INSERT INTO order_campo_assignments(company_id,order_id,user_id) VALUES($1,$2,$3)",
        [A, O2, U],
      );
      const rows = (
        await q<{ order_id: string; context: Context }>(
          "SELECT * FROM private.authorization_field_assignments($1,$2,$3::uuid[],$4::date)",
          [A, U, [O, O2, OB, O], day],
        )
      ).rows;
      expect(rows).toEqual([
        {
          order_id: O,
          context: { ...noAccess, assigned: true, phase_ids: [F] },
        },
        {
          order_id: O2,
          context: {
            ...noAccess,
            assigned: true,
            whole_order: true,
            execution_whole_order: true,
          },
        },
      ]);
      await db.exec(
        "DELETE FROM order_campo_assignments;DELETE FROM order_employees",
      );
      expect(
        (
          await q<{ context: Context }>(
            "SELECT context FROM private.authorization_field_assignments($1,$2,$3::uuid[],$4::date)",
            [A, U, [O, O2], day],
          )
        ).rows.map((r) => r.context),
      ).toEqual([noAccess, noAccess]);
    }),
  );
  it(
    "does not treat empty, null or foreign batch inputs as all company orders",
    isolated(async () => {
      await addManual();
      for (const orders of [[], null, [OB]])
        expect(
          (
            await q(
              "SELECT * FROM private.authorization_field_assignments($1,$2,$3::uuid[],$4::date)",
              [A, U, orders, day],
            )
          ).rows,
        ).toEqual([]);
      for (const role of ["anon", "authenticated", "service_role"])
        expect(
          await val(
            "SELECT has_function_privilege($1,'private.authorization_field_assignments(uuid,uuid,uuid[],date)','EXECUTE')",
            [role],
          ),
        ).toBe(false);
    }),
  );
  it("does not expose the private actor-parameterized helper to API or service callers", async () => {
    for (const role of ["anon", "authenticated", "service_role"])
      expect(
        await val(
          "SELECT has_function_privilege($1,'private.authorization_field_assignment(uuid,uuid,uuid,date)','EXECUTE')",
          [role],
        ),
      ).toBe(false);
    expect(await context(A, O, U, null)).toEqual(noAccess);
  });
});
