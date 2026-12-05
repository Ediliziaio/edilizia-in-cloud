import { readFileSync } from "node:fs";
import { authorizationEmailDatabase } from "./authorizationEmailDatabase";
import native from "./authorization-marketing-email-native.json";
import rpcNative from "./authorization-marketing-email-rpc-native.json";
import { AUTH_COMPANY_A as A, AUTH_STAFF as U } from "./authorizationDatabase";
export const MARKETING_CAMPAIGN = "ee910000-0000-4000-8000-000000000001";
const quoted = (s: string) => '"' + s.replaceAll('"', '""') + '"';
/** Native table columns/policies and captured RPC bodies. Commercial-fence,
 * contact/module helpers and factory dispatch selection are controlled source
 * dependencies; full canonical replay separately verifies their real chain. */
export async function authorizationMarketingEmailDatabase() {
  const db = await authorizationEmailDatabase();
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
