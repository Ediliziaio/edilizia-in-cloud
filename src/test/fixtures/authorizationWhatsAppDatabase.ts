import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import native from "./authorization-whatsapp-native.json";
import storageNative from "./authorization-whatsapp-storage-native.json";
import commands from "./authorization-whatsapp-commands-native.json";
import {
  AUTH_COMPANY_A as A,
  AUTH_STAFF as U,
  authorizationDatabaseFixture,
} from "./authorizationDatabase";
import { authorizationLocationsFixture } from "./authorizationLocations";
export const WA_MESSAGE = "af240000-0000-4000-8000-000000000001",
  WA_NUMBER = "af240000-0000-4000-8000-000000000002",
  WA_SESSION = "af240000-0000-4000-8000-000000000003",
  WA_CONTACT = "af240000-0000-4000-8000-000000000004",
  WA_JOB = "af240000-0000-4000-8000-000000000005";
const quoted = (s: string) => '"' + s.replaceAll('"', '""') + '"';
/** Native table and command contracts, with module/commercial dependencies
 * explicit. Full canonical fixture combines the actual surrounding modules. */
export async function authorizationWhatsAppDatabase(database?: PGlite) {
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
    `ALTER TABLE public.staff_permissions ADD COLUMN IF NOT EXISTS can_edit_marketing_automations boolean DEFAULT false,ADD COLUMN IF NOT EXISTS can_edit_automazioni boolean DEFAULT false;
 CREATE TYPE public.app_role AS ENUM('super_admin','company_admin','company_staff','customer');
 ALTER TABLE public.user_roles ALTER COLUMN role TYPE public.app_role USING role::public.app_role;
 CREATE FUNCTION public.has_role(u uuid,r public.app_role)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=u AND role::text=r::text)$$;
 CREATE FUNCTION public.is_super_admin()RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.has_role(auth.uid(),'super_admin')$$;
 CREATE FUNCTION public.utente_super_admin()RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.is_super_admin()$$;
 CREATE FUNCTION public.e_solo_campo()RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 CREATE FUNCTION public.aziende_area(keys text[])RETURNS uuid[]LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce(array_agg(DISTINCT s.company_id),'{}')FROM public.staff_permissions s CROSS JOIN unnest(keys)k WHERE s.user_id=auth.uid()AND public.has_permission_for_company(s.user_id,k,s.company_id)$$;
 CREATE FUNCTION public.commercial_is_admin(c uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.e_amministratore_di(c)$$;
 CREATE FUNCTION public.commercial_row_access(c uuid,r jsonb,a text DEFAULT'view')RETURNS boolean LANGUAGE sql STABLE AS $$SELECT coalesce(current_setting('test.wa.source_denied',true),'off')<>'on'$$;
 CREATE FUNCTION private.commercial_message_self_allowed(c uuid,r jsonb,a text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.commercial_row_access(c,r,a)$$;
 CREATE FUNCTION private.commercial_actor_row_allowed(u uuid,c uuid,r jsonb,a text DEFAULT'view')RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.commercial_row_access(c,r,a)$$;
 CREATE FUNCTION public.commercial_openwa_context_access(c uuid,r jsonb,a text DEFAULT'view')RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.commercial_row_access(c,r,a)$$;
 CREATE FUNCTION public.get_effective_company_id()RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((nullif(current_setting('request.headers',true),'')::jsonb->>'x-azienda-scheda')::uuid,public.get_my_company_id())$$;
 ALTER TABLE public.companies ADD COLUMN status text DEFAULT'active';
 ALTER TABLE public.marketing_contacts ADD COLUMN phone text,ADD COLUMN optout_whatsapp boolean DEFAULT false,ADD COLUMN opt_out boolean DEFAULT false,ADD COLUMN deleted_at timestamptz,ADD COLUMN marketing_consent boolean DEFAULT true;
 CREATE TABLE private.commercial_access_serialization(company_id uuid PRIMARY KEY);
 CREATE TABLE public.contact_messages(id uuid DEFAULT gen_random_uuid(),company_id uuid,channel text);
 CREATE TABLE public.customer_messages(LIKE public.contact_messages);

 CREATE FUNCTION public.company_openwa_is_suppressed(c uuid,p text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT false$$;
 GRANT USAGE ON SCHEMA private TO authenticated;GRANT SELECT ON public.profiles,public.user_roles,public.multi_company_access TO authenticated;`,
  );
  await db.exec(
    native.functions.find((f) => f.name === "puo_gestire_whatsapp")!.definition,
  );
  for (
    const table of [
      ...new Set(
        [...native.columns, ...storageNative.columns].map((c) => c.table),
      ),
    ]
  ) {
    const columns = [...native.columns, ...storageNative.columns].filter((c) =>
      c.table === table
    ).map((c) => {
      const type = c.type === "ARRAY" ? "text[]" : c.type;
      if (
        !/^(uuid|text|jsonb|boolean|integer|bigint|numeric|date|timestamp with time zone|time without time zone|text\[\])$/
          .test(type)
      ) throw Error("Uncaptured WhatsApp type: " + type);
      return quoted(c.name) + " " + type +
        (c.name === "id" ? " PRIMARY KEY" : "") +
        (c.default ? " DEFAULT " + c.default : "") +
        (c.nullable === "NO" ? " NOT NULL" : "");
    });
    await db.exec(
      `CREATE TABLE public.${table}(${
        columns.join(",")
      });ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${table} TO authenticated;`,
    );
  }
  await db.exec(`
 CREATE FUNCTION public.user_can_access_company(c uuid)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT private.authorization_target_in_company(c,auth.uid())OR private.authorization_target_is_administrator(c,auth.uid())$$;
 CREATE FUNCTION public.utente_sola_lettura(c uuid)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((SELECT sola_lettura FROM public.staff_permissions WHERE user_id=auth.uid()AND company_id=c),false)$$;
 CREATE FUNCTION public.get_my_warehouse_ids()RETURNS uuid[]LANGUAGE sql STABLE AS $$SELECT '{}'::uuid[]$$;
 CREATE FUNCTION public.commercial_ancestor_access(c uuid,r jsonb,a text DEFAULT'view')RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.commercial_row_access(c,r,a)$$;
 CREATE FUNCTION public.aziende_con_permesso(k text)RETURNS uuid[]LANGUAGE sql STABLE AS $$SELECT public.aziende_area(ARRAY[k])$$;
 CREATE FUNCTION public.get_user_company_id(u uuid)RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT company_id FROM public.profiles WHERE id=u$$;
 CREATE FUNCTION public.has_permission(u uuid,k text)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_permission_for_company(u,k,public.get_my_company_id())$$;
 CREATE SCHEMA storage;CREATE TABLE storage.objects(id uuid DEFAULT gen_random_uuid(),bucket_id text,name text);ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;GRANT USAGE ON SCHEMA storage TO authenticated;GRANT SELECT ON storage.objects TO authenticated;
 CREATE POLICY native_whatsapp_media ON storage.objects FOR SELECT TO authenticated USING(bucket_id='whatsapp-media'AND split_part(name,'/',1)=public.get_my_company_id()::text);
 `);
  for (
    const table of [
      ...new Set(
        [...native.columns, ...storageNative.columns].map((c) => c.table),
      ),
    ]
  ) {
    for (
      const p of [...native.policies, ...storageNative.policies].filter((p) =>
        p.table === table
      )
    ) {
      await db.exec(
        `CREATE POLICY ${
          quoted(p.name)
        } ON public.${table} AS ${p.permissive} FOR ${p.command} TO ${
          p.roles.map((r) => r === "public" ? "PUBLIC" : quoted(r)).join(",")
        }${p.qual ? " USING(" + p.qual + ")" : ""}${
          p.check ? " WITH CHECK(" + p.check + ")" : ""
        }`,
      );
    }
    for (const c of commands.constraints.filter((c) => c.table === table)) {
      await db.exec(
        `ALTER TABLE public.${table} ADD CONSTRAINT ${
          quoted(c.name)
        } ${c.definition}`,
      );
    }
  }
  await db.exec(
    `revoke all on table public.ai_whatsapp_numbers from public, anon, authenticated;

grant select (
  id, company_id, numero, nome_account, waba_id, phone_number_id, stato, creato_il,
  provider, webhook_verified, agent_id, messaggio_benvenuto, messaggio_fuori_orario,
  orario_attivo, updated_at, purpose, display_name, daily_budget_eur,
  current_day_spend_eur, day_counter_reset_at, deleted_at, operational_settings,
  quality_rating, messaging_limit_tier
) on public.ai_whatsapp_numbers to authenticated;

grant update (
  display_name, messaggio_benvenuto, messaggio_fuori_orario, orario_attivo,
  operational_settings, daily_budget_eur, agent_id, stato, deleted_at
) on public.ai_whatsapp_numbers to authenticated;

grant delete on public.ai_whatsapp_numbers to authenticated;

-- 4. Chi legge, chi modifica, chi cancella ----------------------------------------------------
`,
  );
  await db.exec(
    "CREATE UNIQUE INDEX ON public.company_openwa_jobs(company_id,source_key)",
  );
  for (
    const name of ["commercial_openwa_cancel_job", "company_openwa_enqueue_job"]
  ) {
    const f = commands.functions.find((f) => f.name === name)!;
    await db.exec(f.definition);
    await db.exec(
      `REVOKE ALL ON FUNCTION ${f.signature}FROM PUBLIC,anon,authenticated,service_role;GRANT EXECUTE ON FUNCTION ${f.signature}TO service_role;`,
    );
  }
  await db.exec(
    `CREATE TABLE public.whatsapp_fixture_other_messages(company_id uuid,canale text,testo text);
 CREATE VIEW public.v_conversazioni_messaggi AS SELECT company_id,'whatsapp'::text canale,content_text testo FROM public.whatsapp_messages UNION ALL SELECT * FROM public.whatsapp_fixture_other_messages;
 CREATE FUNCTION public.authorization_sms_read_context()RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT CASE WHEN current_setting('test.wa.sms_denied',true)='on'THEN jsonb_build_object('${A}',jsonb_build_object('can_view_sms_marketing.3',jsonb_build_object('allowed',false)))ELSE '{}'::jsonb END$$;
 CREATE FUNCTION public.authorization_sms_overlay(c jsonb,a uuid,k text)RETURNS boolean LANGUAGE sql IMMUTABLE AS $$SELECT coalesce((c->a::text->k->>'allowed')::boolean,true)$$;
 CREATE VIEW private.authorization_sms_conversation_messages WITH(security_invoker=true,security_barrier=true)AS SELECT m.*FROM public.v_conversazioni_messaggi m WHERE m.canale IS DISTINCT FROM'sms'OR public.authorization_sms_overlay((SELECT public.authorization_sms_read_context()),m.company_id,'can_view_sms_marketing.3');
 REVOKE ALL ON private.authorization_sms_conversation_messages FROM PUBLIC,anon,authenticated,service_role;
 UPDATE public.staff_permissions SET can_view_marketing_whatsapp=false,can_view_marketing=false,can_view_marketing_contacts=false WHERE user_id='${U}';
 INSERT INTO public.ai_whatsapp_numbers(id,company_id,numero,phone_number_id,waba_id,access_token_encrypted,stato,webhook_verified)VALUES('${WA_NUMBER}','${A}','+39021234567','phone-id','waba-id','opaque-token','active',true);
 INSERT INTO public.whatsapp_messages(id,company_id,wa_number_id,wa_message_id,direction,from_phone,to_phone,message_type,content_text)VALUES('${WA_MESSAGE}','${A}','${WA_NUMBER}','synthetic-wa-provider-id','inbound','+393331234567','+39021234567','text','Native WhatsApp body');
 INSERT INTO public.whatsapp_fixture_other_messages VALUES('${A}','sms','Native SMS'),('${A}','email','Native email');
 INSERT INTO public.company_openwa_access(company_id,enabled)VALUES('${A}',true);
 INSERT INTO public.company_openwa_sessions(id,company_id,provider_session_id)VALUES('${WA_SESSION}','${A}','native-session');
 INSERT INTO public.marketing_contacts(id,company_id,phone)VALUES('${WA_CONTACT}','${A}','+393331234567');
 INSERT INTO private.commercial_access_serialization VALUES('${A}');`,
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290814240000_action_permissions_whatsapp_context.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290814241000_action_permissions_whatsapp_commands.sql",
      "utf8",
    ),
  );
  for (
    const file of [
      "20290814242000_action_permissions_whatsapp_broadcast_fence.sql",
      "20290814243000_action_permissions_whatsapp_storage.sql",
    ]
  ) await db.exec(readFileSync("supabase/migrations/" + file, "utf8"));
  await db.exec(
    `UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure,delegable=true,delegation_check=('private.authorization_whatsapp_'||right(action_id,1)||'_capacity(uuid,text)')::regprocedure WHERE action_id IN('can_view_marketing_whatsapp.1','can_view_marketing_whatsapp.2','can_view_marketing_whatsapp.3','can_view_marketing_whatsapp.4');`,
  );
  return db;
}
