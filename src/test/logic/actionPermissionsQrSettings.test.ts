import { beforeAll, afterAll, describe, it, expect } from "vitest";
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
  AUTH_OTHER_ADMIN,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
interface TestDatabase {
  exec(sql: string): Promise<unknown>;
  query(
    sql: string,
    args?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
  close(): Promise<void>;
}
interface NativeClient {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(
    sql: string,
    args?: unknown[],
  ): Promise<{ rows: Record<string, unknown>[] }>;
}
const nativeRequested = process.env.EIC_AUTH_QR_SETTINGS_PG === "1";
const nativeConfig = {
  host: "127.0.0.1",
  port: 6546,
  user: "postgres",
  connectionTimeoutMillis: 3000,
};
let nativeControl: NativeClient | undefined;
let nativeConstructor:
  | (new (config: Record<string, unknown>) => NativeClient)
  | undefined;
let nativeCreated = false;
let db: TestDatabase;
const q = (sql: string, args: unknown[] = []) => db.query(sql, args);
const value = async (sql: string, args: unknown[] = []): Promise<unknown> =>
  Object.values((await q(sql, args)).rows[0])[0];
const actor = async (id = AUTH_STAFF) => {
  await db.exec("RESET ROLE");
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)", [id]);
  await db.exec("SET ROLE authenticated");
};
const rules = async (actions: Record<string, string>, native = false) => {
  await db.exec("RESET ROLE");
  await q(
    "UPDATE staff_permissions SET can_view_settings_orders=$1,can_edit_settings_orders=$1,action_permissions=$2::jsonb WHERE user_id=$3 AND company_id=$4",
    [
      native,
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
interface QrList {
  company_id: string;
  readable: boolean;
  editable: boolean;
  archivable: boolean;
  exportable: boolean;
  rows: Record<string, unknown>[];
}
const list = (company = A, after: string | null = null, limit = 500) =>
  value("SELECT public.authorization_qr_list($1,$2,$3)", [
    company,
    after,
    limit,
  ]) as Promise<QrList>;
const command = (
  operation: string,
  id: unknown = null,
  payload: Record<string, unknown> = {},
  version: unknown = null,
  company = A,
) =>
  value("SELECT public.authorization_qr_command($1,$2,$3,$4::jsonb,$5)", [
    company,
    id,
    operation,
    JSON.stringify(payload),
    version,
  ]) as Promise<{
    company_id: string;
    id: string;
    version: string;
    operation: string;
  }>;
const payload = () => ({
  name: "QR nuovo",
  destination_url: "https://example.test/work",
  qr_type: "url",
  access_level: "public",
  status: "active",
});
const QR = "ff180000-0000-4000-8000-000000000001";
const FOREIGN = "ff180000-0000-4000-8000-000000000002";
const transaction = (run: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE; BEGIN");
  try {
    await run();
  } finally {
    await db.exec("ROLLBACK; RESET ROLE");
  }
};
const rejected = async (
  run: () => Promise<unknown>,
  text = /autorizzat|non disponibili|non disponibile/i,
) => {
  await db.exec("SAVEPOINT rejected");
  await expect(run()).rejects.toThrow(text);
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
    await nativeControl.query(
      "CREATE DATABASE authorization_qr_settings_fixture",
    );
    nativeCreated = true;
    const c = new sdk.Client({
      ...nativeConfig,
      database: "authorization_qr_settings_fixture",
    });
    await c.connect();
    await c.query("SET statement_timeout='8s'");
    db = {
      exec: (sql) => c.query(sql),
      query: (sql, args) => c.query(sql, args),
      close: () => c.end(),
    };
  } else {
    const memory = new PGlite();
    db = {
      exec: (sql) => memory.exec(sql),
      query: (sql, args) => memory.query<Record<string, unknown>>(sql, args),
      close: () => memory.close(),
    };
  }
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  await db.exec(
    "CREATE TABLE auth.users(id uuid PRIMARY KEY);INSERT INTO auth.users SELECT id FROM profiles",
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20261229004000_company_dynamic_qr_codes.sql",
      "utf8",
    ),
  );
  // Current native active-membership policy; the resource-specific overlay
  // must not replace its alternatives or its public redirect reader.
  await db.exec(`DROP POLICY company_qr_codes_company_access ON company_qr_codes;
   CREATE POLICY company_qr_codes_company_access ON company_qr_codes FOR ALL USING(company_id=public.get_my_company_id() OR EXISTS(SELECT 1 FROM multi_company_access m WHERE m.user_id=auth.uid() AND m.company_id=company_qr_codes.company_id AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))) WITH CHECK(company_id=public.get_my_company_id() OR EXISTS(SELECT 1 FROM multi_company_access m WHERE m.user_id=auth.uid() AND m.company_id=company_qr_codes.company_id AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())));
   CREATE POLICY blocked ON company_qr_codes AS RESTRICTIVE FOR ALL TO authenticated USING(NOT public.utente_bloccato()) WITH CHECK(NOT public.utente_bloccato());
   GRANT SELECT,INSERT,UPDATE,DELETE ON company_qr_codes,company_qr_scan_logs TO authenticated;
   GRANT SELECT ON multi_company_access TO authenticated,anon;
   ALTER TABLE multi_company_access ENABLE ROW LEVEL SECURITY;
   CREATE POLICY own_membership ON multi_company_access FOR SELECT USING(user_id=auth.uid());
   GRANT SELECT ON profiles TO authenticated,anon;
   ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
   CREATE POLICY own_profile ON profiles FOR SELECT USING(id=auth.uid());
   GRANT SELECT ON company_qr_codes TO anon;
   INSERT INTO company_qr_codes(id,company_id,name,destination_url,public_token,created_by) VALUES('${QR}','${A}','QR attuale','https://example.test/old','first-qr-token-123456','${AUTH_ADMIN}'),('${FOREIGN}','${B}','QR esterno','https://example.test/other','other-qr-token-12345','${AUTH_OTHER_ADMIN}');`);
  for (const [prefix, name] of [
    ["20290911010000", "compatibility"],
    ["20290911020000", "runtime"],
    ["20290911030000", "delegation"],
    ["20290911040000", "resource_bindings"],
    ["20290810075000", "PUBLIC_QR_COMPATIBILITY"],
    ["20290912080000", "qr_settings"],
  ])
    await db.exec(
      readFileSync(
        name === "PUBLIC_QR_COMPATIBILITY" ? "supabase/migrations/20290810075000_public_qr_resolver_compatibility.sql" : `supabase/migrations/${prefix}_action_permissions_${name}.sql`,
        "utf8",
      ),
    );
  // Attivazione solo sulla fixture isolata, dopo il controllo a freddo.
  await db.exec("DO $test$ BEGIN IF EXISTS (SELECT 1 FROM private.authorization_actions WHERE binding_ready) THEN RAISE EXCEPTION 'Premature activation'; END IF; END $test$; UPDATE private.authorization_actions SET binding_ready=true WHERE (action_id LIKE 'trasversale.11.%' OR action_id='can_view_settings_orders.7');");
  expect(
    await value(
      "SELECT count(*)::int FROM private.authorization_actions WHERE (action_id LIKE 'trasversale.11.%' OR action_id='can_view_settings_orders.7') AND binding_ready",
    ),
  ).toBe(6);
}, 60000);
afterAll(async () => {
  await db?.close();
  if (nativeCreated)
    await nativeControl?.query(
      "DROP DATABASE authorization_qr_settings_fixture",
    );
  await nativeControl?.end();
});

