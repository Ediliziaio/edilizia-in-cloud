import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { authorizationEmailDatabase } from "./authorizationEmailDatabase";
import native from "./authorization-marketing-email-native.json";
import rpcNative from "./authorization-marketing-email-rpc-native.json";
import { AUTH_COMPANY_A as A, AUTH_STAFF as U } from "./authorizationDatabase";
export const MARKETING_CAMPAIGN = "ee910000-0000-4000-8000-000000000001";
const quoted = (s: string) => '"' + s.replaceAll('"', '""') + '"';
/** Native table columns/policies and captured RPC bodies. Commercial-fence,
 * contact/module helpers and factory dispatch selection are controlled source
 * dependencies; full canonical replay separately verifies their real chain. */
export async function authorizationMarketingEmailDatabase(
  options: {
    database?: PGlite;
    historicalSources?: boolean;
    beforeMarketing?: (db: PGlite) => Promise<void>;
  } = {},
) {
  const db = await authorizationEmailDatabase(options.database);
  await db.exec(
    `CREATE OR REPLACE FUNCTION private.commercial_resource_fence(c uuid,k text,i uuid,a text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.marketing.source_denied',true),'off')<>'on'$$;
 CREATE OR REPLACE FUNCTION public.utente_bloccato()RETURNS boolean LANGUAGE sql STABLE AS $$SELECT NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid()AND NOT is_blocked)$$;
 CREATE OR REPLACE FUNCTION public.assert_company_access(c uuid)RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER AS $$BEGIN IF c IS DISTINCT FROM public.get_effective_company_id()THEN RAISE EXCEPTION 'Source tenant denied' USING ERRCODE='42501';END IF;END$$;
 CREATE OR REPLACE FUNCTION public.aziende_amministrate()RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(array_agg(p.company_id),'{}'::uuid[]) FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=auth.uid()AND r.role::text IN('super_admin','company_admin')$$;
 CREATE TABLE IF NOT EXISTS public.marketing_contacts(id uuid PRIMARY KEY,email text,first_name text,last_name text,company_id uuid);
 ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS email text,ADD COLUMN IF NOT EXISTS first_name text,ADD COLUMN IF NOT EXISTS last_name text;
 ALTER TABLE public.marketing_contacts ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.marketing_contacts TO authenticated;
 CREATE POLICY marketing_contact_source ON public.marketing_contacts FOR SELECT TO authenticated USING(company_id=public.get_effective_company_id());`,
  );
  for (
    const t of [
      "email_campaigns",
      "email_templates",
      "email_folders",
      "email_logs",
      "email_suppressions",
    ]
  ) {
    await db.exec(
      `CREATE TABLE IF NOT EXISTS public.${t}(id uuid DEFAULT gen_random_uuid());`,
    );
    for (const c of native.columns.filter((c) => c.table === t)) {
      const type = c.type === "ARRAY" ? "text[]" : c.type;
      if (
        !/^(uuid|text|jsonb|boolean|integer|numeric|timestamp with time zone|text\[\])$/
          .test(type)
      ) throw new Error("Uncaptured column type");
      await db.exec(
        `ALTER TABLE public.${t} ADD COLUMN IF NOT EXISTS ${
          quoted(c.name)
        } ${type}`,
      );
    }
    await db.exec(
      `ALTER TABLE public.${t} ALTER COLUMN id SET DEFAULT gen_random_uuid();ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${t} TO authenticated;`,
    );
    const policies = (await db.query<{ name: string }>(
      "SELECT policyname AS name FROM pg_policies WHERE schemaname='public'AND tablename=$1",
      [t],
    )).rows;
    for (const p of policies) {
      if (!p.name.startsWith("authorization_")) {
        await db.exec(`DROP POLICY ${quoted(p.name)} ON public.${t}`);
      }
    }
    for (const p of native.policies.filter((p) => p.table === t)) {
      await db.exec(
        `CREATE POLICY ${
          quoted(p.name)
        }ON public.${t} AS ${p.permissive} FOR ${p.command} TO ${
          p.roles.map((r) => r === "public" ? "PUBLIC" : quoted(r)).join(",")
        }${p.qual ? " USING(" + p.qual + ")" : ""}${
          p.check ? " WITH CHECK(" + p.check + ")" : ""
        }`,
      );
    }
  }
  for (
    const entry of rpcNative.functions.filter((f) => f.schema === "public")
  ) {
    await db.exec(entry.definition);
    const oid = (await db.query<{ oid: string }>(
      "SELECT oid::text FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1",
      [entry.name],
    )).rows[0].oid;
    const old = entry.definition.match(/commercial_(?:raw|rls)_rpc_(\d+)/)![1];
    for (
      const core of rpcNative.functions.filter((f) =>
        f.name === "commercial_raw_rpc_" + old ||
        f.name === "commercial_rls_rpc_" + old
      )
    ) {
      await db.exec(
        core.definition.replaceAll(core.name, core.name.replace(old, oid)),
      );
    }
  }
  if (options.historicalSources) {
    const functionSql = (file: string, name: string) => {
      const text = readFileSync("supabase/migrations/" + file, "utf8");
      const match = text.match(
        new RegExp(
          "CREATE OR REPLACE FUNCTION public\\." + name +
            "\\([\\s\\S]*?AS \\$\\$[\\s\\S]*?\\$\\$;",
        ),
      );
      if (!match) {
        throw new Error("Historical function source unavailable: " + name);
      }
      return match[0];
    };
    await db.exec(
      functionSql(
        "20260308113822_cdebf2db-ed58-48d9-a03a-150ce3fde050.sql",
        "get_email_stats_by_campaign",
      ),
    );
    await db.exec(
      readFileSync(
        "supabase/migrations/20271210000004_email_stats_opened_clicked_fix.sql",
        "utf8",
      ),
    );
    await db.exec(
      functionSql(
        "20270803000000_email_campaign_recipients_rpc.sql",
        "get_email_campaign_recipients",
      ),
    );
    // Execute the real dynamic historical conversion, rather than a fixture
    // approximation or whitespace-normalized prosrc.
    await db.exec(
      readFileSync(
        "supabase/migrations/20271215000003_security_guard_cross_tenant_rpc_sql.sql",
        "utf8",
      ),
    );
    const summary = readFileSync(
      "supabase/migrations/20280924213000_email_campagne_pianificate_e_statistiche.sql",
      "utf8",
    ).match(
      /CREATE OR REPLACE FUNCTION public\.get_email_stats_summary\([\s\S]*?\$function\$;/,
    )![0];
    await db.exec(summary);
    const expected: Record<string, string> = {
      get_email_stats_summary: "2437c37d88c2a0ac76ba308d3aeea0f1",
      get_email_stats_by_campaign: "a00b3a513a4d419622ac756e5d97243a",
      get_email_stats_by_date: "56137e874550c63999e268a9f669d53f",
      get_email_campaign_recipients: "379ecc65d94de3d92452d8b8f93a4f49",
    };
    for (
      const entry of rpcNative.functions.filter((f) => f.schema === "public")
    ) {
      const source =
        (await db.query<{ oid: string; body: string; hash: string }>(
          "SELECT oid::text,prosrc AS body,md5(prosrc)AS hash FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=$1",
          [entry.name],
        )).rows[0];
      if (source.hash !== expected[entry.name]) {
        throw new Error(
          "Historical source fingerprint mismatch: " + entry.name + " " +
            source.hash,
        );
      }
      const cores = (await db.query<{ body: string; definition: string }>(
        "SELECT prosrc AS body,pg_get_functiondef(oid)AS definition FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname=ANY($1)",
        [[
          "commercial_raw_rpc_" + source.oid,
          "commercial_rls_rpc_" + source.oid,
        ]],
      )).rows;
      if (cores.length !== 2) {
        throw new Error("Missing controlled factory routes");
      }
      for (const core of cores) {
        await db.exec(core.definition.replace(core.body, source.body));
      }
      await db.exec(entry.definition);
    }
  }
  await db.exec(
    `UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure WHERE action_id IN('can_view_marketing_email.1','can_view_marketing_email.2','can_view_marketing_email.3','can_view_marketing_email.4');
 INSERT INTO public.email_campaigns(id,company_id,name,subject,status,type,created_by,created_at)VALUES('${MARKETING_CAMPAIGN}','${A}','Real native campaign','Subject','draft','broadcast','${U}',now());
 INSERT INTO public.email_logs(id,company_id,campaign_id,status,event_timestamp,opened_at)VALUES(gen_random_uuid(),'${A}','${MARKETING_CAMPAIGN}','delivered',now(),now());
 UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id='${U}';`,
  );
  await db.exec(`ALTER TABLE public.email_campaigns ADD PRIMARY KEY(id);
 ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS unsubscribed boolean DEFAULT false,ADD COLUMN IF NOT EXISTS optout_email boolean DEFAULT false,ADD COLUMN IF NOT EXISTS tags text[]DEFAULT '{}',ADD COLUMN IF NOT EXISTS source text,ADD COLUMN IF NOT EXISTS contact_type text;
 CREATE TABLE IF NOT EXISTS public.commercial_resource_policies(company_id uuid,resource_type text,resource_id uuid);
 CREATE OR REPLACE FUNCTION private.commercial_decision(a uuid,c uuid,k text,i uuid,o text)RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT jsonb_build_object('allowed',coalesce(current_setting('test.marketing.source_denied',true),'off')<>'on')$$;
 CREATE OR REPLACE FUNCTION private.commercial_ancestor_allowed(a uuid,c uuid,r jsonb,o text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.marketing.contact_denied',true),'off')<>'on'$$;
`);
  if (options.beforeMarketing) await options.beforeMarketing(db);
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810189100_action_permissions_marketing_email_context.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810189200_action_permissions_marketing_email_commands.sql",
      "utf8",
    ),
  );
  await db.exec(
    `UPDATE private.authorization_actions SET delegable=true,delegation_check=('private.authorization_marketing_email_'||right(action_id,1)||'_capacity(uuid,text)')::regprocedure WHERE action_id IN('can_view_marketing_email.1','can_view_marketing_email.2','can_view_marketing_email.3','can_view_marketing_email.4');`,
  );
  return db;
}
