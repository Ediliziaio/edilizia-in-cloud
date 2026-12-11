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
import { authorizationEmailDependencies } from "../fixtures/authorizationEmailDependencies";
import dependencyNative from "../fixtures/authorization-email-dependencies-native.json";
import canonicalNative from "../fixtures/authorization-email-canonical-native.json";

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
    ["20290911010000", "compatibility"],
    ["20290911020000", "runtime"],
    ["20290911030000", "delegation"],
    ["20290911040000", "resource_bindings"],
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
      "supabase/migrations/20290912150000_action_permissions_email_context.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290912151000_action_permissions_email_rpc_fences.sql",
      "utf8",
    ),
  );
  await db.exec(mailbox.definition);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290912153000_action_permissions_personal_mailboxes.sql",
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
  await db.exec(readFileSync("supabase/migrations/20290912180000_action_permissions_email_boundaries.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290912181000_action_permissions_email_rpc_dependencies.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290912182000_action_permissions_email_settings_commands.sql", "utf8"));
  await db.exec(`CREATE TABLE private.email_snapshot_probe(n integer);
   ALTER FUNCTION private.authorization_build_snapshot(uuid,uuid) RENAME TO email_snapshot_original;
   CREATE FUNCTION private.authorization_build_snapshot(_user uuid,_company uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN INSERT INTO private.email_snapshot_probe VALUES(1);RETURN private.email_snapshot_original(_user,_company);END$$;
   REVOKE ALL ON FUNCTION private.authorization_build_snapshot(uuid,uuid) FROM PUBLIC,anon,authenticated;`);
}, 30_000);
afterAll(async () => {
  await db?.close();
});
describe("personal email permission overlays", () => {
  it("delegates only the bounded sender action through the real HR branch and recipient checks", run(async () => {
    const child="10000000-0000-4000-8000-000000000004";
    const rootNode="20000000-0000-4000-8000-000000000001", childNode="20000000-0000-4000-8000-000000000002";
    await query("INSERT INTO public.profiles(id,company_id) VALUES($1,$2)",[child,A]);
    await query("INSERT INTO public.user_roles VALUES($1,'company_staff')",[child]);
    await query("INSERT INTO public.staff_permissions(user_id,company_id,can_view_marketing_email) VALUES($1,$2,false)",[child,A]);
    await query("INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$3,$4,NULL,'Root','Synthetic'),($2,$3,$5,$1,'Child','Synthetic')",[rootNode,childNode,A,U,child]);
    await db.exec(`UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,
      delegation_check='private.authorization_email_sender_delegation_capacity(uuid,text)'::regprocedure,
      grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure WHERE action_id='email_caselle.4';`);
    await query("INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode) VALUES($1,$2,$2,ARRAY['email_caselle.4'],'company','branch')",[A,U]);
    await rule({"email_caselle.4":"allow"});
    const result=await value("SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)",[A,child,JSON.stringify({"email_caselle.4":{decision:"allow",scope:"company"}})]);
    expect(result).toMatchObject({changed:true});
    await db.exec("RESET ROLE");
    expect(await value("SELECT can_view_marketing_email FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[child,A])).toBe(false);
    await query("SELECT set_config('request.jwt.claim.sub',$1,true)",[child]);
    await db.exec("SET LOCAL ROLE authenticated");
    await query("SELECT public.authorization_email_preferences_save($1,$2::jsonb)",[A,JSON.stringify({sender_name:"Delegated sender",reply_to_email:"reply@example.test"})]);
    await db.exec("RESET ROLE");
    expect(await value("SELECT sender_name FROM public.company_email_preferences WHERE company_id=$1",[A])).toBe("Delegated sender");
  }));
  it("patches both exact native factory clones for all 21 dependencies and keeps their ACLs", run(async () => {
    const captures: Array<{oid: number; acl: unknown; definer: unknown}> = [];
    for (const entry of dependencyNative.entries) {
      const {rows:[publicEntry]} = await query("SELECT oid::int,pg_get_function_identity_arguments(oid) args FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1",[entry.name]);
      for (const kind of ["raw","rls"]) {
        const name = `commercial_${kind}_rpc_${publicEntry.oid}`;
        const canonical = canonicalNative.entries.find(e=>e.name===entry.name);
        let definition = (canonical?.definition ?? entry.definition).replace("vector(1536)","vector").replace(new RegExp("(FUNCTION\\s+)public[.]"+entry.name+"\\s*\\(","i"),`$1private.${name}(`);
        if (kind === "rls") definition = definition.replace(/SECURITY\s+DEFINER/i,"SECURITY INVOKER");
        await db.exec(definition);
        await db.exec(`REVOKE ALL ON FUNCTION private.${name}(${publicEntry.args}) FROM PUBLIC,anon,authenticated,service_role`);
        if (kind === "rls") await db.exec(`GRANT EXECUTE ON FUNCTION private.${name}(${publicEntry.args}) TO authenticated`);
        const {rows:[clone]} = await query("SELECT oid::int,proacl::text acl,prosecdef definer FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname=$1",[name]);
        captures.push({oid:clone.oid as number,acl:clone.acl,definer:clone.definer});
      }
    }
    const source=readFileSync("supabase/migrations/20290912181000_action_permissions_email_rpc_dependencies.sql","utf8");
    await db.exec(source.match(/DO \$native\$[\s\S]+?END \$native\$;/)![0]);
    for(const clone of captures) {
      const {rows:[after]}=await query("SELECT proacl::text acl,prosecdef definer FROM pg_proc WHERE oid=$1",[clone.oid]);
      expect(after).toEqual({acl:clone.acl,definer:clone.definer});
    }
    expect(captures).toHaveLength(42);
  }));
  it("grants only the semantic sender command without a coarse marketing permission or direct table write", run(async () => {
    await db.exec(`UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='email_caselle.4';
      ALTER POLICY native_company ON public.company_email_preferences USING(public.has_permission_for_company(auth.uid(),'can_view_marketing_email',company_id)) WITH CHECK(public.has_permission_for_company(auth.uid(),'can_view_marketing_email',company_id));
      CREATE POLICY native_sender_read ON public.company_email_preferences FOR SELECT TO authenticated USING(company_id=public.get_my_company_id());`);
    await query("UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id=$1 AND company_id=$2",[U,A]);
    await rule({"email_caselle.4":"allow"});
    await db.exec("SAVEPOINT native_sender");
    await expect(query("INSERT INTO public.company_email_preferences(company_id,sender_name) VALUES($1,'raw bypass')",[A])).rejects.toMatchObject({code:"42501"});
    await db.exec("ROLLBACK TO native_sender;RELEASE native_sender");
    await query("SELECT public.authorization_email_preferences_save($1,$2::jsonb)",[A,JSON.stringify({sender_name:"Bounded sender",reply_to_email:"reply@example.test"})]);
    expect(await value("SELECT sender_name FROM public.company_email_preferences WHERE company_id=$1",[A])).toBe("Bounded sender");
    expect(await value("SELECT can_view_marketing_email FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",[U,A])).toBe(false);
  }));
  it("bounds sender grants by tenant, read-only state, fields and domain ownership", run(async () => {
    await db.exec("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='email_caselle.4'");
    await query("INSERT INTO public.company_email_domains(id,company_id,domain) VALUES($1,$2,'foreign.example.test')",[M,B]);
    await rule({"email_caselle.4":"allow"});
    for (const [company,patch,code] of [[B,{sender_name:"foreign"},"42501"],[A,{company_id:B},"22023"],[A,{marketing_domain_id:M,reply_to_email:"reply@example.test"},"42501"]] as const) {
      await db.exec("SAVEPOINT bounded_sender");
      await expect(query("SELECT public.authorization_email_preferences_save($1,$2::jsonb)",[company,JSON.stringify(patch)])).rejects.toMatchObject({code});
      await db.exec("ROLLBACK TO bounded_sender;RELEASE bounded_sender");
    }
    await db.exec("RESET ROLE");
    await query("UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",[U,A]);
    await actor();
    await db.exec("SAVEPOINT readonly_sender");
    await expect(query("SELECT public.authorization_email_preferences_save($1,'{}')",[A])).rejects.toMatchObject({code:"42501"});
    await db.exec("ROLLBACK TO readonly_sender;RELEASE readonly_sender");
  }));
  it("makes the semantic DNS grant independent of sender management and of marketing visibility", run(async () => {
    await db.exec("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='email_caselle.5'");
    await query("UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id=$1 AND company_id=$2",[U,A]);
    await rule({"email_caselle.5":"allow"});
    await db.exec("RESET ROLE;SET LOCAL ROLE service_role");
    expect(await value("SELECT public.authorization_email_settings_check($1,$2,'email_caselle.5')",[A,U])).toBe(true);
    expect(await value("SELECT public.authorization_email_settings_check($1,$2,'email_caselle.4')",[A,U])).toBe(false);
    expect(await value("SELECT public.authorization_email_settings_check($1,$2,'email_caselle.5')",[B,U])).toBe(false);
  }));
  it("keeps existing label reading independent from the permission to edit labels", run(async () => {
    await query("INSERT INTO public.email_labels(id,company_id,user_id) VALUES($1,$2,$3)",[M,A,U]);
    await query("INSERT INTO public.email_inbox_labels(inbox_id,label_id) VALUES($1,$1)",[M]);
    await rule({"email_operativa.7":"deny"});
    expect(await value("SELECT count(*) FROM public.email_inbox_labels")).toBe(1);
    expect((await query("DELETE FROM public.email_inbox_labels RETURNING inbox_id")).rows).toHaveLength(0);
    await rule({"email_operativa.2":"deny"});
    expect(await value("SELECT count(*) FROM public.email_inbox_labels")).toBe(0);
  }));
  it("rechecks document actions from the persisted procurement outbox, keeping ordinary mail independent", run(async () => {
    await query("UPDATE public.email_outbox SET procurement_context=jsonb_build_object('tipo','rdo','id',$1::text,'documento','{}'::jsonb) WHERE id=$2",[M,O]);
    await rule({"email_documenti.2":"deny"});
    await db.exec("RESET ROLE;SET LOCAL ROLE service_role");
    expect(await value("SELECT public.authorization_email_delivery_check($1,$2)",[A,O])).toBe(false);
    await actor();
    for (const sql of ["UPDATE public.email_outbox SET status='queued' WHERE id=$1", "UPDATE public.email_outbox SET procurement_context=NULL WHERE id=$1"]) {
      await db.exec("SAVEPOINT procurement_send");
      await expect(query(sql,[O])).rejects.toMatchObject({code:"42501"});
      await db.exec("ROLLBACK TO procurement_send;RELEASE procurement_send");
    }
    await rule({"email_documenti.1":"deny", "email_documenti.2":"deny"});
    // A native personal message without a document retains its own draft route.
    expect((await query("INSERT INTO public.email_outbox(company_id,user_id,status) VALUES($1,$2,'draft') RETURNING id",[A,U])).rows).toHaveLength(1);
  }));
  it("preserves the native procurement tenant check before an email grant", run(async () => {
    await db.exec("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('email_documenti.1','email_documenti.2')");
    await query("INSERT INTO public.supplier_rfqs VALUES($1,$2)",[O,B]);
    await rule({"email_documenti.1":"allow","email_documenti.2":"allow"});
    await db.exec("SAVEPOINT procurement_native");
    await expect(query("UPDATE public.email_outbox SET procurement_context=jsonb_build_object('tipo','rdo','id',$1::text,'documento','{}'::jsonb) WHERE id=$1",[O])).rejects.toMatchObject({message:"Richiesta non accessibile"});
    await db.exec("ROLLBACK TO procurement_native;RELEASE procurement_native");
  }));
  it("retains the real native sequence state command and fences its privileged write after revocation", run(async () => {
    await db.exec("CREATE OR REPLACE FUNCTION public.is_email_staff_interno() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$");
    await query("INSERT INTO public.sequenze_esecuzioni(id,company_id,stato) VALUES($1,$2,'attiva')",[M,A]);
    await actor();
    expect(await value("SELECT stato FROM public.sequenza_esecuzione_stato($1,'in_pausa')",[M])).toBe("in_pausa");
    await rule({"email_operativa.11":"deny"});
    await db.exec("SAVEPOINT sequence_write");
    await expect(query("SELECT * FROM public.sequenza_esecuzione_stato($1,'attiva')",[M])).rejects.toMatchObject({code:"42501"});
    await db.exec("ROLLBACK TO sequence_write;RELEASE sequence_write;RESET ROLE");
    expect(await value("SELECT stato FROM public.sequenze_esecuzioni WHERE id=$1",[M])).toBe("in_pausa");
  }));
  it("blocks the actual native document/cleanup commands before their side effects", run(async () => {
    await query("INSERT INTO public.email_ddt_carico(id,company_id,stato) VALUES($1,$2,'bozza')",[M,A]);
    await rule({"email_operativa.10":"deny", "email_operativa.8":"deny"});
    for (const sql of ["SELECT public.conferma_carico_ddt($1,NULL)","SELECT public.bonifica_archivia_categoria($1::text)"]) {
      await db.exec("SAVEPOINT internal_write");
      await expect(query(sql,[M])).rejects.toMatchObject({code:"42501"});
      await db.exec("ROLLBACK TO internal_write;RELEASE internal_write");
    }
  }));
  it("keeps native document history without marketing visibility and denies only the document receipt action", run(async () => {
    await query("UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id=$1 AND company_id=$2", [U,A]);
    await actor();
    expect(await value("SELECT count(*) FROM public.documento_email_storico($1)", [M])).toBe(1);
    await rule({ "email_documenti.3": "deny" });
    expect(await value("SELECT count(*) FROM public.documento_email_storico($1)", [M])).toBe(0);
  }));
  it("retains the native billing/document gate even when the email action allows", run(async () => {
    await db.exec("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='email_documenti.3'");
    await query("UPDATE public.staff_permissions SET can_view_billing=false WHERE user_id=$1 AND company_id=$2", [U,A]);
    await rule({ "email_documenti.3": "allow" });
    await db.exec("SAVEPOINT document_gate");
    await expect(query("SELECT * FROM public.documento_email_storico($1)", [M])).rejects.toMatchObject({code:"42501"});
    await db.exec("ROLLBACK TO document_gate;RELEASE document_gate");
  }));
  it("distinguishes connecting a new OAuth address from reconnecting a personal address", run(async () => {
    await query("UPDATE public.email_oauth_connections SET provider='gmail',email_address='existing@example.test' WHERE user_id=$1",[U]);
    await rule({ "email_caselle.2": "deny" });
    await db.exec("RESET ROLE");
    expect(await value("SELECT public.authorization_email_connection_check($1,$2,'gmail',NULL)",[A,U])).toBe(true);
    expect(await value("SELECT public.authorization_email_connection_check($1,$2,'gmail','existing@example.test')",[A,U])).toBe(true);
    expect(await value("SELECT public.authorization_email_connection_check($1,$2,'gmail','new@example.test')",[A,U])).toBe(false);
    await query("UPDATE public.email_oauth_connections SET provider='gmail',email_address='other@example.test' WHERE user_id<>$1",[U]);
    expect(await value("SELECT public.authorization_email_connection_check($1,$2,'gmail','other@example.test')",[A,U])).toBe(false);
  }));
  it("blocks denied manual OAuth writes atomically while the original automatic refresh stays usable", run(async () => {
    await query("UPDATE public.email_oauth_connections SET provider='gmail',email_address='existing@example.test' WHERE user_id=$1",[U]);
    await rule({ "email_caselle.3": "deny" });
    await db.exec("RESET ROLE;SET LOCAL ROLE service_role;SAVEPOINT manual_oauth");
    await expect(query("SELECT public.authorization_email_oauth_connect($1,$2,'gmail','existing@example.test','manual-token',NULL,now(),'{}')",[A,U])).rejects.toMatchObject({code:"42501"});
    await db.exec("ROLLBACK TO manual_oauth;RELEASE manual_oauth");
    expect(await value("SELECT public.email_oauth_upsert_connection($1,$2,'gmail','existing@example.test','automatic-refresh',NULL,now(),'{}')",[A,U])).toBeTruthy();
  }));
  it("keeps the manual OAuth command and check unavailable to authenticated callers", run(async () => {
    await actor();
    expect(await value("SELECT has_function_privilege(current_user,'public.authorization_email_oauth_connect(uuid,uuid,text,text,text,text,timestamptz,text[])','execute')")).toBe(false);
    expect(await value("SELECT has_function_privilege(current_user,'public.authorization_email_connection_check(uuid,uuid,text,text)','execute')")).toBe(false);
  }));
  it("narrows sender settings, rules and extracted child writes without granting another tenant", run(async () => {
    await rule({ "email_caselle.4":"deny", "email_operativa.11":"deny", "email_operativa.10":"deny" });
    for (const [table,fields] of [["company_email_preferences","sender_name"],["email_regole","nome"],["email_documento_estratto","stato"]]) {
      await db.exec("SAVEPOINT settings_write");
      await expect(query(`INSERT INTO public.${table}(company_id,${fields}) VALUES($1,'synthetic')`,[A])).rejects.toMatchObject({code:"42501"});
      await db.exec("ROLLBACK TO settings_write;RELEASE settings_write");
    }
    await rule({ "email_caselle.4":"allow" });
    await db.exec("SAVEPOINT tenant_sender");
    await expect(query("INSERT INTO public.company_email_preferences(company_id,sender_name) VALUES($1,'foreign')",[B])).rejects.toMatchObject({code:"42501"});
    await db.exec("ROLLBACK TO tenant_sender;RELEASE tenant_sender");
  }));
  it("fences an already known signed-URL path after read revocation and preserves own native storage", run(async () => {
    const path=`${U}/synthetic/file.pdf`;
    await query("UPDATE public.email_inbox SET attachments=jsonb_build_array(jsonb_build_object('storage_path',$1::text)) WHERE id=$2",[path,M]);
    await query("INSERT INTO storage.objects(bucket_id,name) VALUES('email-attachments',$1)",[path]);
    await actor();
    expect(await value("SELECT count(*) FROM storage.objects")).toBe(1);
    await rule({"email_operativa.2":"deny"});
    expect(await value("SELECT count(*) FROM storage.objects")).toBe(0);
    await db.exec("RESET ROLE;UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id='email_operativa.2'");
    await rule({"email_operativa.2":"allow"});
    expect(await value("SELECT count(*) FROM storage.objects")).toBe(1);
    await db.exec("RESET ROLE");
    await query("INSERT INTO storage.objects(bucket_id,name) VALUES('email-attachments',$1)",[`${U}0/foreign/file.pdf`]);
    await actor();
    expect(await value("SELECT count(*) FROM storage.objects")).toBe(1);
  }));
  it("filters the real structured search independently of reading messages", run(async () => {
    await actor();
    expect(await value("SELECT count(*) FROM public.email_structured_search(NULL,NULL,NULL,NULL,50)")).toBe(1);
    await rule({"email_operativa.3":"deny"});
    expect(await value("SELECT count(*) FROM public.email_structured_search(NULL,NULL,NULL,NULL,50)")).toBe(0);
    expect(await value("SELECT count(*) FROM email_inbox WHERE id=$1",[M])).toBe(1);
  }));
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
