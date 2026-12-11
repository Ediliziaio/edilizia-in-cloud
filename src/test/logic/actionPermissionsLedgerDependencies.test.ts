import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_ADMIN,
  AUTH_STAFF,
  AUTH_COMPANY_A as A,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
let db: PGlite;
const read = "can_view_prima_nota.1",
  create = "can_view_prima_nota.2";
const allow = { decision: "allow", scope: "company" };
const deny = { decision: "deny", scope: "company" };
const scalar = async (sql: string, args: unknown[] = []) =>
  Object.values(
    (await db.query<Record<string, unknown>>(sql, args)).rows[0],
  )[0];
const save = async (
  actions: Record<string, unknown>,
  legacy: Record<string, unknown> = {},
) =>
  scalar(
    "SELECT public.authorization_save_user($1,$2,$3,$4::jsonb,$5::jsonb)",
    [
      A,
      AUTH_STAFF,
      await scalar(
        "SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      ),
      JSON.stringify(legacy),
      JSON.stringify(actions),
    ],
  );
const run = (check: () => Promise<void>) => async () => {
  await db.exec("BEGIN");
  try {
    await check();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
const actor = async () => {
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [
    AUTH_ADMIN,
  ]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const refused = async (operation: () => Promise<unknown>) => {
  await db.exec("SAVEPOINT invalid_candidate");
  try {
    await expect(operation()).rejects.toMatchObject({ code: "22023" });
  } finally {
    await db.exec("ROLLBACK TO invalid_candidate;RELEASE invalid_candidate");
  }
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  for (const [version, name] of [
    ["20290911010000", "compatibility"],
    ["20290911020000", "runtime"],
    ["20290911030000", "delegation"],
    ["20290911040000", "resource_bindings"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/${version}_action_permissions_${name}.sql`,
        "utf8",
      ),
    );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290912176000_action_permissions_ledger_consultation_dependency.sql",
      "utf8",
    ),
  );
  await db.query(
    "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure WHERE action_id LIKE 'can_view_prima_nota.%'",
  );
  await db.query(
    "UPDATE public.staff_permissions SET can_view_prima_nota=false WHERE user_id=$1",
    [AUTH_STAFF],
  );
}, 30_000);
afterAll(async () => {
  await db?.close();
});
it(
  "keeps unchanged inheritance and does not create an override during an empty save",
  run(async () => {
    await actor();
    expect(((await save({})) as { changed: boolean }).changed).toBe(false);
    expect(
      await scalar(
        "SELECT action_permissions FROM public.staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBeNull();
  }),
);
it(
  "does not borrow accountant access from the administrator saving another person's permissions",
  run(async () => {
    await db.query(
      "INSERT INTO public.accountant_firm_members VALUES($1,$2,'active')",
      [A, AUTH_ADMIN],
    );
    await db.query(
      "INSERT INTO public.accountant_company_access VALUES($1,$1,'active','operational')",
      [A],
    );
    await actor();
    await refused(() => save({ [create]: allow }));
    expect(
      await scalar(
        "SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(0);
  }),
);
it(
  "accepts consultation and creation in the same atomic policy without promoting coarse permissions",
  run(async () => {
    await actor();
    expect(
      ((await save({ [read]: allow, [create]: allow })) as { changed: boolean })
        .changed,
    ).toBe(true);
    expect(
      await scalar(
        "SELECT can_view_prima_nota FROM public.staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(false);
  }),
);
it(
  "observes coarse consultation enabled in the same candidate row",
  run(async () => {
    await actor();
    expect(
      (
        (await save({ [create]: allow }, { can_view_prima_nota: true })) as {
          changed: boolean;
        }
      ).changed,
    ).toBe(true);
  }),
);
it(
  "rejects explicit consultation denial even when the target's historical module is enabled",
  run(async () => {
    await db.query(
      "UPDATE public.staff_permissions SET can_view_prima_nota=true WHERE user_id=$1",
      [AUTH_STAFF],
    );
    await actor();
    await refused(() => save({ [read]: deny, [create]: allow }));
  }),
);
it(
  "uses the target's own active accountant membership for inherited consultation",
  run(async () => {
    await db.query(
      "INSERT INTO public.accountant_firm_members VALUES($1,$2,'active')",
      [A, AUTH_STAFF],
    );
    await db.query(
      "INSERT INTO public.accountant_company_access VALUES($1,$1,'active','operational')",
      [A],
    );
    await actor();
    expect(
      ((await save({ [create]: allow })) as { changed: boolean }).changed,
    ).toBe(true);
  }),
);
it(
  "does not treat a suspended accountant connection as a new consultation grant",
  run(async () => {
    await db.query(
      "INSERT INTO public.accountant_firm_members VALUES($1,$2,'active')",
      [A, AUTH_STAFF],
    );
    await db.query(
      "INSERT INTO public.accountant_company_access VALUES($1,$1,'suspended','operational')",
      [A],
    );
    await actor();
    await refused(() => save({ [create]: allow }));
  }),
);
it(
  "does not rewrite or reject a pre-existing policy during no-op and unrelated updates",
  run(async () => {
    await db.exec("SET session_replication_role=replica");
    await db.query(
      "UPDATE public.staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
      [
        JSON.stringify({ version: 1, actions: { [create]: allow } }),
        AUTH_STAFF,
      ],
    );
    await db.exec("SET session_replication_role=origin");
    await actor();
    expect(((await save({})) as { changed: boolean }).changed).toBe(false);
    expect(
      (
        (await save({}, { can_view_settings_orders: true })) as {
          changed: boolean;
        }
      ).changed,
    ).toBe(true);
    expect(
      await scalar(
        "SELECT can_view_prima_nota FROM public.staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(false);
  }),
);
