import { expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "./authorizationDatabase";
import { authorizationLocationsFixture } from "./authorizationLocations";
import native from "./authorization-email-native.json";
import mailbox from "./authorization-personal-mailbox-native.json";
import { authorizationEmailDependencies } from "./authorizationEmailDependencies";
import canonicalNative from "./authorization-email-canonical-native.json";


export const EMAIL_TEST_MESSAGE = "ef500000-0000-4000-8000-000000000001";
export const EMAIL_TEST_OUTBOX = "ef500000-0000-4000-8000-000000000002";
const M=EMAIL_TEST_MESSAGE,O=EMAIL_TEST_OUTBOX;

/** Full email boundary with captured native policy/command bodies and only explicit local dependencies. */
export async function authorizationEmailDatabase(database?: PGlite) {
  const db = database ?? new PGlite();
  const query = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
  const value = async (sql: string, args: unknown[] = []) => Object.values((await query(sql, args)).rows[0])[0];
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  for (const [v, n] of [
    ["20290901010000", "compatibility"],
    ["20290901020000", "runtime"],
    ["20290901030000", "delegation"],
    ["20290901040000", "resource_bindings"],
  ])
    await db.exec(
      readFileSync(
        `supabase/migrations/${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  await db.exec(`
   CREATE TYPE public.app_role AS ENUM('super_admin','company_admin','company_staff','customer');
   ALTER TABLE public.user_roles ALTER COLUMN role TYPE public.app_role USING role::public.app_role;
   CREATE FUNCTION public.has_role(u uuid,r public.app_role) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role::text=r::text)$$;
   CREATE FUNCTION public.get_user_company_id(u uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT company_id FROM public.profiles WHERE id=u$$;
   CREATE FUNCTION public.user_can_access_company(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND company_id=c AND NOT is_blocked)$$;
   CREATE FUNCTION public.has_permission(u uuid,k text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(u,k,public.get_my_company_id())$$;
   CREATE FUNCTION public.aziende_con_permesso(k text) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(array_agg(company_id),'{}') FROM public.staff_permissions WHERE user_id=auth.uid() AND public.has_permission_for_company(auth.uid(),k,company_id)$$;
   CREATE FUNCTION public.utente_sola_lettura(c uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((SELECT sola_lettura FROM public.staff_permissions WHERE user_id=auth.uid() AND company_id=c),false)$$;
   CREATE FUNCTION public.is_email_staff_interno() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
   CREATE FUNCTION public.commercial_is_admin(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.e_amministratore_di(c)$$;
   CREATE FUNCTION public.commercial_row_access(c uuid,r jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE AS $$SELECT NOT coalesce((r->>'source_denied')::boolean,false)$$;
   CREATE FUNCTION public.commercial_ancestor_access(c uuid,r jsonb,a text DEFAULT 'view') RETURNS boolean LANGUAGE sql STABLE AS $$SELECT NOT coalesce((r->>'source_denied')::boolean,false)$$;
   GRANT USAGE ON SCHEMA private TO authenticated;
   GRANT SELECT ON public.profiles,public.user_roles,public.multi_company_access TO authenticated;
   ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
   CREATE POLICY email_fixture_profile ON public.profiles FOR SELECT TO authenticated USING(id=auth.uid());
   ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
   CREATE POLICY email_fixture_role ON public.user_roles FOR SELECT TO authenticated USING(user_id=auth.uid());
   ALTER TABLE public.multi_company_access ENABLE ROW LEVEL SECURITY;
   CREATE POLICY email_fixture_membership ON public.multi_company_access FOR SELECT TO authenticated USING(user_id=auth.uid());
   CREATE TABLE public.email_inbox(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,user_id uuid,source_denied boolean DEFAULT false,commercial_unresolved boolean DEFAULT false);
   CREATE TABLE public.email_threads(LIKE public.email_inbox INCLUDING ALL);
   CREATE TABLE public.email_labels(LIKE public.email_inbox INCLUDING ALL);
   CREATE TABLE public.email_folders(LIKE public.email_inbox INCLUDING ALL);
   CREATE TABLE public.email_oauth_connections(LIKE public.email_inbox INCLUDING ALL);
   CREATE TABLE public.email_outbox(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,user_id uuid,status text DEFAULT 'draft',in_reply_to_id uuid,source_denied boolean DEFAULT false);
   INSERT INTO public.email_inbox(id,company_id,user_id) VALUES('${M}','${A}','${U}'),(gen_random_uuid(),'${A}','10000000-0000-4000-8000-000000000006'),(gen_random_uuid(),'${B}','10000000-0000-4000-8000-000000000006');
   INSERT INTO public.email_outbox(id,company_id,user_id) VALUES('${O}','${A}','${U}');
   INSERT INTO public.email_inbox(company_id,user_id,source_denied) VALUES('${A}','${U}',true);
   INSERT INTO public.email_oauth_connections(company_id,user_id) VALUES('${A}','${U}'),('${A}','10000000-0000-4000-8000-000000000006');
   UPDATE public.staff_permissions SET can_view_marketing_email=true WHERE user_id='${U}' AND company_id='${A}';
  `);
  const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
  for (const table of [
    "email_inbox",
    "email_outbox",
    "email_threads",
    "email_labels",
    "email_folders",
    "email_oauth_connections",
  ]) {
    await db.exec(
      `ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${table} TO authenticated;`,
    );
    for (const p of native.policies.filter((p) => p.table === table))
      await db.exec(
        `CREATE POLICY ${quote(p.name)} ON public.${table} AS ${p.permissive} FOR ${p.command} TO ${p.roles.map((r) => (r === "public" ? "PUBLIC" : quote(r))).join(",")}${p.qual ? " USING(" + p.qual + ")" : ""}${p.check ? " WITH CHECK(" + p.check + ")" : ""}`,
      );
  }
  // Native reader/flag bodies and captured policy text. The surrounding
  // identity/source helpers and dispatcher route are controlled dependencies;
  // canonical replay separately verifies the real factory and source guards.
  const types = new Set([
    "uuid",
    "text",
    "timestamp with time zone",
    "jsonb",
    "boolean",
    "integer",
    "bigint",
    "numeric",
    "bytea",
  ]);
  for (const column of mailbox.columns) {
    expect(column.name).toMatch(/^[a-z_]+$/);
    const type = column.type === "ARRAY" ? "text[]" : column.type;
    expect(types.has(type) || type === "text[]").toBe(true);
    await db.exec(
      `ALTER TABLE public.email_oauth_connections ADD COLUMN IF NOT EXISTS "${column.name}" ${type}`,
    );
  }
  for (const column of native.columns) {
    expect(column.table).toMatch(/^email_(inbox|outbox|threads)$/);
    expect(column.name).toMatch(/^[a-z_]+$/);
    // Enum/vector columns are not consulted by these reader bodies.
    const type =
      column.type === "ARRAY"
        ? "text[]"
        : column.type === "USER-DEFINED"
          ? "text"
          : column.type;
    expect(types.has(type) || type === "text[]").toBe(true);
    await db.exec(
      `ALTER TABLE public.${column.table} ADD COLUMN IF NOT EXISTS "${column.name}" ${type}`,
    );
  }
  await db.exec(`CREATE FUNCTION private.commercial_rpc_restricted(uuid DEFAULT NULL,uuid[] DEFAULT '{}') RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.email.restricted',true),'off')='on'$$;
   UPDATE public.email_inbox SET subject='Native message',raw_text='Private original',received_at='2026-01-01',mailbox_folder='inbox',is_read=false,is_starred=false;
   INSERT INTO public.email_threads(id,company_id,user_id) VALUES('${M}','${A}','${U}');
   UPDATE public.email_inbox SET thread_id='${M}' WHERE id='${M}';`);
  for (const entry of native.entries) {
    await db.exec(entry.definition);
    const oid = (await value("SELECT to_regprocedure($1)::oid::text", [
      "public." + entry.signature,
    ])) as string;
    let wrapper = entry.definition;
    for (const core of native.readers.filter(
      (core) => core.signature === entry.signature,
    )) {
      const oldOid = core.proname.match(/[0-9]+$/)![0];
      wrapper = wrapper
        .replaceAll("commercial_rls_rpc_" + oldOid, "commercial_rls_rpc_" + oid)
        .replaceAll(
          "commercial_guard_rpc_" + oldOid,
          "commercial_guard_rpc_" + oid,
        );
      const kind = core.definer ? "raw" : "rls";
      await db.exec(
        core.definition.replaceAll(
          core.proname,
          `commercial_${kind}_rpc_${oid}`,
        ),
      );
      const args = entry.signature.slice(entry.signature.indexOf("("));
      await db.exec(
        `REVOKE ALL ON FUNCTION private.commercial_${kind}_rpc_${oid}${args} FROM PUBLIC,anon,authenticated,service_role`,
      );
      if (!core.definer)
        await db.exec(
          `GRANT EXECUTE ON FUNCTION private.commercial_${kind}_rpc_${oid}${args} TO authenticated`,
        );
      else {
        // The real native legacy guard is tested in the canonical chain. This
        // local controlled guard retains the unmodified owned-row reader body.
        const count = entry.signature
          .slice(entry.signature.indexOf("(") + 1, -1)
          .split(",").length;
        const args = Array.from(
          { length: count },
          (_, index) => `$${index + 1}`,
        ).join(",");
        const call = `private.commercial_raw_rpc_${oid}(${args})`;
        const body =
          entry.signature.startsWith("email_list_threads") ||
          entry.signature.startsWith("email_folder_counts")
            ? `BEGIN RETURN QUERY SELECT * FROM ${call};RETURN;END;`
            : `BEGIN RETURN ${call};END;`;
        await db.exec(
          core.definition
            .replace(
              `FUNCTION private.${core.proname}(`,
              `FUNCTION public.commercial_guard_rpc_${oid}(`,
            )
            .replace("LANGUAGE sql", "LANGUAGE plpgsql")
            .replace(core.prosrc, body),
        );
      }
    }
    await db.exec(wrapper);
  }
  await db.exec(
    readFileSync(
      "supabase/migrations/20290902150000_action_permissions_email_context.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290902151000_action_permissions_email_rpc_fences.sql",
      "utf8",
    ),
  );
  await db.exec(mailbox.definition);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290902153000_action_permissions_personal_mailboxes.sql",
      "utf8",
    ),
  );
  await db.exec(authorizationEmailDependencies(A, U, M));
  await db.exec(readFileSync("src/test/fixtures/authorization-email-historical-patches.sql","utf8"));
  for(const entry of canonicalNative.entries) {
    expect(await value("SELECT md5(prosrc) FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1",[entry.name])).toBe(entry.hash);
  }
  for (const table of [
    "company_email_preferences", "company_email_domains", "email_regole", "mittenti_noti", "sequenze", "sequenze_esecuzioni", "sequenze_invii",
    "email_documento_estratto", "email_ddt_carico", "email_scadenza_bozza", "email_opportunita_bozza",
    "email_evento_bozza", "email_collegamenti", "email_delivery_log", "email_logs", "deliverability_metriche",
  ]) {
    await db.exec(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
      GRANT SELECT,INSERT,UPDATE,DELETE ON public.${table} TO authenticated;
      CREATE POLICY native_company ON public.${table} FOR ALL TO authenticated
      USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());`);
  }
  await db.exec(`ALTER TABLE public.email_attachments ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.email_inbox_labels ENABLE ROW LEVEL SECURITY;
    GRANT SELECT,INSERT,UPDATE,DELETE ON public.email_attachments,public.email_inbox_labels TO authenticated;
    CREATE POLICY native_attachment ON public.email_attachments FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
    CREATE POLICY native_label ON public.email_inbox_labels FOR ALL TO authenticated USING(true) WITH CHECK(true);`);
  await db.exec(readFileSync("supabase/migrations/20290902180000_action_permissions_email_boundaries.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290902181000_action_permissions_email_rpc_dependencies.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290902182000_action_permissions_email_settings_commands.sql", "utf8"));
  await db.exec(`CREATE TABLE private.email_snapshot_probe(n integer);
   ALTER FUNCTION private.authorization_build_snapshot(uuid,uuid) RENAME TO email_snapshot_original;
   CREATE FUNCTION private.authorization_build_snapshot(_user uuid,_company uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN INSERT INTO private.email_snapshot_probe VALUES(1);RETURN private.email_snapshot_original(_user,_company);END$$;
   REVOKE ALL ON FUNCTION private.authorization_build_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;`);

  return db;
}