describe("finite QR configuration authority", () => {
  it("preserves inherited editors while closing membership-only and readonly raw writes",transaction(async()=>{
    await rules({},false);
    await rejected(()=>q("UPDATE company_qr_codes SET name='Membership only' WHERE id=$1",[QR]),/configurazione QR/);
    await rules({},true);await db.exec("RESET ROLE");await q("UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",[AUTH_STAFF,A]);await actor();
    await rejected(()=>q("UPDATE company_qr_codes SET name='Readonly' WHERE id=$1",[QR]),/configurazione QR/);
    await db.exec("RESET ROLE");await q("INSERT INTO staff_permissions(user_id,company_id,sola_lettura) VALUES($1,$2,true)",[AUTH_ADMIN,A]);await actor(AUTH_ADMIN);
    await q("UPDATE company_qr_codes SET name='Real administrator' WHERE id=$1",[QR]);
    expect(await value("SELECT name FROM company_qr_codes WHERE id=$1",[QR])).toBe("Real administrator");
  }));
  it("preserves a genuine company FK cascade despite denied manual QR deletion",transaction(async()=>{
    await rules({"trasversale.11.3":"deny","trasversale.11.4":"deny"});await db.exec("RESET ROLE");
    // Keep these synthetic membership rows visible during the cascade, as
    // permitted by FK callback ordering, then roll back all fixture DDL.
    await db.exec("ALTER TABLE profiles ALTER CONSTRAINT profiles_company_id_fkey DEFERRABLE INITIALLY DEFERRED;ALTER TABLE staff_permissions ALTER CONSTRAINT staff_permissions_company_id_fkey DEFERRABLE INITIALLY DEFERRED;ALTER TABLE hr_profili ALTER CONSTRAINT hr_profili_company_id_fkey DEFERRABLE INITIALLY DEFERRED;SET CONSTRAINTS ALL DEFERRED");
    await q("DELETE FROM companies WHERE id=$1",[A]);
    expect(await value("SELECT count(*)::int FROM company_qr_codes WHERE company_id=$1",[A])).toBe(0);
    expect(await value("SELECT count(*)::int FROM private.authorization_qr_frames")).toBe(0);
  }));
  it("keeps the configuration version independent from the connection timezone",transaction(async()=>{
    await rules({"trasversale.11.3":"allow"});
    await db.exec("RESET ROLE");await q("UPDATE company_qr_codes SET expires_at='2027-01-02T03:04:05Z' WHERE id=$1",[QR]);await actor();
    await db.exec("SET LOCAL TIME ZONE 'UTC'");const utc=(await list()).rows[0].version;
    await db.exec("SET LOCAL TIME ZONE 'Pacific/Auckland'");expect((await list()).rows[0].version).toBe(utc);
  }));
  it("preserves the native Auth creator FK without granting audit-field edits",transaction(async()=>{
    await rules({"trasversale.11.3":"deny","trasversale.11.4":"deny"});
    await db.exec("RESET ROLE");
    await q("DELETE FROM auth.users WHERE id=$1",[AUTH_ADMIN]);
    expect(await value("SELECT created_by FROM company_qr_codes WHERE id=$1",[QR])).toBeNull();
    expect(await value("SELECT name FROM company_qr_codes WHERE id=$1",[QR])).toBe("QR attuale");
    expect(await value("SELECT count(*)::int FROM private.authorization_qr_frames")).toBe(0);
  }));
  it(
    "does not expose a permission oracle through a forged read-overlay actor",
    transaction(async () => {
      await actor();
      const forged = {
        user_id: AUTH_ADMIN,
        companies: {
          [A]: {
            policy: {
              actions: {
                "trasversale.11.1": { decision: "allow", scope: "company" },
              },
            },
            read_only: false,
          },
        },
        actions: {
          "trasversale.11.1": {
            ready: true,
            scopes: ["company"],
            read_only_blocked: false,
          },
        },
      };
      expect(
        await value(
          "SELECT public.authorization_qr_read_overlay($1::jsonb,$2)",
          [JSON.stringify(forged), A],
        ),
      ).toBe(false);
    }),
  );
  it(
    "does not allow a configuration reader to forge counters or creation dates",
    transaction(async () => {
      await rules({ "trasversale.11.1": "allow" });
      await rejected(
        () =>
          q("UPDATE company_qr_codes SET scan_count=100000 WHERE id=$1", [QR]),
        /contatori/,
      );
      await rejected(
        () =>
          q(
            "UPDATE company_qr_codes SET created_at=now()-interval '1 year' WHERE id=$1",
            [QR],
          ),
        /Identità/,
      );
    }),
  );
  it(
    "preserves inherited native reads and writes without activating other capabilities",
    transaction(async () => {
      await rules({}, true);
      const before = await list();
      expect(before.rows).toHaveLength(1);
      const result = await command(
        "modifica",
        QR,
        { name: "Titolo ereditato" },
        before.rows[0].version,
      );
      expect(result.id).toBe(QR);
      expect((await list()).rows[0].name).toBe("Titolo ereditato");
    }),
  );
  it(
    "creates with an isolated grant, server actor/token and no existing-roster read",
    transaction(async () => {
      await rules({ "trasversale.11.2": "allow" });
      expect((await list()).rows).toEqual([]);
      const created = await command("crea", null, payload());
      expect(created.company_id).toBe(A);
      await db.exec("RESET ROLE");
      expect(
        (
          await q(
            "SELECT created_by,scan_count,length(public_token)::int AS length FROM company_qr_codes WHERE id=$1",
            [created.id],
          )
        ).rows[0],
      ).toMatchObject({ created_by: AUTH_STAFF, scan_count: 0, length: 32 });
      expect(
        await value(
          "SELECT can_edit_settings_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
          [AUTH_STAFF, A],
        ),
      ).toBe(false);
    }),
  );
  it(
    "keeps independent editing available while full consultation and export are denied",
    transaction(async () => {
      await rules({
        "trasversale.11.1": "deny",
        "trasversale.11.3": "allow",
        "trasversale.11.5": "deny",
      });
      expect(
        await value(
          "SELECT count(*)::int FROM company_qr_codes WHERE company_id=$1",
          [A],
        ),
      ).toBe(0);
      const data = await list();
      expect(data).toMatchObject({
        readable: false,
        editable: true,
        exportable: false,
      });
      expect(data.rows[0]).toMatchObject({
        id: QR,
        destination_url: "https://example.test/old",
      });
      for (const key of [
        "public_token",
        "scan_count",
        "last_scanned_at",
        "created_by",
      ])
        expect(data.rows[0]).not.toHaveProperty(key);
      await command(
        "modifica",
        QR,
        { name: "Solo anagrafica" },
        data.rows[0].version,
      );
      expect((await list()).rows[0].name).toBe("Solo anagrafica");
    }),
  );
  it(
    "archives using a minimal name/status projection without editing or exposing destinations",
    transaction(async () => {
      await rules({
        "trasversale.11.1": "deny",
        "trasversale.11.4": "allow",
        "trasversale.11.5": "deny",
      });
      const data = await list();
      expect(Object.keys(data.rows[0]).sort()).toEqual([
        "id",
        "name",
        "status",
        "version",
      ]);
      await command("archivia", QR, {}, data.rows[0].version);
      expect((await list()).rows[0].status).toBe("archived");
    }),
  );
  it(
    "exports the QR reference without granting destination editing or scan history",
    transaction(async () => {
      await rules({ "trasversale.11.1": "deny", "trasversale.11.5": "allow" });
      const row = (await list()).rows[0];
      expect(row.public_token).toBe("first-qr-token-123456");
      expect(row).not.toHaveProperty("destination_url");
      expect(row).not.toHaveProperty("scan_count");
      await rejected(() =>
        command("modifica", QR, { name: "Denied" }, row.version),
      );
    }),
  );
  it(
    "retains the management default and supports a narrower explicit operation denial",
    transaction(async () => {
      await rules({
        "can_view_settings_orders.7": "allow",
        "trasversale.11.2": "deny",
      });
      expect((await list()).editable).toBe(true);
      await rejected(() => command("crea", null, payload()));
      const row = (await list()).rows[0];
      await command("modifica", QR, { name: "Allowed" }, row.version);
    }),
  );
  it(
    "lets the specific grant enable one operation under the management denial",
    transaction(async () => {
      await rules(
        { "can_view_settings_orders.7": "deny", "trasversale.11.2": "allow" },
        true,
      );
      await command("crea", null, payload());
      await rejected(() => command("archivia", QR, {}, "stale"));
    }),
  );
  it(
    "enforces write denial on the old direct API too",
    transaction(async () => {
      await rules(
        { "trasversale.11.3": "deny", "trasversale.11.4": "deny" },
        true,
      );
      await rejected(() =>
        q("UPDATE company_qr_codes SET name='Denied' WHERE id=$1", [QR]),
      );
      await rejected(() =>
        q("UPDATE company_qr_codes SET status='archived' WHERE id=$1", [QR]),
      );
      expect((await list()).rows[0].name).toBe("QR attuale");
    }),
  );
  it(
    "keeps native public scan counters operational under saved configuration denials",
    transaction(async () => {
      await rules(
        { "trasversale.11.3": "deny", "trasversale.11.4": "deny" },
        true,
      );
      await q(
        "INSERT INTO company_qr_scan_logs(company_id,qr_code_id,scan_status) VALUES($1,$2,'opened')",
        [A, QR],
      );
      expect((await list()).rows[0].scan_count).toBe(1);
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_qr_frames",
        ),
      ).toBe(0);
    }),
  );
  it(
    "does not turn a scan into a stale configuration conflict",
    transaction(async () => {
      await rules({ "trasversale.11.3": "allow" });
      const row = (await list()).rows[0];
      await q(
        "INSERT INTO company_qr_scan_logs(company_id,qr_code_id,scan_status) VALUES($1,$2,'opened')",
        [A, QR],
      );
      await command("modifica", QR, { name: "After scan" }, row.version);
      expect((await list()).rows[0].name).toBe("After scan");
    }),
  );
  it(
    "rejects stale configuration and preserves the prior successful save",
    transaction(async () => {
      await rules({ "trasversale.11.3": "allow" });
      const row = (await list()).rows[0];
      await command("modifica", QR, { name: "First" }, row.version);
      await rejected(
        () => command("modifica", QR, { name: "Lost" }, row.version),
        /è cambiato/,
      );
      expect((await list()).rows[0].name).toBe("First");
    }),
  );
  it(
    "does not grant archiving or destructive deletion through an editing permission",
    transaction(async () => {
      await rules({ "trasversale.11.3": "allow" });
      const row = (await list()).rows[0];
      await rejected(() =>
        command("modifica", QR, { status: "archived" }, row.version),
      );
      await rejected(
        () => q("DELETE FROM company_qr_codes WHERE id=$1", [QR]),
        /Archivia/,
      );
    }),
  );
  it(
    "cannot change company or provenance, including a move to an active second company",
    transaction(async () => {
      await rules({ "trasversale.11.3": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "INSERT INTO multi_company_access(user_id,company_id,status,access_role) VALUES($1,$2,'active','company_staff')",
        [AUTH_STAFF, B],
      );
      await actor();
      await rejected(
        () =>
          q("UPDATE company_qr_codes SET company_id=$1 WHERE id=$2", [B, QR]),
        /Identità/,
      );
      await rejected(
        () =>
          q(
            "UPDATE company_qr_codes SET public_token='forged-new-token-123' WHERE id=$1",
            [QR],
          ),
        /Identità/,
      );
    }),
  );
  it.each([AUTH_OTHER_ADMIN])(
    "does not borrow another company's authority",
    transaction(async () => {
      await rules({ "trasversale.11.3": "allow" });
      await actor(AUTH_OTHER_ADMIN);
      await rejected(() => list());
      await rejected(() =>
        command("modifica", QR, { name: "Foreign" }, "not-a-version"),
      );
    }),
  );
  it(
    "rechecks blocked, readonly and field-only identities without promoting their role",
    transaction(async () => {
      await rules({ "trasversale.11.2": "allow" });
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await actor();
      await rejected(() => command("crea", null, payload()));
      await db.exec("RESET ROLE");
      await q(
        "UPDATE staff_permissions SET sola_lettura=false WHERE user_id=$1 AND company_id=$2",
        [AUTH_STAFF, A],
      );
      await q("UPDATE user_roles SET role='employee' WHERE user_id=$1", [
        AUTH_STAFF,
      ]);
      await actor();
      await rejected(() => command("crea", null, payload()));
      await db.exec("RESET ROLE");
      await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_STAFF]);
      await actor();
      await rejected(() => list());
    }),
  );
  it(
    "rejects forged fields and anonymous privileged endpoints",
    transaction(async () => {
      await rules({ "trasversale.11.2": "allow" });
      await rejected(
        () => command("crea", null, { ...payload(), created_by: AUTH_ADMIN }),
        /Campi/,
      );
      await rejected(
        () => command("crea", null, { ...payload(), scan_count: 100 }),
        /Campi/,
      );
      await db.exec("RESET ROLE; SET ROLE anon");
      await rejected(() => list(), /permission denied/);
    }),
  );
  it(
    "bounds pages and resolves the published token without exposing company configuration",
    transaction(async () => {
      await rules({ "trasversale.11.1": "allow" });
      await rejected(() => list(A, null, 1001), /non valida/);
      const rows = (await list(A, null, 1)).rows;
      expect(rows).toHaveLength(1);
      expect((await list(A, rows[0].id as string, 1)).rows).toEqual([]);
      await db.exec(
        "RESET ROLE; SELECT set_config('request.jwt.claim.sub','',false); SET ROLE anon",
      );
      await rejected(
        () => value("SELECT count(*)::int FROM company_qr_codes"),
        /permission denied/,
      );
      expect(
        await value(
          "SELECT public.authorization_resolve_public_qr('first-qr-token-123456')",
        ),
      ).toEqual({
        available: true,
        name: "QR attuale",
        destination_url: "https://example.test/old",
      });
    }),
  );
  it(
    "keeps public scans working for a signed-in identity with consultation denied",
    transaction(async () => {
      await rules({ "trasversale.11.1": "deny" });
      expect(
        await value("SELECT count(*)::int FROM company_qr_codes WHERE id=$1", [
          QR,
        ]),
      ).toBe(0);
      expect(
        await value(
          "SELECT public.authorization_resolve_public_qr('first-qr-token-123456')",
        ),
      ).toMatchObject({ available: true });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT scan_count FROM company_qr_codes WHERE id=$1", [
          QR,
        ]),
      ).toBe(1);
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_qr_frames",
        ),
      ).toBe(0);
    }),
  );
  it.each(["private", "inactive", "expired", "unsafe"])(
    "does not resolve or count an unavailable %s QR",
    (kind) =>
      transaction(async () => {
        await db.exec("RESET ROLE");
        const patches: Record<string, string> = {
          private: "access_level='private'",
          inactive: "status='inactive'",
          expired: "expires_at=now()-interval '1 minute'",
          unsafe: "destination_url='javascript:alert(1)'",
        };
        await db.exec(
          `UPDATE company_qr_codes SET ${patches[kind]} WHERE id='${QR}'`,
        );
        await actor();
        expect(
          await value(
            "SELECT public.authorization_resolve_public_qr('first-qr-token-123456')",
          ),
        ).toEqual({ available: false });
        await db.exec("RESET ROLE");
        expect(
          await value("SELECT scan_count FROM company_qr_codes WHERE id=$1", [
            QR,
          ]),
        ).toBe(0);
      })(),
  );
});

