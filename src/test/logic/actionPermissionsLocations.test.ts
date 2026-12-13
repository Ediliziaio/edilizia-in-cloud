import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_ADMIN,
  AUTH_STAFF,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_OTHER_ADMIN,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
let db: PGlite;
const query = (s: string, a: unknown[] = []) => db.query(s, a);
const value = async (s: string, a: unknown[] = []) =>
  Object.values((await query(s, a)).rows[0] as Record<string, unknown>)[0];
const actor = async (id: string) => {
  await db.exec("RESET ROLE");
  await query("SELECT set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec("SET ROLE authenticated");
};
const owner = () => db.exec("RESET ROLE");
const command = (
  kind: string,
  id: string | null = null,
  payload: Record<string, unknown> = {},
  company = A,
) =>
  value("SELECT public.authorization_manage_sede($1,$2,$3,$4::jsonb)", [
    company,
    id,
    kind,
    JSON.stringify(payload),
  ]) as Promise<{
    ok: boolean;
    sede?: { id: string; nome?: string; principale?: boolean };
  }>;
const rules = async (
  actions: Record<string, unknown>,
  user = AUTH_STAFF,
  company = A,
) => {
  await owner();
  await query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [JSON.stringify({ version: 1, actions }), user, company],
  );
};
const rule = (decision = "allow") => ({ decision, scope: "company" });
const transactional = (fn: () => Promise<void>) => async () => {
  await owner();
  await db.exec("BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK");
    await owner();
  }
};
const rejects = async (fn: () => Promise<unknown>, pattern: RegExp) => {
  await db.exec("SAVEPOINT rejected");
  await expect(fn()).rejects.toThrow(pattern);
  await db.exec("ROLLBACK TO SAVEPOINT rejected;RELEASE SAVEPOINT rejected");
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  for (const [v, n] of [
    ["010000", "compatibility"],
    ["020000", "runtime"],
    ["030000", "delegation"],
    ["040000", "resource_bindings"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/20290911${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  // Attivazione solo sulla fixture isolata, dopo il controllo a freddo.
  await db.exec("DO $test$ BEGIN IF EXISTS (SELECT 1 FROM private.authorization_actions WHERE binding_ready) THEN RAISE EXCEPTION 'Premature activation'; END IF; END $test$; UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'trasversale.1.%';");
  await query(
    "INSERT INTO company_subscriptions VALUES($1,gen_random_uuid(),'active'),($2,gen_random_uuid(),'active')",
    [A, B],
  );
}, 60000);
afterAll(async () => {
  await db?.close();
});

describe("semantic location authorization with the actual migration", () => {
  it(
    "keeps real administrator operations working after promotion and reapplies saved staff rules after demotion",
    transactional(async () => {
      await actor(AUTH_ADMIN);
      const result = await command("crea", null, {
        nome: "Sede del team",
        tipo: "ufficio",
      });
      await rules({
        "trasversale.1.1": rule("deny"),
        "trasversale.1.3": rule("deny"),
      });
      await actor(AUTH_STAFF);
      expect(await value("SELECT count(*)::int FROM sedi")).toBe(0);
      await owner();
      await query(
        "UPDATE user_roles SET role='company_admin' WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor(AUTH_STAFF);
      expect(await value("SELECT count(*)::int FROM sedi")).toBe(1);
      expect(
        (
          await command("aggiorna", result.sede!.id, {
            nome: "Sede aggiornata",
          })
        ).ok,
      ).toBe(true);
      await owner();
      await query(
        "UPDATE user_roles SET role='company_staff' WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor(AUTH_STAFF);
      expect(await value("SELECT count(*)::int FROM sedi")).toBe(0);
      await owner();
      expect(
        await value(
          "SELECT action_permissions->'actions'->'trasversale.1.3'->>'decision' FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
          [AUTH_STAFF, A],
        ),
      ).toBe("deny");
    }),
  );
  it(
    "delegates read-only location access to an actual collaborator in the scoped company",
    transactional(async () => {
      await actor(AUTH_ADMIN);
      await command("crea", null, { nome: "Sede condivisa", tipo: "ufficio" });
      await owner();
      await query(
        "INSERT INTO multi_company_access VALUES($1,$2,'company_staff','active',NULL)",
        [AUTH_OTHER_ADMIN, A],
      );
      const root = "30000000-0000-4000-8000-000000000001";
      const child = "30000000-0000-4000-8000-000000000002";
      await query(
        "INSERT INTO hr_profili(id,company_id,user_id,nome,cognome) VALUES($1,$2,$3,'Responsabile','Test')",
        [root, A, AUTH_STAFF],
      );
      await query(
        "INSERT INTO hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$2,$3,$4,'Collega','Test')",
        [child, A, AUTH_OTHER_ADMIN, root],
      );
      await actor(AUTH_ADMIN);
      await value(
        "SELECT public.authorization_save_delegation($1,$2,0,$3::text[],NULL,true,$4,$5,$6::uuid[])",
        [A, AUTH_STAFF, ["trasversale.1.1"], "company", "branch", []],
      );
      await actor(AUTH_STAFF);
      const result = (await value(
        "SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$4::jsonb)",
        [
          A,
          AUTH_OTHER_ADMIN,
          "{}",
          JSON.stringify({ "trasversale.1.1": rule() }),
        ],
      )) as { changed: boolean };
      expect(result.changed).toBe(true);
      await actor(AUTH_OTHER_ADMIN);
      expect(
        await value("SELECT count(*)::int FROM sedi WHERE company_id=$1", [A]),
      ).toBe(1);
      await owner();
      expect(
        await value(
          "SELECT can_view_settings_people OR can_edit_settings_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
          [AUTH_OTHER_ADMIN, A],
        ),
      ).toBe(false);
      await query(
        "UPDATE multi_company_access SET status='suspended' WHERE user_id=$1 AND company_id=$2",
        [AUTH_OTHER_ADMIN, A],
      );
      await actor(AUTH_OTHER_ADMIN);
      expect(
        await value("SELECT count(*)::int FROM sedi WHERE company_id=$1", [A]),
      ).toBe(0);
    }),
  );
  it(
    "prevents an unusable office grant to a field-only worker without removing legacy address reads",
    transactional(async () => {
      await actor(AUTH_ADMIN);
      await command("crea", null, { nome: "Sede del lavoro", tipo: "ufficio" });
      await owner();
      await query("UPDATE user_roles SET role='employee' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor(AUTH_ADMIN);
      const workspace = (await value(
        "SELECT public.authorization_user_workspace($1,$2)",
        [A, AUTH_STAFF],
      )) as { management: { allowed_scopes: Record<string, string[]> } };
      expect(workspace.management.allowed_scopes["trasversale.1.2"]).toEqual(
        [],
      );
      await rejects(
        () =>
          value(
            "SELECT public.authorization_save_user($1,$2,0,$3::jsonb,$4::jsonb)",
            [
              A,
              AUTH_STAFF,
              "{}",
              JSON.stringify({ "trasversale.1.2": rule() }),
            ],
          ),
        /tipo di accesso/,
      );
      await actor(AUTH_STAFF);
      expect(await value("SELECT count(*)::int FROM sedi")).toBe(1);
    }),
  );
  it(
    "rechecks the entry role after a previously authorized user moves to field-only access",
    transactional(async () => {
      await rules({ "trasversale.1.2": rule() });
      await query("UPDATE user_roles SET role='employee' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor(AUTH_STAFF);
      await rejects(
        () =>
          command("crea", null, {
            nome: "Sede dopo cambio ruolo",
            tipo: "ufficio",
          }),
        /tipo di accesso/,
      );
    }),
  );
  it("registers only six completed contracts without opening the other activities", async () => {
    expect(
      await value(
        "SELECT count(*)::int FROM private.authorization_actions WHERE binding_ready",
      ),
    ).toBe(6);
    expect(
      await value(
        "SELECT has_function_privilege('authenticated','public.authorization_service_manage_sede(uuid,uuid,text,jsonb)','EXECUTE')",
      ),
    ).toBe(false);
    expect(
      await value(
        "SELECT has_function_privilege('anon','public.authorization_manage_sede(uuid,uuid,text,jsonb)','EXECUTE')",
      ),
    ).toBe(false);
  });
  it(
    "preserves inherited create/edit/toggle/primary/delete for a scoped administrator",
    transactional(async () => {
      await actor(AUTH_ADMIN);
      const first = await command("crea", null, {
        nome: "Sede Uno",
        tipo: "ufficio",
      });
      const second = await command("crea", null, {
        nome: "Sede Due",
        tipo: "ufficio",
      });
      expect(first.sede?.principale).toBe(true);
      await command("aggiorna", second.sede!.id, { principale: true });
      await command("disattiva", second.sede!.id);
      await command("aggiorna", first.sede!.id, { nome: "Nuovo Nome" });
      await command("elimina", second.sede!.id);
      expect(await value("SELECT count(*)::int FROM sedi")).toBe(1);
      expect(await value("SELECT principale FROM sedi")).toBe(true);
    }),
  );
  it(
    "preserves the legacy settings OR without granting user administration",
    transactional(async () => {
      await query(
        "UPDATE staff_permissions SET can_edit_settings=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor(AUTH_STAFF);
      expect(
        (
          await command("crea", null, {
            nome: "Ufficio legacy",
            tipo: "ufficio",
          })
        ).ok,
      ).toBe(true);
      await owner();
      expect(
        await value(
          "SELECT can_view_settings_people FROM staff_permissions WHERE user_id=$1",
          [AUTH_STAFF],
        ),
      ).toBe(false);
    }),
  );
  it(
    "lets a narrow grant create a location with no broad settings permission",
    transactional(async () => {
      await rules({ "trasversale.1.2": rule() });
      await actor(AUTH_STAFF);
      const created = await command("crea", null, {
        nome: "Sede delegata",
        tipo: "ufficio",
      });
      expect(created.ok).toBe(true);
      await rejects(
        () =>
          command("aggiorna", created.sede!.id, { nome: "Modifica vietata" }),
        /Non autorizzato/,
      );
      await rejects(
        () => command("elimina", created.sede!.id),
        /Non autorizzato/,
      );
      await owner();
      expect(
        await value(
          "SELECT can_edit_settings OR can_edit_settings_orders OR can_view_settings_people FROM staff_permissions WHERE user_id=$1",
          [AUTH_STAFF],
        ),
      ).toBe(false);
    }),
  );
  it(
    "checks create, toggle and primary separately and rolls back a compound request",
    transactional(async () => {
      await actor(AUTH_ADMIN);
      const created = await command("crea", null, {
        nome: "Sede attiva",
        tipo: "ufficio",
      });
      await command("disattiva", created.sede!.id);
      await rules({
        "trasversale.1.5": rule(),
        "trasversale.1.4": rule("deny"),
      });
      await actor(AUTH_STAFF);
      await rejects(
        () => command("aggiorna", created.sede!.id, { principale: true }),
        /Non autorizzato/,
      );
      await owner();
      expect(
        await value("SELECT attiva FROM sedi WHERE id=$1", [created.sede!.id]),
      ).toBe(false);
    }),
  );
  it(
    "does not require edit when the only changed field is activation",
    transactional(async () => {
      await actor(AUTH_ADMIN);
      const created = await command("crea", null, {
        nome: "Sede attiva",
        tipo: "ufficio",
      });
      await rules({
        "trasversale.1.4": rule(),
        "trasversale.1.3": rule("deny"),
      });
      await actor(AUTH_STAFF);
      expect(
        (await command("aggiorna", created.sede!.id, { attiva: false })).ok,
      ).toBe(true);
      await rejects(
        () =>
          command("aggiorna", created.sede!.id, {
            attiva: true,
            nome: "Altra sede",
          }),
        /Non autorizzato/,
      );
    }),
  );
  it(
    "denies a different company even when the actor is administrator of its own",
    transactional(async () => {
      await actor(AUTH_ADMIN);
      await rejects(
        () =>
          command("crea", null, { nome: "Altra azienda", tipo: "ufficio" }, B),
        /Non autorizzato/,
      );
      await actor(AUTH_OTHER_ADMIN);
      await rejects(
        () =>
          command("crea", null, { nome: "Altra azienda", tipo: "ufficio" }, A),
        /Non autorizzato/,
      );
    }),
  );
  it(
    "rejects a fabricated actor header on an authenticated session",
    transactional(async () => {
      await actor(AUTH_STAFF);
      await query("SELECT set_config('request.headers',$1,false)", [
        JSON.stringify({ "x-commercial-actor": AUTH_ADMIN }),
      ]);
      await rejects(
        () => command("crea", null, { nome: "Falso admin", tipo: "ufficio" }),
        /Non autorizzato/,
      );
    }),
  );
  it(
    "accepts only the verified service actor, with identical subject permissions",
    transactional(async () => {
      await owner();
      await query("SELECT set_config('request.jwt.claim.sub','',false)");
      await query("SELECT set_config('request.headers',$1,false)", [
        JSON.stringify({ "x-commercial-actor": AUTH_ADMIN }),
      ]);
      await db.exec("SET ROLE service_role");
      expect(
        (
          (await value(
            "SELECT public.authorization_service_manage_sede($1,NULL,$2,$3::jsonb)",
            [
              A,
              "crea",
              JSON.stringify({ nome: "Sede via edge", tipo: "ufficio" }),
            ],
          )) as { ok: boolean }
        ).ok,
      ).toBe(true);
      await query("SELECT set_config('request.headers',$1,false)", [
        JSON.stringify({ "x-commercial-actor": AUTH_STAFF }),
      ]);
      await rejects(
        () =>
          value(
            "SELECT public.authorization_service_manage_sede($1,NULL,$2,$3::jsonb)",
            [A, "crea", JSON.stringify({ nome: "Vietata", tipo: "ufficio" })],
          ),
        /Non autorizzato/,
      );
    }),
  );
  it(
    "fails closed for blocked actors, external customers and read-only positive grants",
    transactional(async () => {
      await rules({ "trasversale.1.2": rule() });
      await query("UPDATE profiles SET is_blocked=true WHERE id=$1", [
        AUTH_STAFF,
      ]);
      await actor(AUTH_STAFF);
      await rejects(
        () => command("crea", null, { nome: "Bloccata", tipo: "ufficio" }),
        /Non autorizzato/,
      );
      await owner();
      await query("UPDATE profiles SET is_blocked=false WHERE id=$1", [
        AUTH_STAFF,
      ]);
      await query("UPDATE user_roles SET role='customer' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor(AUTH_STAFF);
      await rejects(
        () =>
          command("crea", null, { nome: "Cliente esterno", tipo: "ufficio" }),
        /Non autorizzato/,
      );
      await owner();
      await query(
        "UPDATE user_roles SET role='company_staff' WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await query(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor(AUTH_STAFF);
      await rejects(
        () => command("crea", null, { nome: "Sola lettura", tipo: "ufficio" }),
        /Non autorizzato/,
      );
    }),
  );
  it(
    "rejects impossible grants before saving the user configuration",
    transactional(async () => {
      await query(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor(AUTH_ADMIN);
      const rev = await value(
        "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await rejects(
        () =>
          value(
            "SELECT public.authorization_save_user($1,$2,$3,$4::jsonb,$5::jsonb)",
            [
              A,
              AUTH_STAFF,
              rev,
              "{}",
              JSON.stringify({ "trasversale.1.2": rule() }),
            ],
          ),
        /tipo di accesso/,
      );
    }),
  );
  it(
    "does not return hidden notes through the write response",
    transactional(async () => {
      await rules({
        "trasversale.1.2": rule(),
        "trasversale.1.1": rule("deny"),
      });
      await actor(AUTH_STAFF);
      const created = await command("crea", null, {
        nome: "Sede riservata",
        tipo: "ufficio",
        note_interne: "riservato",
      });
      expect(Object.keys(created.sede!)).toEqual(["id"]);
      expect(await value("SELECT count(*)::int FROM sedi")).toBe(0);
      expect(
        await value("SELECT public.authorization_sedi_read_overlay($1)", [A]),
      ).toBe(false);
    }),
  );
  it(
    "validates a combined legacy/action change against the complete future row",
    transactional(async () => {
      await query(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor(AUTH_ADMIN);
      const rev = await value(
        "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      );
      const saved = (await value(
        "SELECT public.authorization_save_user($1,$2,$3,$4::jsonb,$5::jsonb)",
        [
          A,
          AUTH_STAFF,
          rev,
          JSON.stringify({ sola_lettura: false }),
          JSON.stringify({ "trasversale.1.2": rule() }),
        ],
      )) as { changed: boolean };
      expect(saved.changed).toBe(true);
      await actor(AUTH_STAFF);
      expect(
        (
          await command("crea", null, {
            nome: "Sede consentita",
            tipo: "ufficio",
          })
        ).ok,
      ).toBe(true);
    }),
  );
  it(
    "enforces explicit denials on the existing direct table path",
    transactional(async () => {
      await query(
        "UPDATE staff_permissions SET can_edit_settings_orders=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor(AUTH_ADMIN);
      await command("crea", null, { nome: "Sede esistente", tipo: "ufficio" });
      await rules({ "trasversale.1.6": rule("deny") });
      await actor(AUTH_STAFF);
      await query("DELETE FROM sedi");
      expect(await value("SELECT count(*)::int FROM sedi")).toBe(1);
      await query("UPDATE sedi SET nome='Modifica legacy'");
      expect(await value("SELECT nome FROM sedi")).toBe("Modifica legacy");
    }),
  );
  it(
    "does not turn a positive RPC grant into unrestricted direct writes",
    transactional(async () => {
      await rules({ "trasversale.1.2": rule() });
      await actor(AUTH_STAFF);
      await rejects(
        () =>
          query("INSERT INTO sedi(company_id,nome,tipo) VALUES($1,$2,$3)", [
            A,
            "Bypass diretto",
            "ufficio",
          ]),
        /row-level security/,
      );
    }),
  );
  it(
    "preserves active multi-company access and rejects expiration",
    transactional(async () => {
      await query(
        "INSERT INTO multi_company_access VALUES($1,$2,'company_staff','active',NULL)",
        [AUTH_STAFF, B],
      );
      await query(
        "INSERT INTO staff_permissions(user_id,company_id,can_edit_settings_orders) VALUES($1,$2,true)",
        [AUTH_STAFF, B],
      );
      await actor(AUTH_STAFF);
      expect(
        (
          await command(
            "crea",
            null,
            { nome: "Seconda azienda", tipo: "ufficio" },
            B,
          )
        ).ok,
      ).toBe(true);
      await owner();
      await query(
        "UPDATE multi_company_access SET expires_at=now()-interval '1 minute' WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor(AUTH_STAFF);
      await rejects(
        () =>
          command(
            "crea",
            null,
            { nome: "Accesso scaduto", tipo: "ufficio" },
            B,
          ),
        /Non autorizzato/,
      );
    }),
  );
  it(
    "preserves plan limits, duplicate normalization and foreign-key protections",
    transactional(async () => {
      await query("DELETE FROM company_subscriptions WHERE company_id=$1", [A]);
      await actor(AUTH_ADMIN);
      const created = await command("crea", null, {
        nome: " Ufficio   Centrale ",
        tipo: "ufficio",
      });
      await rejects(
        () =>
          command("crea", null, { nome: "ufficio centrale", tipo: "ufficio" }),
        /già una sede/,
      );
      await rejects(
        () =>
          command("crea", null, { nome: "Sede aggiuntiva", tipo: "ufficio" }),
        /LIMITE_PIANO/,
      );
      await owner();
      await query("INSERT INTO quotes(company_id,sede_id) VALUES($1,$2)", [
        A,
        created.sede!.id,
      ]);
      await actor(AUTH_ADMIN);
      await rejects(
        () => command("elimina", created.sede!.id),
        /Sede collegata/,
      );
      expect(await value("SELECT principale FROM sedi")).toBe(true);
    }),
  );
  it(
    "rejects identity changes and unrecognized payload types before writing",
    transactional(async () => {
      await actor(AUTH_ADMIN);
      for (const data of [
        { nome: "Sede", tipo: "ufficio", company_id: B },
        { nome: null, tipo: "ufficio" },
        { nome: "Sede", tipo: "cantiere" },
        { nome: "Sede", tipo: "ufficio", attiva: null },
        { nome: "Sede", tipo: "ufficio", lat: 91 },
      ] as Record<string, unknown>[])
        await rejects(() => command("crea", null, data), /non valid|richiesto/);
      expect(await value("SELECT count(*)::int FROM sedi")).toBe(0);
    }),
  );
});
