import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import native from "../fixtures/authorization-email-native.json";
import mailbox from "../fixtures/authorization-personal-mailbox-native.json";

let db: PGlite;
const M = "ef500000-0000-4000-8000-000000000001",
  O = "ef500000-0000-4000-8000-000000000002";
const query = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []) =>
  Object.values((await query(sql, args)).rows[0])[0];
const actor = async () => {
  await db.exec("RESET ROLE");
  await query("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const rule = async (actions: Record<string, string>) => {
  await db.exec("RESET ROLE");
  await query(
    "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
    [
      JSON.stringify({
        version: 1,
        actions: Object.fromEntries(
          Object.entries(actions).map(([id, decision]) => [
            id,
            { decision, scope: "company" },
          ]),
        ),
      }),
      U,
      A,
    ],
  );
  await actor();
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  for (const [v, n] of [
    ["20290809010000", "compatibility"],
    ["20290809020000", "runtime"],
    ["20290809030000", "delegation"],
    ["20290809040000", "resource_bindings"],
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
      "supabase/migrations/20290810150000_action_permissions_email_context.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810151000_action_permissions_email_rpc_fences.sql",
      "utf8",
    ),
  );
  await db.exec(mailbox.definition);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810153000_action_permissions_personal_mailboxes.sql",
      "utf8",
    ),
  );
  await db.exec(`CREATE TABLE private.email_snapshot_probe(n integer);
   ALTER FUNCTION private.authorization_build_snapshot(uuid,uuid) RENAME TO email_snapshot_original;
   CREATE FUNCTION private.authorization_build_snapshot(_user uuid,_company uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN INSERT INTO private.email_snapshot_probe VALUES(1);RETURN private.email_snapshot_original(_user,_company);END$$;
   REVOKE ALL ON FUNCTION private.authorization_build_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;`);
}, 30_000);
afterAll(async () => {
  await db?.close();
});
describe("personal email permission overlays", () => {
  it(
    "retains native IMAP reconnection when only creating another mailbox is denied",
    run(async () => {
      await db.exec(
        "UPDATE email_oauth_connections SET provider='imap',email_address='existing@example.test' WHERE user_id='" +
          U +
          "'",
      );
      const saved = await value(
        "SELECT id FROM email_oauth_connections WHERE user_id=$1",
        [U],
      );
      await rule({ "email_caselle.2": "deny" });
      expect(
        await value(
          "SELECT public.email_imap_upsert_connection('existing@example.test','imap.example.test',993,true,'existing@example.test','smtp.example.test',465,true,NULL,'custom',NULL,$1)",
          [A],
        ),
      ).toBe(saved);
      expect(
        await value(
          "SELECT imap_host FROM email_oauth_connections WHERE id=$1",
          [saved],
        ),
      ).toBe("imap.example.test");
    }),
  );
  it(
    "rejects denied IMAP creation in the real native command before encryption or insertion",
    run(async () => {
      await rule({ "email_caselle.2": "deny" });
      await db.exec("SAVEPOINT connect");
      await expect(
        query(
          "SELECT public.email_imap_upsert_connection('new@example.test','imap.example.test',993,true,'new@example.test','smtp.example.test',465,true,'synthetic','custom',NULL,$1)",
          [A],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO connect;RELEASE connect");
    }),
  );
  it(
    "checks reconnection independently, including an existing address without an explicit row id",
    run(async () => {
      await db.exec(
        "UPDATE email_oauth_connections SET provider='imap',email_address='existing@example.test' WHERE user_id='" +
          U +
          "'",
      );
      await rule({ "email_caselle.3": "deny" });
      await db.exec("SAVEPOINT reconnect");
      await expect(
        query(
          "SELECT public.email_imap_upsert_connection('existing@example.test','imap.example.test',993,true,'existing@example.test','smtp.example.test',465,true,NULL,'custom',NULL,$1)",
          [A],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO reconnect;RELEASE reconnect");
    }),
  );
  it(
    "preserves native mailbox ownership and commercial source isolation with zero inherited snapshots",
    run(async () => {
      await actor();
      expect((await query("SELECT id FROM email_inbox")).rows).toEqual([
        { id: M },
      ]);
      expect(
        await value("SELECT public.authorization_email_read_context()"),
      ).toEqual({});
      await db.exec("RESET ROLE");
      expect(
        await value("SELECT count(*)::int FROM private.email_snapshot_probe"),
      ).toBe(0);
    }),
  );
  it.each(["email_operativa.1", "email_operativa.2"])(
    "enforces %s on raw REST reads and drafts",
    (id) =>
      run(async () => {
        await rule({ [id]: "deny" });
        expect((await query("SELECT id FROM email_inbox")).rows).toEqual([]);
        expect((await query("SELECT id FROM email_outbox")).rows).toEqual([]);
      })(),
  );
  it(
    "does not give a positive mailbox rule another employee's mail",
    run(async () => {
      await query(
        "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('email_operativa.1','email_operativa.2')",
      );
      await rule({
        "email_operativa.1": "allow",
        "email_operativa.2": "allow",
      });
      expect((await query("SELECT id FROM email_inbox")).rows).toEqual([
        { id: M },
      ]);
    }),
  );
  it(
    "keeps personal drafts available in read-only mode while protecting company configuration",
    run(async () => {
      await query(
        "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('email_operativa.4','email_caselle.5')",
      );
      await query(
        "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await rule({ "email_operativa.4": "allow", "email_caselle.5": "allow" });
      const context = (await value(
        "SELECT public.authorization_email_read_context()",
      )) as Record<string, Record<string, { allowed: boolean }>>;
      expect(context[A]["email_operativa.4"].allowed).toBe(true);
      expect(context[A]["email_caselle.5"].allowed).toBe(false);
    }),
  );
  it(
    "rejects saved-draft denial before insertion",
    run(async () => {
      await rule({ "email_operativa.4": "deny" });
      await db.exec("SAVEPOINT draft");
      await expect(
        query("INSERT INTO email_outbox(company_id,user_id) VALUES($1,$2)", [
          A,
          U,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO draft;RELEASE draft");
    }),
  );
  it(
    "preserves a draft while refusing queueing or deleting it independently",
    run(async () => {
      await rule({ "email_operativa.5": "deny", "email_operativa.8": "deny" });
      expect((await query("SELECT id FROM email_outbox")).rows).toEqual([
        { id: O },
      ]);
      await db.exec("SAVEPOINT queue");
      await expect(
        query("UPDATE email_outbox SET status='queued' WHERE id=$1", [O]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO queue;RELEASE queue");
      expect(
        (await query("DELETE FROM email_outbox WHERE id=$1 RETURNING id", [O]))
          .rows,
      ).toEqual([]);
    }),
  );
  it(
    "refuses a reply independently of composing a new draft",
    run(async () => {
      await rule({ "email_operativa.6": "deny" });
      await query(
        "UPDATE email_outbox SET subject='New message draft' WHERE id=$1",
        [O],
      );
      await db.exec("SAVEPOINT reply");
      await expect(
        query("UPDATE email_outbox SET in_reply_to_id=$1 WHERE id=$2", [M, O]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO reply;RELEASE reply");
      expect(
        await value("SELECT in_reply_to_id FROM email_outbox WHERE id=$1", [O]),
      ).toBeNull();
    }),
  );
  it(
    "service delivery rechecks the initiating actor and cannot be called by an authenticated client",
    run(async () => {
      await rule({ "email_operativa.5": "deny" });
      await db.exec("SAVEPOINT service_api");
      await expect(
        query("SELECT public.authorization_email_delivery_check($1,$2)", [
          A,
          O,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec(
        "ROLLBACK TO service_api;RELEASE service_api;RESET ROLE;SET LOCAL ROLE service_role",
      );
      expect(
        await value("SELECT public.authorization_email_delivery_check($1,$2)", [
          A,
          O,
        ]),
      ).toBe(false);
      expect(
        await value("SELECT public.authorization_email_delivery_check($1,$2)", [
          B,
          O,
        ]),
      ).toBe(false);
    }),
  );
  it(
    "keeps mailbox consultation distinct from connecting or disconnecting",
    run(async () => {
      await rule({ "email_caselle.3": "deny" });
      expect(
        (await query("SELECT id FROM email_oauth_connections")).rows,
      ).toHaveLength(1);
      expect(
        (await query("DELETE FROM email_oauth_connections RETURNING id")).rows,
      ).toEqual([]);
    }),
  );
  it.each([false, true])(
    "filters native reader branches and counters after denial, restricted=%s",
    (restricted) =>
      run(async () => {
        await query("SELECT set_config('test.email.restricted',$1,true)", [
          restricted ? "on" : "off",
        ]);
        await actor();
        expect(
          (await query("SELECT * FROM public.email_list_threads()")).rows,
        ).toHaveLength(1);
        await rule({ "email_operativa.2": "deny" });
        expect(
          (await query("SELECT * FROM public.email_list_threads()")).rows,
        ).toEqual([]);
        expect(
          (await query("SELECT * FROM public.email_folder_counts(NULL)")).rows,
        ).toEqual([]);
      })(),
  );
  it(
    "preserves native reading while independently denying searching and flag changes",
    run(async () => {
      await rule({ "email_operativa.3": "deny", "email_operativa.7": "deny" });
      expect(
        (await query("SELECT * FROM public.email_list_threads()")).rows,
      ).toHaveLength(1);
      expect(
        (
          await query(
            "SELECT * FROM public.email_list_threads(p_search_text=>'Native')",
          )
        ).rows,
      ).toEqual([]);
      await db.exec("SAVEPOINT flag");
      await expect(
        query("SELECT public.email_inbox_toggle_flag($1,'starred',true)", [M]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO flag;RELEASE flag");
      await db.exec("SAVEPOINT read_flag");
      await expect(
        query("SELECT public.email_mark_thread_read($1)", [M]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO read_flag;RELEASE read_flag");
    }),
  );
  it(
    "keeps archiving distinct from marking read, including direct table writes",
    run(async () => {
      await rule({ "email_operativa.8": "deny" });
      await query("SELECT public.email_inbox_toggle_flag($1,'starred',true)", [
        M,
      ]);
      expect(
        await value("SELECT is_starred FROM email_inbox WHERE id=$1", [M]),
      ).toBe(true);
      await db.exec("SAVEPOINT archive");
      await expect(
        query("UPDATE email_inbox SET is_archived=true WHERE id=$1", [M]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO archive;RELEASE archive");
      expect(
        (await query("DELETE FROM email_inbox WHERE id=$1 RETURNING id", [M]))
          .rows,
      ).toEqual([]);
    }),
  );
});
