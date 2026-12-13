import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import {
  authorizationDatabaseFixture,
  AUTH_ADMIN,
  AUTH_STAFF,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";

interface TestDatabase {
  exec(sql: string): Promise<unknown>;
  query(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
  close(): Promise<void>;
}
interface NativeClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}
let db: TestDatabase;
const nativeRequested = process.env.EIC_AUTH_HR_SITES_PG === "1";
let nativeControl: NativeClient | undefined;
let nativeCreated = false;
let nativeConstructor:
  | (new (config: Record<string, unknown>) => NativeClient)
  | undefined;
const nativeConfig = {
  host: "127.0.0.1",
  port: 6546,
  user: "postgres",
  password: "local-fixture-only",
  ssl: false,
  connectionTimeoutMillis: 3000,
};
const newNativeClient = async () => {
  if (!nativeConstructor) throw Error("Native HR fixture unavailable");
  const c = new nativeConstructor({
    ...nativeConfig,
    database: "authorization_hr_sites_fixture",
  });
  await c.connect();
  await c.query("SET statement_timeout='8s'");
  return c;
};
const SITE = "20000000-0000-4000-8000-000000000001";
const OTHER = "20000000-0000-4000-8000-000000000002";
const PERSON = "30000000-0000-4000-8000-000000000001";
const FOREIGN = "30000000-0000-4000-8000-000000000002";
const q = (sql: string, values: unknown[] = []) => db.query(sql, values);
const scalar = async (sql: string, values: unknown[] = []): Promise<unknown> =>
  Object.values((await q(sql, values)).rows[0] as Record<string, unknown>)[0];
const actor = async (id = AUTH_STAFF) => {
  await db.exec("RESET ROLE");
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec("SET ROLE authenticated");
};
const rules = async (actions: Record<string, string>, legacy = false) => {
  await db.exec("RESET ROLE");
  await q(
    "UPDATE staff_permissions SET can_view_persone=$1,can_edit_persone=$1,action_permissions=$2::jsonb WHERE user_id=$3 AND company_id=$4",
    [
      legacy,
      JSON.stringify({
        version: 1,
        actions: Object.fromEntries(
          Object.entries(actions).map(([id, decision]) => [
            id,
            { decision, scope: "company" },
          ]),
        ),
      }),
      AUTH_STAFF,
      A,
    ],
  );
  await actor();
};
const command = (
  kind: string,
  id: string | null,
  payload: Record<string, unknown> = {},
  company = A,
) =>
  scalar("SELECT public.authorization_hr_site_command($1,$2,$3,$4::jsonb)", [
    company,
    kind,
    id,
    JSON.stringify(payload),
  ]) as Promise<{ ok: boolean; id: string; imported?: number }>;
const assign = (
  site: string | null,
  people: Record<string, unknown>[],
  company = A,
) =>
  scalar("SELECT public.authorization_hr_site_assign($1,$2,$3::jsonb)", [
    company,
    site,
    JSON.stringify(people),
  ]) as Promise<{ ok: boolean; changed: number }>;
const tx = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE; BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
const rejects = async (
  fn: () => Promise<unknown>,
  message = /autorizzat|disponibil[ei]|valida|validi|cambiata|assegnata|consultare/,
) => {
  await db.exec("SAVEPOINT rejected");
  await expect(fn()).rejects.toThrow(message);
  await db.exec("ROLLBACK TO SAVEPOINT rejected; RELEASE SAVEPOINT rejected");
};
beforeAll(async () => {
  if (nativeRequested) {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1")
      throw Error("Only the isolated local cluster is accepted");
    const sdk = createRequire(import.meta.url)(
      resolve("scripts/fixtures/authorization-runtime/node_modules/pg"),
    ) as { Client: new (config: Record<string, unknown>) => NativeClient };
    nativeConstructor = sdk.Client;
    nativeControl = new sdk.Client({ ...nativeConfig, database: "postgres" });
    await nativeControl.connect();
    expect(
      Object.values(
        (await nativeControl.query("SHOW server_version")).rows[0],
      )[0],
    ).toMatch(/^17\./);
    await nativeControl.query("CREATE DATABASE authorization_hr_sites_fixture");
    nativeCreated = true;
    const c = await newNativeClient();
    db = {
      exec: (sql) => c.query(sql),
      query: (sql, values) => c.query(sql, values),
      close: () => c.end(),
    };
  } else {
    const memory = new PGlite();
    db = {
      exec: (sql) => memory.exec(sql),
      query: (sql, values) =>
        memory.query<Record<string, unknown>>(sql, values),
      close: () => memory.close(),
    };
  }
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  await db.exec(`
    CREATE TABLE hr_sedi(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid REFERENCES companies(id),nome text NOT NULL,indirizzo text,citta text,provincia text,cap text,lat double precision,lng double precision,raggio_mt integer DEFAULT 200,attiva boolean DEFAULT true,created_at timestamptz DEFAULT now());
    ALTER TABLE hr_profili ADD FOREIGN KEY(sede_id) REFERENCES hr_sedi(id) ON DELETE SET NULL;
    ALTER TABLE hr_sedi ENABLE ROW LEVEL SECURITY;
    ALTER TABLE hr_profili ENABLE ROW LEVEL SECURITY;
    GRANT SELECT,INSERT,UPDATE,DELETE ON hr_sedi,hr_profili TO authenticated;
    CREATE POLICY hr_sedi_lettura ON hr_sedi FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND NOT public.utente_e_cliente_esterno());
    CREATE POLICY hr_sedi_persone_gestione ON hr_sedi FOR ALL TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_edit_persone',company_id)) WITH CHECK(public.has_permission_for_company(auth.uid(),'can_edit_persone',company_id));
    CREATE POLICY hr_profili_persone_lettura ON hr_profili FOR SELECT TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_view_persone',company_id));
    CREATE POLICY hr_profili_persone_gestione ON hr_profili FOR ALL TO authenticated USING(public.has_permission_for_company(auth.uid(),'can_edit_persone',company_id)) WITH CHECK(public.has_permission_for_company(auth.uid(),'can_edit_persone',company_id));
    INSERT INTO hr_sedi(id,company_id,nome) VALUES('${SITE}','${A}','Sede attuale'),('${OTHER}','${B}','Sede esterna');
    INSERT INTO hr_profili(id,company_id,nome,cognome) VALUES('${PERSON}','${A}','Persona','Azienda'),('${FOREIGN}','${B}','Persona','Esterna');
  `);
  for (const [v, n] of [
    ["20290911010000", "compatibility"],
    ["20290911020000", "runtime"],
    ["20290911030000", "delegation"],
    ["20290911040000", "resource_bindings"],
    ["20290912070000", "hr_sites"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  // Attivazione solo sulla fixture isolata, dopo il controllo a freddo.
  await db.exec("DO $test$ BEGIN IF EXISTS (SELECT 1 FROM private.authorization_actions WHERE binding_ready) THEN RAISE EXCEPTION 'Premature activation'; END IF; END $test$; UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'trasversale.2.%';");
  // The isolated fixture now enables only this seven-action contract.
  expect(
    await scalar(
      "SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE 'trasversale.2.%' AND binding_ready",
    ),
  ).toBe(7);
  expect(
    await scalar(
      "SELECT count(*)::int FROM private.authorization_actions WHERE binding_ready AND action_id NOT LIKE 'trasversale.1.%' AND action_id NOT LIKE 'trasversale.2.%'",
    ),
  ).toBe(0);
}, 60_000);
afterAll(async () => {
  await db?.close();
  if (nativeCreated)
    await nativeControl?.query("DROP DATABASE authorization_hr_sites_fixture");
  await nativeControl?.end();
});

describe.runIf(
  nativeRequested && process.env.EIC_AUTH_HR_SITES_BROWSER === "1",
)("official HR sites browser", () => {
  it("preserves scoped grants, drafts and the page frame against real local RPCs", async () => {
    // Vite/esbuild must execute in a fresh Node realm, outside jsdom's typed
    // arrays. The child still connects only to this owned local test database.
    const output = execFileSync(
      process.execPath,
      [resolve("scripts/authorization/verify-hr-sites-browser.mjs")],
      {
        cwd: resolve("."),
        env: process.env,
        timeout: 60_000,
        encoding: "utf8",
      },
    );
    console.log(output.trim());
    const result = JSON.parse(
      output
        .trim()
        .split("\n")
        .reverse()
        .find((line) => line.startsWith('{"hr_sites_browser":'))!,
    ).hr_sites_browser as { checks: number };
    expect(result.checks).toBeGreaterThanOrEqual(10);
  }, 60_000);
});

describe.runIf(nativeRequested)("native HR assignment concurrency", () => {
  const begin = async (c: NativeClient, who = AUTH_STAFF) => {
    await c.query("BEGIN");
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [who]);
    await c.query("SET LOCAL ROLE authenticated");
  };
  const waitForLock = async (c: NativeClient, pid: number) => {
    for (let i = 0; i < 100; i++) {
      if (
        (
          await c.query(
            "SELECT wait_event FROM pg_stat_activity WHERE pid=$1",
            [pid],
          )
        ).rows[0]?.wait_event === "advisory"
      )
        return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw Error("Expected HR site lock was not reached");
  };
  it("rebuilds the direct-write permission frame after waiting for a revocation", async () => {
    const holder = await newNativeClient(),
      waiting = await newNativeClient(),
      control = await newNativeClient();
    let pending: Promise<{ code: string }> | undefined;
    try {
      await control.query(
        "UPDATE staff_permissions SET can_view_persone=true,can_edit_persone=true,action_permissions=$1::jsonb WHERE user_id=$2",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.2.3": { decision: "allow", scope: "company" },
            },
          }),
          AUTH_STAFF,
        ],
      );
      await begin(holder, AUTH_ADMIN);
      await holder.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('authorization-company:'||$1,0))",
        [A],
      );
      const pid = Number(
        (await waiting.query("SELECT pg_backend_pid() AS pid")).rows[0].pid,
      );
      await begin(waiting);
      pending = waiting
        .query("UPDATE hr_profili SET sede_id=$1 WHERE id=$2", [SITE, PERSON])
        .then(
          () => ({ code: "success" }),
          (error) => ({ code: String(error.code) }),
        );
      await waitForLock(control, pid);
      const revision = Number(
        (
          await control.query(
            "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
            [AUTH_STAFF, A],
          )
        ).rows[0].action_permissions_revision,
      );
      await holder.query(
        "SELECT public.authorization_save_user($1,$2,$3,'{}'::jsonb,$4::jsonb)",
        [
          A,
          AUTH_STAFF,
          revision,
          JSON.stringify({
            "trasversale.2.3": { decision: "deny", scope: "company" },
          }),
        ],
      );
      await holder.query("COMMIT");
      expect(await pending).toEqual({ code: "42501" });
      await waiting.query("ROLLBACK");
      expect(
        (
          await control.query("SELECT sede_id FROM hr_profili WHERE id=$1", [
            PERSON,
          ])
        ).rows[0].sede_id,
      ).toBeNull();
    } finally {
      await holder.query("ROLLBACK");
      await pending;
      await waiting.query("ROLLBACK");
      await control.query(
        "UPDATE staff_permissions SET can_view_persone=false,can_edit_persone=false,action_permissions=NULL WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await Promise.all([holder.end(), waiting.end(), control.end()]);
    }
  });
  it("rejects a stale second assignment after the first command commits", async () => {
    const first = await newNativeClient(),
      second = await newNativeClient(),
      control = await newNativeClient();
    let pending: Promise<{ code: string }> | undefined;
    try {
      await control.query(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.2.3": { decision: "allow", scope: "company" },
            },
          }),
          AUTH_STAFF,
        ],
      );
      await begin(first);
      await first.query(
        "SELECT public.authorization_hr_site_assign($1,$2,$3::jsonb)",
        [A, SITE, JSON.stringify([{ id: PERSON, previous_sede_id: null }])],
      );
      const pid = Number(
        (await second.query("SELECT pg_backend_pid() AS pid")).rows[0].pid,
      );
      await begin(second);
      pending = second
        .query(
          "SELECT public.authorization_hr_site_assign($1,NULL,$2::jsonb)",
          [A, JSON.stringify([{ id: PERSON, previous_sede_id: null }])],
        )
        .then(
          () => ({ code: "success" }),
          (error) => ({ code: String(error.code) }),
        );
      await waitForLock(control, pid);
      await first.query("COMMIT");
      expect(await pending).toEqual({ code: "PT409" });
      await second.query("ROLLBACK");
      expect(
        (
          await control.query("SELECT sede_id FROM hr_profili WHERE id=$1", [
            PERSON,
          ])
        ).rows[0].sede_id,
      ).toBe(SITE);
    } finally {
      await first.query("ROLLBACK");
      await pending;
      await second.query("ROLLBACK");
      await control.query(
        "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await control.query("UPDATE hr_profili SET sede_id=NULL WHERE id=$1", [
        PERSON,
      ]);
      await Promise.all([first.end(), second.end(), control.end()]);
    }
  });
  it("observes a permission revocation committed while the command waits", async () => {
    const holder = await newNativeClient(),
      waiting = await newNativeClient(),
      control = await newNativeClient();
    let pending: Promise<{ code: string }> | undefined;
    try {
      await control.query(
        "UPDATE staff_permissions SET action_permissions_revision=0,action_permissions=$1::jsonb WHERE user_id=$2",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.2.3": { decision: "allow", scope: "company" },
            },
          }),
          AUTH_STAFF,
        ],
      );
      await begin(holder, AUTH_ADMIN);
      await holder.query(
        "SELECT pg_advisory_xact_lock(hashtextextended('authorization-hr-sites:'||$1,0))",
        [A],
      );
      const pid = Number(
        (await waiting.query("SELECT pg_backend_pid() AS pid")).rows[0].pid,
      );
      await begin(waiting);
      pending = waiting
        .query("SELECT public.authorization_hr_site_assign($1,$2,$3::jsonb)", [
          A,
          SITE,
          JSON.stringify([{ id: PERSON, previous_sede_id: null }]),
        ])
        .then(
          () => ({ code: "success" }),
          (error) => ({ code: String(error.code) }),
        );
      await waitForLock(control, pid);
      const revision = Number(
        (
          await control.query(
            "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
            [AUTH_STAFF, A],
          )
        ).rows[0].action_permissions_revision,
      );
      await holder.query(
        "SELECT public.authorization_save_user($1,$2,$3,'{}'::jsonb,$4::jsonb)",
        [
          A,
          AUTH_STAFF,
          revision,
          JSON.stringify({
            "trasversale.2.3": { decision: "deny", scope: "company" },
          }),
        ],
      );
      await holder.query("COMMIT");
      expect(await pending).toEqual({ code: "42501" });
      await waiting.query("ROLLBACK");
      expect(
        (
          await control.query("SELECT sede_id FROM hr_profili WHERE id=$1", [
            PERSON,
          ])
        ).rows[0].sede_id,
      ).toBeNull();
    } finally {
      await holder.query("ROLLBACK");
      await pending;
      await waiting.query("ROLLBACK");
      await control.query(
        "UPDATE staff_permissions SET action_permissions=NULL,action_permissions_revision=0 WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await Promise.all([holder.end(), waiting.end(), control.end()]);
    }
  });
});