describe.runIf(nativeRequested)("native QR concurrent sessions", () => {
  const session = async () => {
    if (!nativeConstructor) throw Error("Native fixture missing");
    const c = new nativeConstructor({
      ...nativeConfig,
      database: "authorization_qr_settings_fixture",
    });
    await c.connect();
    await c.query("SET statement_timeout='5s'");
    return c;
  };
  const begin = async (c: NativeClient) => {
    await c.query("BEGIN");
    await c.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [
      AUTH_STAFF,
    ]);
    await c.query("SET LOCAL ROLE authenticated");
  };
  const blocked = async (pid: unknown) => {
    for (let i = 0; i < 100; i++) {
      if (
        (
          await nativeControl!.query(
            "SELECT wait_event_type='Lock' AS blocked FROM pg_stat_activity WHERE pid=$1",
            [pid],
          )
        ).rows[0]?.blocked === true
      )
        return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw Error("Expected a real native lock wait");
  };
  const finish = async (...clients: NativeClient[]) => {
    for (const c of clients) {
      await c.query("ROLLBACK").catch(() => {});
      await c.end();
    }
    await db.exec(
      "RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)",
    );
    await q(
      "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1 AND company_id=$2",
      [AUTH_STAFF, A],
    );
    await q(
      "UPDATE company_qr_codes SET name='QR attuale',scan_count=0,last_scanned_at=NULL WHERE id=$1",
      [QR],
    );
  };
  const outcome = (promise: Promise<unknown>) =>
    promise.then(
      () => ({ code: "success" }),
      (e: unknown) => ({ code: (e as { code?: string }).code ?? "unknown" }),
    );
  it("rechecks a revoked grant after waiting for its authority row", async () => {
    await rules({ "trasversale.11.3": "allow" });
    const row = (await list()).rows[0];
    const a = await session(),
      b = await session();
    try {
      await a.query("BEGIN");
      await a.query(
        "SELECT 1 FROM staff_permissions WHERE user_id=$1 AND company_id=$2 FOR UPDATE",
        [AUTH_STAFF, A],
      );
      await begin(b);
      const pid = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const waiting = outcome(
        b.query(
          "SELECT public.authorization_qr_command($1,$2,'modifica',$3::jsonb,$4)",
          [A, QR, JSON.stringify({ name: "After revocation" }), row.version],
        ),
      );
      await blocked(pid);
      await a.query(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "trasversale.11.3": { decision: "deny", scope: "company" },
            },
          }),
          AUTH_STAFF,
          A,
        ],
      );
      await a.query("COMMIT");
      expect((await waiting).code).toBe("42501");
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT name FROM company_qr_codes WHERE id=$1", [QR]),
      ).toBe("QR attuale");
    } finally {
      await finish(a, b);
    }
  });
  it("compares the new configuration after a competing writer commits", async () => {
    await rules({ "trasversale.11.3": "allow" });
    const row = (await list()).rows[0];
    const a = await session(),
      b = await session();
    try {
      await begin(a);
      await a.query(
        "SELECT public.authorization_qr_command($1,$2,'modifica',$3::jsonb,$4)",
        [A, QR, JSON.stringify({ name: "Concurrent first" }), row.version],
      );
      await begin(b);
      const pid = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const waiting = outcome(
        b.query(
          "SELECT public.authorization_qr_command($1,$2,'modifica',$3::jsonb,$4)",
          [A, QR, JSON.stringify({ name: "Stale second" }), row.version],
        ),
      );
      await blocked(pid);
      await a.query("COMMIT");
      expect((await waiting).code).toBe("PT409");
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT name FROM company_qr_codes WHERE id=$1", [QR]),
      ).toBe("Concurrent first");
    } finally {
      await finish(a, b);
    }
  });
  it("serializes two public scans and retains both native counter updates", async () => {
    const a = await session(),
      b = await session();
    try {
      await a.query("BEGIN");
      await a.query(
        "SELECT public.authorization_resolve_public_qr('first-qr-token-123456')",
      );
      await b.query("BEGIN");
      const pid = (await b.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const waiting = b.query(
        "SELECT public.authorization_resolve_public_qr('first-qr-token-123456') AS result",
      );
      await blocked(pid);
      await a.query("COMMIT");
      expect((await waiting).rows[0].result).toMatchObject({ available: true });
      await b.query("COMMIT");
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT scan_count FROM company_qr_codes WHERE id=$1", [
          QR,
        ]),
      ).toBe(2);
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_qr_frames",
        ),
      ).toBe(0);
    } finally {
      await finish(a, b);
    }
  });
  it("does not wait for staff authority when counting a published scan",async()=>{
   await rules({"trasversale.11.1":"deny","trasversale.11.3":"deny"});
   const a=await session(),b=await session();let pending:Promise<{rows:Record<string,unknown>[]}>|undefined;
   try{
    await a.query("BEGIN");await a.query("SELECT 1 FROM profiles WHERE id=$1 FOR UPDATE",[AUTH_STAFF]);
    await begin(b);
    pending=b.query("SELECT public.authorization_resolve_public_qr('first-qr-token-123456') AS result");
    const result=await Promise.race([pending,new Promise<null>(r=>setTimeout(()=>r(null),1000))]);
    expect(result).not.toBeNull();expect(result?.rows[0].result).toMatchObject({available:true});await b.query("COMMIT");
   }finally{await a.query("ROLLBACK").catch(()=>{});await pending?.catch(()=>{});await finish(a,b);}
  });
});

describe.runIf(
  nativeRequested && process.env.EIC_AUTH_QR_SETTINGS_BROWSER === "1",
)("official QR browser", () => {
  it("uses real local RPCs for isolated settings and the published QR", () => {
    const output = execFileSync(
      process.execPath,
      [resolve("scripts/authorization/verify-qr-settings-browser.mjs")],
      { cwd: resolve("."), env: process.env, timeout: 60000, encoding: "utf8" },
    );
    console.log(output.trim());
    const result = JSON.parse(
      output
        .trim()
        .split("\n")
        .reverse()
        .find((line) => line.startsWith('{"qr_settings_browser":'))!,
    ).qr_settings_browser as { checks: number };
    expect(result.checks).toBeGreaterThanOrEqual(10);
  }, 60000);
});
