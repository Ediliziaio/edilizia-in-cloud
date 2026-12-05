import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import native from "./authorization-sms-native.json";
import {
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
  authorizationDatabaseFixture,
} from "./authorizationDatabase";
import { authorizationLocationsFixture } from "./authorizationLocations";
export const SMS_CAMPAIGN = "af230000-0000-4000-8000-000000000001";
export const SMS_CONTACT = "af230000-0000-4000-8000-000000000002";
export const SMS_MESSAGE = "af230000-0000-4000-8000-000000000003";
const q = (s: string) => '"' + s.replaceAll('"', '""') + '"';
/** Captured native columns, defaults, constraints and RLS. Commercial/module
 * dependencies are explicit controlled predicates, not permission substitutes;
 * the canonical chain separately exercises their unmodified native bodies. */
export async function authorizationSmsDatabase(database?: PGlite) {
  const db = database ?? new PGlite();
  await db.exec(authorizationDatabaseFixture());
  await db.exec(authorizationLocationsFixture);
  for (
    const [v, n] of [
      ["20290809010000", "compatibility"],
      ["20290809020000", "runtime"],
      ["20290809030000", "delegation"],
      ["20290809040000", "resource_bindings"],
    ]
  ) {
    await db.exec(
      readFileSync(
        `supabase/migrations/${v}_action_permissions_${n}.sql`,
        "utf8",
      ),
    );
  }
  await db.exec(
    `CREATE FUNCTION public.get_effective_company_id()RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((nullif(current_setting('request.headers',true),'')::jsonb->>'x-azienda-scheda')::uuid,public.get_my_company_id())$$;
 CREATE TYPE public.app_role AS ENUM('super_admin','company_admin','company_staff','customer');
 CREATE FUNCTION public.has_role(u uuid,r public.app_role)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role=r::text)$$;
 CREATE FUNCTION public.utente_super_admin()RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.has_role(auth.uid(),'super_admin')$$;
 CREATE FUNCTION public.e_solo_campo()RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 CREATE FUNCTION public.aziende_area(keys text[])RETURNS uuid[]LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(array_agg(DISTINCT s.company_id),'{}')FROM public.staff_permissions s CROSS JOIN unnest(keys)k WHERE s.user_id=auth.uid()AND public.has_permission_for_company(s.user_id,k,s.company_id)$$;
 CREATE FUNCTION private.commercial_resource_fence(c uuid,k text,i uuid,a text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.sms.source_denied',true),'off')<>'on'$$;
 CREATE FUNCTION private.commercial_message_self_allowed(c uuid,r jsonb,a text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.sms.message_denied',true),'off')<>'on'$$;
 CREATE FUNCTION private.commercial_actor_row_allowed(a uuid,c uuid,r jsonb,o text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.sms.message_denied',true),'off')<>'on'$$;
 CREATE FUNCTION public.commercial_row_access(c uuid,r jsonb,a text DEFAULT'view')RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.sms.message_denied',true),'off')<>'on'$$;
 CREATE TABLE public.commercial_resource_policies(company_id uuid,resource_type text,resource_id uuid);
 CREATE FUNCTION private.commercial_decision(a uuid,c uuid,k text,i uuid,o text)RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT jsonb_build_object('allowed',coalesce(current_setting('test.sms.source_denied',true),'off')<>'on')$$;
 CREATE FUNCTION public.commercial_message_send_context(p_company_id uuid,p_channel text,p_queue_id uuid,p_reply_to_id uuid,p_contact_id uuid,p_to text,p_actor_id uuid)RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT jsonb_build_object('allowed',coalesce(current_setting('test.sms.message_denied',true),'off')<>'on')$$;
 CREATE FUNCTION public.commercial_message_manual_context(p_company_id uuid,p_channel text,p_opportunity_id uuid,p_calendar_id uuid,p_contact_id uuid,p_to text,p_actor_id uuid)RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT jsonb_build_object('allowed',coalesce(current_setting('test.sms.message_denied',true),'off')<>'on')$$;
 GRANT USAGE ON SCHEMA private TO authenticated;GRANT SELECT ON public.profiles,public.user_roles,public.multi_company_access TO authenticated;`,
  );
  for (const table of [...new Set(native.columns.map((c) => c.table))]) {
    const columns = native.columns.filter((c) => c.table === table).map((c) => {
      const type = c.type === "ARRAY" ? "text[]" : c.type;
      if (
        !/^(uuid|text|jsonb|boolean|integer|numeric|timestamp with time zone|text\[\])$/
          .test(type)
      ) throw Error("Uncaptured SMS type: " + type);
      return q(c.name) + " " + type + (c.name === "id" ? " PRIMARY KEY" : "") +
        (c.default ? " DEFAULT " + c.default : "") +
        (c.nullable === "NO" ? " NOT NULL" : "");
    });
    await db.exec(
      `CREATE TABLE public.${table}(${
        columns.join(",")
      });ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${table} TO authenticated;`,
    );
    for (const p of native.policies.filter((p) => p.table === table)) {
      await db.exec(
        `CREATE POLICY ${
          q(p.name)
        } ON public.${table} AS ${p.permissive} FOR ${p.command} TO ${
          p.roles.map((r) => r === "public" ? "PUBLIC" : q(r)).join(",")
        }${p.qual ? " USING(" + p.qual + ")" : ""}${
          p.check ? " WITH CHECK(" + p.check + ")" : ""
        }`,
      );
    }
    for (const c of native.constraints.filter((c) => c.table === table)) {
      await db.exec(
        `ALTER TABLE public.${table} ADD CONSTRAINT ${
          q(c.name)
        } ${c.definition}`,
      );
    }
  }
  await db.exec(
    readFileSync(
      "supabase/migrations/20290814230000_action_permissions_sms_context.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290814231000_action_permissions_sms_send.sql",
      "utf8",
    ),
  );
  await db.exec(
    `UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,delegable=true,delegation_check=('private.authorization_sms_'||right(action_id,1)||'_capacity(uuid,text)')::regprocedure WHERE action_id IN('can_view_sms_marketing.1','can_view_sms_marketing.2','can_view_sms_marketing.3');
 UPDATE public.staff_permissions SET can_view_sms_marketing=false,can_view_marketing=false,can_view_billing=false WHERE user_id='${U}';
 INSERT INTO public.sms_campaigns(id,company_id,nome,messaggio,mittente)VALUES('${SMS_CAMPAIGN}','${A}','Real native SMS campaign','Hello {{nome}}','Company');
 INSERT INTO public.sms_campaigns(company_id,nome,messaggio,mittente)VALUES('${B}','Foreign SMS campaign','Foreign','Company');
 INSERT INTO public.sms_contacts(id,company_id,telefono,nome,consenso_marketing)VALUES('${SMS_CONTACT}','${A}','+393331234567','Synthetic',true);
 INSERT INTO public.sms_log(company_id,campagna_id,contatto_id,telefono,messaggio,stato,provider_response,costo)VALUES('${A}','${SMS_CAMPAIGN}','${SMS_CONTACT}','+393331234567','Hello','inviato','{"private_provider_token":"hidden"}',0.04);
 INSERT INTO public.sms_messages(id,company_id,direction,status,to_number,from_number,body,created_by)VALUES('${SMS_MESSAGE}','${A}','outbound','queued','+393331234567','Company','Persisted body','${U}');`,
  );
  return db;
}