describe("finite HR site contract (actual migration, synthetic native boundary)", () => {
  it(
    "keeps secondary-company HR names separate from full configuration and clock authority",
    tx(async () => {
      await q(
        "INSERT INTO multi_company_access(user_id,company_id,access_role,status) VALUES($1,$2,'company_staff','active')",
        [AUTH_STAFF, B],
      );
      await q(
        "INSERT INTO staff_permissions(user_id,company_id,can_view_persone,can_edit_persone) VALUES($1,$2,true,false)",
        [AUTH_STAFF, B],
      );
      await actor();
      expect(
        await scalar("SELECT count(*)::int FROM hr_sedi WHERE company_id=$1", [
          B,
        ]),
      ).toBe(0);
      expect(
        await scalar(
          "SELECT public.authorization_hr_site_references($1,'hr')",
          [B],
        ),
      ).toEqual({
        company_id: B,
        purpose: "hr",
        rows: [{ id: OTHER, nome: "Sede esterna", attiva: true }],
      });
      await rejects(() =>
        scalar("SELECT public.authorization_hr_site_references($1,'clock')", [
          B,
        ]),
      );
    }),
  );
  it(
    "preserves the outer statement authorization across a nested native callback",
    tx(async () => {
      const inner = "20000000-0000-4000-8000-000000000003";
      await q(
        "INSERT INTO hr_sedi(id,company_id,nome) VALUES($1,$2,'Inner before')",
        [inner, A],
      );
      await db.exec(`CREATE FUNCTION public.hr_nested_callback_test() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
    BEGIN
     IF NEW.id='${SITE}'::uuid AND NEW.nome='Outer' THEN
      UPDATE public.hr_sedi SET nome='Inner after' WHERE id='${inner}'::uuid;
      IF (SELECT count(*) FROM private.authorization_hr_sites_frames WHERE backend=pg_backend_pid() AND transaction_id=txid_current() AND relation_id='public.hr_sedi'::regclass)<>1 THEN
       RAISE EXCEPTION 'Outer authorization frame lost';END IF;
     END IF;RETURN NEW;
    END$$;
    CREATE TRIGGER zz_hr_nested_callback_test BEFORE UPDATE ON hr_sedi FOR EACH ROW EXECUTE FUNCTION public.hr_nested_callback_test();`);
      await rules({ "trasversale.2.6": "allow", "trasversale.2.2": "deny" });
      expect((await command("aggiorna", SITE, { nome: "Outer" })).ok).toBe(
        true,
      );
      await db.exec("RESET ROLE");
      expect(
        await scalar("SELECT nome FROM hr_sedi WHERE id=$1", [inner]),
      ).toBe("Inner after");
      expect(
        await scalar(
          "SELECT count(*)::int FROM private.authorization_hr_sites_frames",
        ),
      ).toBe(0);
    }),
  );
  it(
    "keeps native clock references and GPS hints with configuration denied, without an HR profile",
    tx(async () => {
      await q("UPDATE hr_sedi SET lat=0,lng=0,raggio_mt=200 WHERE id=$1", [
        SITE,
      ]);
      await rules({ "trasversale.2.1": "deny" });
      expect(
        await scalar(
          "SELECT count(*)::int FROM hr_profili WHERE user_id=auth.uid()",
        ),
      ).toBe(0);
      expect(await scalar("SELECT count(*)::int FROM hr_sedi")).toBe(0);
      expect(
        await scalar(
          "SELECT public.authorization_hr_site_references($1,'clock')",
          [A],
        ),
      ).toEqual({
        company_id: A,
        purpose: "clock",
        rows: [{ id: SITE, nome: "Sede attuale", attiva: true }],
      });
      expect(
        await scalar("SELECT public.authorization_hr_site_position($1,0,0)", [
          A,
        ]),
      ).toEqual({
        company_id: A,
        in_sede: true,
        sede: { id: SITE, nome: "Sede attuale" },
      });
      expect(
        await scalar("SELECT public.authorization_hr_site_position($1,1,1)", [
          A,
        ]),
      ).toEqual({
        company_id: A,
        in_sede: false,
        sede: null,
      });
      await rejects(() =>
        scalar("SELECT public.authorization_hr_site_references($1,'hr')", [A]),
      );
      await rejects(() =>
        scalar("SELECT public.authorization_hr_site_references($1,'clock')", [
          B,
        ]),
      );
      await rejects(() =>
        scalar("SELECT public.authorization_hr_site_position($1,0,0)", [B]),
      );
      await db.exec("RESET ROLE");
      await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor();
      expect(
        (
          (await scalar(
            "SELECT public.authorization_hr_site_references($1,'clock')",
            [A],
          )) as { rows: unknown[] }
        ).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "preserves HR names and inactive references without revealing configuration",
    tx(async () => {
      await q("UPDATE hr_sedi SET attiva=false WHERE id=$1", [SITE]);
      await rules({ "trasversale.2.1": "deny" }, true);
      expect(
        await scalar(
          "SELECT public.authorization_hr_site_references($1,'hr')",
          [A],
        ),
      ).toEqual({
        company_id: A,
        purpose: "hr",
        rows: [{ id: SITE, nome: "Sede attuale", attiva: false }],
      });
      expect(
        await scalar(
          "SELECT public.authorization_hr_site_references($1,'clock')",
          [A],
        ),
      ).toEqual({ company_id: A, purpose: "clock", rows: [] });
      expect(await scalar("SELECT count(*)::int FROM hr_sedi")).toBe(0);
    }),
  );
  it(
    "allows an isolated assignment grant to resolve site names but denies blocked actors",
    tx(async () => {
      await rules({ "trasversale.2.1": "deny", "trasversale.2.3": "allow" });
      expect(
        (
          (await scalar(
            "SELECT public.authorization_hr_site_references($1,'hr')",
            [A],
          )) as { rows: unknown[] }
        ).rows,
      ).toHaveLength(1);
      await db.exec("RESET ROLE");
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_STAFF]);
      await actor();
      await rejects(() =>
        scalar("SELECT public.authorization_hr_site_references($1,'clock')", [
          A,
        ]),
      );
      await rejects(() =>
        scalar("SELECT public.authorization_hr_site_references($1,'hr')", [A]),
      );
    }),
  );
  it(
    "delegates only the approved HR action to a subordinate and stops editing after revocation",
    tx(async () => {
      const subordinate = "10000000-0000-4000-8000-000000000004";
      await q("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [
        subordinate,
        A,
      ]);
      await q("INSERT INTO user_roles VALUES($1,'company_staff')", [
        subordinate,
      ]);
      await q(
        "INSERT INTO staff_permissions(user_id,company_id,must_change_password) VALUES($1,$2,false)",
        [subordinate, A],
      );
      await q("UPDATE hr_profili SET user_id=$1 WHERE id=$2", [
        AUTH_STAFF,
        PERSON,
      ]);
      await q(
        "INSERT INTO hr_profili(company_id,user_id,nome,cognome,responsabile_id) VALUES($1,$2,'Persona','Subordinata',$3)",
        [A, subordinate, PERSON],
      );
      await rules({}, true);
      await actor(AUTH_ADMIN);
      await scalar(
        "SELECT public.authorization_save_delegation($1,$2,0,ARRAY['trasversale.2.3'],now()+interval '1 day',true,'company','branch','{}'::uuid[])",
        [A, AUTH_STAFF],
      );
      await actor();
      await scalar(
        "SELECT public.authorization_save_user($1,$2,0,'{}'::jsonb,$3::jsonb)",
        [
          A,
          subordinate,
          JSON.stringify({
            "trasversale.2.3": { decision: "allow", scope: "company" },
          }),
        ],
      );
      await db.exec("RESET ROLE");
      expect(
        await scalar(
          "SELECT action_permissions#>>'{actions,trasversale.2.3,decision}' FROM staff_permissions WHERE user_id=$1",
          [subordinate],
        ),
      ).toBe("allow");
      expect(
        await scalar(
          "SELECT can_edit_persone OR can_view_users OR can_edit_settings_people FROM staff_permissions WHERE user_id=$1",
          [subordinate],
        ),
      ).toBe(false);
      const revision = await scalar(
        "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1",
        [subordinate],
      );
      await actor(AUTH_ADMIN);
      await scalar(
        "SELECT public.authorization_save_delegation($1,$2,1,ARRAY['trasversale.2.3'],now()+interval '1 day',false,'company','branch','{}'::uuid[])",
        [A, AUTH_STAFF],
      );
      await actor();
      await rejects(
        () =>
          scalar(
            "SELECT public.authorization_save_user($1,$2,$3,'{}'::jsonb,$4::jsonb)",
            [
              A,
              subordinate,
              revision,
              JSON.stringify({
                "trasversale.2.3": { decision: "deny", scope: "company" },
              }),
            ],
          ),
        /permessi|autorizza/,
      );
    }),
  );
  it(
    "assigns a large selection with one mutation statement and no permission-frame residue",
    tx(async () => {
      await db.exec(`CREATE TABLE hr_statement_counter(n integer);INSERT INTO hr_statement_counter VALUES(0);
      CREATE FUNCTION public.hr_test_statement_count() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN UPDATE public.hr_statement_counter SET n=n+1;RETURN NULL;END$$;
      CREATE TRIGGER hr_test_statement_counter AFTER UPDATE ON hr_profili FOR EACH STATEMENT EXECUTE FUNCTION public.hr_test_statement_count();`);
      await q(
        "INSERT INTO hr_profili(id,company_id,nome,cognome) SELECT ('30000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,$1,'Synthetic','Person' FROM generate_series(100,299)n",
        [A],
      );
      await rules({ "trasversale.2.3": "allow" });
      const people = Array.from(
        { length: 200 },
        (_, i): { id: string; previous_sede_id: string | null } => ({
          id: `30000000-0000-4000-8000-${String(i + 100).padStart(12, "0")}`,
          previous_sede_id: null,
        }),
      );
      expect(await assign(SITE, people)).toEqual({ ok: true, changed: 200 });
      await db.exec("RESET ROLE");
      expect(await scalar("SELECT n FROM hr_statement_counter")).toBe(1);
      expect(
        await scalar(
          "SELECT count(*)::int FROM private.authorization_hr_sites_frames",
        ),
      ).toBe(0);
    }),
  );
  it(
    "preserves inherited reads and native HR edits without enabling account creation",
    tx(async () => {
      await rules({}, true);
      expect(await scalar("SELECT count(*)::int FROM hr_sedi")).toBe(1);
      expect(
        (await command("aggiorna", SITE, { nome: "Sede aggiornata" })).ok,
      ).toBe(true);
      await db.exec("RESET ROLE");
      expect(
        await scalar(
          "SELECT count(*)::int FROM private.authorization_hr_sites_frames",
        ),
      ).toBe(0);
    }),
  );
  it(
    "keeps native write denial for inherited users without HR modification",
    tx(async () => {
      await rules({});
      await rejects(() => command("aggiorna", SITE, { nome: "Non cambia" }));
      expect(await scalar("SELECT nome FROM hr_sedi WHERE id=$1", [SITE])).toBe(
        "Sede attuale",
      );
    }),
  );
  it(
    "an isolated creation grant creates a site without opening HR or user accounts",
    tx(async () => {
      await rules({ "trasversale.2.5": "allow" });
      const saved = await command("crea", null, { nome: "Nuova sede" });
      expect(saved.ok).toBe(true);
      expect(Object.keys(saved).sort()).toEqual(["id", "ok"]);
      expect(await scalar("SELECT count(*)::int FROM hr_profili")).toBe(0);
      expect(
        await scalar(
          "SELECT can_view_settings_people OR can_view_users OR can_edit_persone FROM staff_permissions WHERE user_id=auth.uid()",
        ),
      ).toBe(false);
      await rejects(() =>
        command("aggiorna", SITE, { nome: "Non autorizzato" }),
      );
      await rejects(() => command("elimina", SITE));
    }),
  );
  it(
    "creation does not grant GPS configuration",
    tx(async () => {
      await rules({ "trasversale.2.5": "allow", "trasversale.2.2": "deny" });
      await rejects(() =>
        command("crea", null, {
          nome: "Nuova",
          lat: 41,
          lng: 12,
          raggio_mt: 200,
        }),
      );
      expect((await command("crea", null, { nome: "Senza GPS" })).ok).toBe(
        true,
      );
    }),
  );
  it(
    "coordinates and general site data have independent commands",
    tx(async () => {
      await rules({ "trasversale.2.2": "allow", "trasversale.2.6": "deny" });
      expect(
        (await command("aggiorna", SITE, { lat: 41, lng: 12, raggio_mt: 250 }))
          .ok,
      ).toBe(true);
      await rejects(() =>
        command("aggiorna", SITE, {
          nome: "Nome non concesso",
          lat: 42,
          lng: 13,
        }),
      );
      expect(await scalar("SELECT lat FROM hr_sedi WHERE id=$1", [SITE])).toBe(
        41,
      );
    }),
  );
  it(
    "rejects an invalid GPS pair and leaves an old unconfigured site editable",
    tx(async () => {
      await rules({}, true);
      await rejects(() => command("aggiorna", SITE, { lat: 41 }));
      await db.exec("RESET ROLE");
      await q("UPDATE hr_sedi SET raggio_mt=NULL WHERE id=$1", [SITE]);
      await actor();
      expect((await command("aggiorna", SITE, { nome: "Solo nome" })).ok).toBe(
        true,
      );
    }),
  );
  it(
    "denied site consultation closes direct reads but not an independently granted change",
    tx(async () => {
      await rules({ "trasversale.2.1": "deny", "trasversale.2.6": "allow" });
      expect(await scalar("SELECT count(*)::int FROM hr_sedi")).toBe(0);
      const context = (await scalar(
        "SELECT public.authorization_hr_site_edit_context($1,$2)",
        [A, SITE],
      )) as { details: boolean; gps: boolean; site: Record<string, unknown> };
      expect(context).toMatchObject({
        details: true,
        gps: false,
        site: { id: SITE, nome: "Sede attuale" },
      });
      expect(context.site).not.toHaveProperty("lat");
      expect(context.site).not.toHaveProperty("raggio_mt");
      await rejects(() =>
        scalar("SELECT public.authorization_hr_site_edit_context($1,$2)", [
          A,
          OTHER,
        ]),
      );
      expect(
        (await command("aggiorna", SITE, { nome: "Correzione autorizzata" }))
          .ok,
      ).toBe(true);
    }),
  );
  it(
    "projects only GPS fields for an independent GPS grant and only names for deletion",
    tx(async () => {
      await rules({
        "trasversale.2.1": "deny",
        "trasversale.2.2": "allow",
        "trasversale.2.6": "deny",
      });
      const context = (await scalar(
        "SELECT public.authorization_hr_site_edit_context($1,$2)",
        [A, SITE],
      )) as { details: boolean; gps: boolean; site: Record<string, unknown> };
      expect(context).toMatchObject({ details: false, gps: true });
      expect(Object.keys(context.site).sort()).toEqual([
        "id",
        "lat",
        "lng",
        "nome",
        "raggio_mt",
      ]);
      await rules({
        "trasversale.2.1": "deny",
        "trasversale.2.2": "deny",
        "trasversale.2.6": "deny",
        "trasversale.2.7": "allow",
      });
      expect(
        (
          (await scalar(
            "SELECT public.authorization_hr_site_references($1,'hr')",
            [A],
          )) as { rows: unknown[] }
        ).rows,
      ).toHaveLength(1);
      await rejects(() =>
        scalar("SELECT public.authorization_hr_site_edit_context($1,$2)", [
          A,
          SITE,
        ]),
      );
      expect((await command("elimina", SITE)).ok).toBe(true);
      await db.exec("RESET ROLE");
      expect(
        await scalar(
          "SELECT count(*)::int FROM private.authorization_hr_sites_frames",
        ),
      ).toBe(0);
    }),
  );
  it(
    "protects direct REST-equivalent modifications as well as the new command",
    tx(async () => {
      await rules(
        {
          "trasversale.2.2": "deny",
          "trasversale.2.6": "deny",
          "trasversale.2.7": "deny",
        },
        true,
      );
      await rejects(() =>
        q("UPDATE hr_sedi SET lat=41,lng=12 WHERE id=$1", [SITE]),
      );
      await rejects(() =>
        q("UPDATE hr_sedi SET nome='No' WHERE id=$1", [SITE]),
      );
      await rejects(() => q("DELETE FROM hr_sedi WHERE id=$1", [SITE]));
    }),
  );
  it(
    "assignment grants only the site column and returns no confidential HR data",
    tx(async () => {
      await rules({ "trasversale.2.3": "allow" });
      expect(
        await assign(SITE, [{ id: PERSON, previous_sede_id: null }]),
      ).toEqual({ ok: true, changed: 1 });
      expect(await scalar("SELECT count(*)::int FROM hr_profili")).toBe(0);
      const payload = (await scalar(
        "SELECT public.authorization_hr_site_people($1,NULL,500)",
        [A],
      )) as { company_id: string; people: Record<string, unknown>[] };
      expect(payload.people).toHaveLength(1);
      expect(Object.keys(payload.people[0]).sort()).toEqual([
        "attivo",
        "cognome",
        "id",
        "mansione",
        "nome",
        "sede_id",
      ]);
      expect(payload.people[0].sede_id).toBe(SITE);
    }),
  );
  it(
    "rejects stale assignment revisions and rolls back the entire multi-person request",
    tx(async () => {
      await rules({ "trasversale.2.3": "allow" });
      await rejects(() =>
        assign(SITE, [
          { id: PERSON, previous_sede_id: null },
          { id: FOREIGN, previous_sede_id: null },
        ]),
      );
      const result = await assign(SITE, [
        { id: PERSON, previous_sede_id: null },
      ]);
      expect(result.changed).toBe(1);
      await rejects(() =>
        assign(null, [{ id: PERSON, previous_sede_id: null }]),
      );
    }),
  );
  it(
    "does not borrow a site from another company",
    tx(async () => {
      await rules({ "trasversale.2.3": "allow", "trasversale.2.6": "allow" });
      await rejects(() =>
        assign(OTHER, [{ id: PERSON, previous_sede_id: null }]),
      );
      await rejects(() => command("aggiorna", OTHER, { nome: "Esterna" }));
      await rejects(() => command("crea", null, { nome: "Altra azienda" }, B));
    }),
  );
  it(
    "guards the assignment field even through existing native HR writes",
    tx(async () => {
      await rules({ "trasversale.2.3": "deny" }, true);
      await rejects(() =>
        q("UPDATE hr_profili SET sede_id=$1 WHERE id=$2", [SITE, PERSON]),
      );
      await q("UPDATE hr_profili SET mansione='Tecnico' WHERE id=$1", [PERSON]);
      expect(
        await scalar("SELECT mansione FROM hr_profili WHERE id=$1", [PERSON]),
      ).toBe("Tecnico");
    }),
  );
  it(
    "prevents deleting an assigned site through the command and direct table",
    tx(async () => {
      await rules({}, true);
      await assign(SITE, [{ id: PERSON, previous_sede_id: null }]);
      await rules({ "trasversale.2.7": "allow" }, true);
      await rejects(() => command("elimina", SITE));
      await rejects(() => q("DELETE FROM hr_sedi WHERE id=$1", [SITE]));
    }),
  );
  it(
    "imports only authorized active company sites, without manual creation or overwriting HR GPS",
    tx(async () => {
      await db.exec("RESET ROLE");
      await q(
        "INSERT INTO sedi(company_id,nome,tipo,lat,lng) VALUES($1,'Magazzino da importare','magazzino',41,12),($1,'Sede attuale','ufficio',40,13),($2,'Esterna','ufficio',39,14)",
        [A, B],
      );
      await rules({ "trasversale.2.4": "allow", "trasversale.2.5": "deny" });
      expect((await command("importa", null)).imported).toBe(1);
      expect((await command("importa", null)).imported).toBe(0);
      expect(await scalar("SELECT lat FROM hr_sedi WHERE id=$1", [SITE])).toBe(
        null,
      );
      await rejects(() => command("crea", null, { nome: "Arbitraria" }));
    }),
  );
  it(
    "import permission cannot override a company-site source denial",
    tx(async () => {
      await rules({ "trasversale.2.4": "allow", "trasversale.1.1": "deny" });
      await rejects(() => command("importa", null));
    }),
  );
  it(
    "rechecks blocked and read-only callers",
    tx(async () => {
      await rules({ "trasversale.2.6": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [AUTH_STAFF],
      );
      await actor();
      await rejects(() => command("aggiorna", SITE, { nome: "No" }));
      await db.exec("RESET ROLE");
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_STAFF]);
      await actor();
      await rejects(() => command("aggiorna", SITE, { nome: "No" }));
    }),
  );
  it(
    "does not authorize an employee-only role from an arbitrary stored positive rule",
    tx(async () => {
      await rules({ "trasversale.2.6": "allow" });
      await db.exec("RESET ROLE");
      await q("UPDATE user_roles SET role='worker' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor();
      await rejects(() => command("aggiorna", SITE, { nome: "No" }));
    }),
  );
  it(
    "retains administrator access and closes private receipts/anonymous APIs",
    tx(async () => {
      await rules({ "trasversale.2.1": "deny", "trasversale.2.6": "deny" });
      await actor(AUTH_ADMIN);
      expect(
        (await command("aggiorna", SITE, { nome: "Amministratore" })).ok,
      ).toBe(true);
      await db.exec("RESET ROLE");
      expect(
        await scalar(
          "SELECT has_table_privilege('authenticated','private.authorization_hr_sites_imports','INSERT')",
        ),
      ).toBe(false);
      expect(
        await scalar(
          "SELECT has_function_privilege('anon','public.authorization_hr_site_command(uuid,text,uuid,jsonb)','EXECUTE')",
        ),
      ).toBe(false);
    }),
  );
});
