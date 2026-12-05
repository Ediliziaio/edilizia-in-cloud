import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
let db: PGlite;
const C = "af190000-0000-4000-a000-000000000001",
  U = "af190000-0000-4000-a000-000000000010",
  Q = "af190000-0000-4000-a000-000000000020";
const query = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []): Promise<unknown> =>
  Object.values((await query(sql, args)).rows[0])[0];
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
const resolveQr = (
  token: string | null = "public-compatibility-token",
  device: Record<string, unknown> = {},
) =>
  value("SELECT public.authorization_resolve_public_qr($1,$2,$3,$4::jsonb)", [
    token,
    "Browser",
    "https://example.test/",
    JSON.stringify(device),
  ]);
const legacyRead = () =>
  value(
    "SELECT count(*)::int FROM company_qr_codes WHERE public_token='public-compatibility-token'",
  );
const acl = () =>
  value(
    "SELECT jsonb_agg(jsonb_build_object('name',relname,'acl',relacl::text) ORDER BY relname) FROM pg_class WHERE oid IN('public.company_qr_codes'::regclass,'public.company_qr_scan_logs'::regclass)",
  );
const policies = () =>
  value(
    "SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) FROM pg_policies p WHERE schemaname='public' AND tablename IN('company_qr_codes','company_qr_scan_logs')",
  );
let beforeAcl: unknown, beforePolicies: unknown;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;
 CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 CREATE TABLE auth.users(id uuid PRIMARY KEY);
 CREATE TABLE companies(id uuid PRIMARY KEY);
 CREATE TABLE profiles(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id));
 CREATE TABLE multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz);
 INSERT INTO companies VALUES('${C}');INSERT INTO auth.users VALUES('${U}');INSERT INTO profiles VALUES('${U}','${C}');`);
  await db.exec(
    readFileSync(
      "supabase/migrations/20261229004000_company_dynamic_qr_codes.sql",
      "utf8",
    ),
  );
  await db.exec(`GRANT USAGE ON SCHEMA public,auth TO anon,authenticated;
 GRANT SELECT ON profiles,multi_company_access,company_qr_codes TO anon,authenticated;
 GRANT INSERT ON company_qr_scan_logs TO anon,authenticated;
 INSERT INTO company_qr_codes(id,company_id,name,qr_type,destination_url,public_token,created_by) VALUES('${Q}','${C}','QR pubblico','url','/received','public-compatibility-token','${U}');`);
  beforeAcl = await acl();
  beforePolicies = await policies();
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810075000_public_qr_resolver_compatibility.sql",
      "utf8",
    ),
  );
}, 60000);
afterAll(async () => {
  await db?.close();
});
describe("additive public QR compatibility bridge", () => {
  it("does not replace table permissions or row policies", async () => {
    expect(await acl()).toEqual(beforeAcl);
    expect(await policies()).toEqual(beforePolicies);
  });
  it(
    "returns only the published destination and uses the existing scan callback",
    run(async () => {
      await db.exec("SET ROLE anon");
      expect(await resolveQr()).toEqual({
        available: true,
        name: "QR pubblico",
        destination_url: "/received",
      });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT scan_count FROM company_qr_codes WHERE id=$1", [Q]),
      ).toBe(1);
      expect(
        (
          await query(
            "SELECT company_id,qr_code_id,scan_status,user_id FROM company_qr_scan_logs",
          )
        ).rows,
      ).toEqual([
        { company_id: C, qr_code_id: Q, scan_status: "opened", user_id: null },
      ]);
    }),
  );
  it.each(["private", "inactive", "expired", "unsafe"])(
    "does not expose or count a %s destination",
    (kind) =>
      run(async () => {
        const patch: Record<string, string> = {
          private: "access_level='private'",
          inactive: "status='inactive'",
          expired: "expires_at=now()-interval '1 minute'",
          unsafe: "destination_url='javascript:alert(1)'",
        };
        await db.exec(
          `UPDATE company_qr_codes SET ${patch[kind]} WHERE id='${Q}'`,
        );
        await db.exec("SET ROLE anon");
        expect(await resolveQr()).toEqual({ available: false });
        await db.exec("RESET ROLE");
        expect(
          await value("SELECT count(*)::int FROM company_qr_scan_logs"),
        ).toBe(0);
      })(),
  );
  it.each([null, "", "unknown-token", "x".repeat(513)])(
    "keeps unavailable token responses indistinguishable",
    (token) =>
      run(async () => {
        await db.exec("SET ROLE anon");
        expect(await resolveQr(token)).toEqual({ available: false });
        await db.exec("RESET ROLE");
        expect(
          await value("SELECT count(*)::int FROM company_qr_scan_logs"),
        ).toBe(0);
      })(),
  );
  it(
    "preserves the legacy anonymous reader and logging during the client transition",
    run(async () => {
      await db.exec("SET ROLE anon");
      expect(await legacyRead()).toBe(1);
      await query(
        "INSERT INTO company_qr_scan_logs(company_id,qr_code_id,scan_status) VALUES($1,$2,$3)",
        [C, Q, "opened"],
      );
      expect(await resolveQr()).toMatchObject({ available: true });
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT scan_count FROM company_qr_codes WHERE id=$1", [Q]),
      ).toBe(2);
    }),
  );
  it(
    "does not let client metadata select a different tenant, record or scan status",
    run(async () => {
      await db.exec("SET ROLE anon");
      await resolveQr(undefined, {
        company_id: "forged",
        qr_code_id: "forged",
        scan_status: "private_denied",
        language: "it",
        platform: "local",
        extra: "ignored",
      });
      await db.exec("RESET ROLE");
      expect(
        (
          await query(
            "SELECT company_id,qr_code_id,scan_status,device_info FROM company_qr_scan_logs",
          )
        ).rows,
      ).toEqual([
        {
          company_id: C,
          qr_code_id: Q,
          scan_status: "opened",
          device_info: { language: "it", platform: "local" },
        },
      ]);
    }),
  );
  it(
    "is usable in a signed-in session without changing its account",
    run(async () => {
      await query("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
      await db.exec("SET ROLE authenticated");
      expect(await resolveQr()).toMatchObject({ available: true });
      await db.exec("RESET ROLE");
      expect((await query("SELECT * FROM profiles")).rows).toEqual([
        { id: U, company_id: C },
      ]);
    }),
  );
});
