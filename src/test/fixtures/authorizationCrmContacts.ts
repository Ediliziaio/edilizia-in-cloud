import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { AUTHORIZATION_ACTIONS } from "../../../shared/authorization/catalog";
const migration = (name: string) =>
  readFileSync("supabase/migrations/" + name + ".sql", "utf8");
/** One historical commercial graph for the whole CRM family. Business source,
 * privacy, registry/dispatcher/raw/RLS are the actual SQL, never true stubs. */
export async function authorizationCrmContactsDatabase(database?: PGlite) {
  const db = database ?? new PGlite();
  for (
    const name of [
      "src/test/fixtures/commercial-integration-database.sql",
      "supabase/migrations/20290311160000_team_calendars_atomic_booking.sql",
      "supabase/migrations/20290801123100_commercial_resource_access.sql",
      "supabase/migrations/20290801123200_commercial_booking_configuration.sql",
      "supabase/migrations/20290801123300_commercial_workflow_isolation.sql",
      "supabase/migrations/20290801123400_commercial_reporting_integrity.sql",
      "supabase/migrations/20290801123500_commercial_messaging_scope.sql",
      "supabase/migrations/20290801123600_commercial_automation_data_scope.sql",
      "supabase/migrations/20290801124000_commercial_scope_riga_appena_creata.sql",
    ]
  ) await db.exec(readFileSync(name, "utf8"));
  // Supporting schema omitted by the old ACL fixture, reconstructed once.
  await db.exec(`
 ALTER TABLE public.staff_permissions ADD COLUMN IF NOT EXISTS can_edit_marketing_contacts boolean DEFAULT false;
 ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS phone text,ADD COLUMN IF NOT EXISTS stato text,ADD COLUMN IF NOT EXISTS tipo text,ADD COLUMN IF NOT EXISTS lead_score integer,ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now(),ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
 ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS call_center_id uuid,ADD COLUMN IF NOT EXISTS follower_id uuid,ADD COLUMN IF NOT EXISTS last_name text,ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(),ADD COLUMN IF NOT EXISTS notes text;
 ALTER TABLE public.hr_profili ADD COLUMN IF NOT EXISTS company_id uuid,ADD COLUMN IF NOT EXISTS responsabile_id uuid,ADD COLUMN IF NOT EXISTS attivo boolean DEFAULT true,ADD COLUMN IF NOT EXISTS data_cessazione date;
 CREATE TABLE public.accountant_firm_members(firm_id uuid,user_id uuid,status text);
 CREATE TABLE public.accountant_company_access(firm_id uuid,company_id uuid,status text,access_mode text);
 CREATE FUNCTION public.utente_bloccato()RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT coalesce((SELECT is_blocked FROM public.profiles WHERE id=auth.uid()),true)$$;
 CREATE FUNCTION public.e_amministratore_di(c uuid)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=auth.uid()AND p.company_id=c AND r.role='company_admin')OR EXISTS(SELECT 1 FROM public.multi_company_access a WHERE a.company_id=c AND a.user_id=auth.uid()AND a.status='active'AND(a.expires_at IS NULL OR a.expires_at>now())AND a.access_role='company_admin')$$;
 CREATE FUNCTION public.can_view_company_people(c uuid)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT public.e_amministratore_di(c)OR public.has_permission_for_company(auth.uid(),'can_view_settings_people',c)$$;

 `);
  // Exact native private storage-source implementation supplies finite entity
  // checks independently of browser RLS, retaining the actual ancestor engine.
  const storage = migration("20290801123800_commercial_storage_access");
  for (
    const name of [
      "commercial_storage_uuid",
      "commercial_storage_source_table",
      "commercial_storage_advanced",
      "commercial_storage_source",
    ]
  ) {
    const start = storage.indexOf("CREATE FUNCTION private." + name + "(");
    if (start < 0) throw Error("Missing native CRM dependency " + name);
    const match = storage.slice(start).match(
      /^[\s\S]*?AS (\$[A-Za-z_]*\$)[\s\S]*?\1;/,
    );
    if (!match) throw Error("Unbounded native CRM dependency " + name);
    await db.exec(match[0]);
  }
  // Native resolver identity helper predates the factory. Avoid unrelated flow
  // schema work; this exact function does not require the other migration bodies.
  const actor = migration("20290801124100_commercial_flow_execution_actor");
  for (
    const name of [
      "commercial_verified_config_actor",
    ]
  ) {
    const start = actor.indexOf("CREATE FUNCTION private." + name + "(");
    const match = actor.slice(start).match(
      /^[\s\S]*?AS (\$[A-Za-z_]*\$)[\s\S]*?\1;/,
    );
    if (start < 0 || !match) {
      throw Error("Missing native actor dependency " + name);
    }
    await db.exec(match[0]);
  }
  // Actual native contact RLS and its source helpers, before factory discovery.
  await db.exec(`CREATE TABLE public.active_impersonations(admin_user_id uuid,target_company_id uuid,expires_at timestamptz,created_at timestamptz);CREATE TABLE public.active_company_selection(user_id uuid,company_id uuid);DROP POLICY legacy_company ON public.marketing_contacts;`);
  for(const [file,name]of [
   ['20281127100000_azienda_per_scheda','get_effective_company_id'],
   ['20281012200000_funzioni_delle_regole_in_plpgsql','get_my_company_id'],
   ['20281012200000_funzioni_delle_regole_in_plpgsql','solo_assegnati_attivo'],
   ['20280903260000_marketing_policy_permessi_una_volta','aziende_con_permesso'],
   ['20280916800002_contatti_seguiti_una_volta_per_richiesta','contatti_seguiti_da_me'],
  ]){const text=migration(file);const start=text.indexOf('CREATE OR REPLACE FUNCTION public.'+name+'(');const match=text.slice(start).match(/^[\s\S]*?AS (\$[A-Za-z_]*\$)[\s\S]*?\1;/);if(start<0||!match)throw Error('Missing native contact helper '+name);await db.exec(match[0]);}
  await db.exec('REVOKE ALL ON FUNCTION public.contatti_seguiti_da_me()FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION public.contatti_seguiti_da_me()TO authenticated,service_role');
  const policySource=migration('20280914000010_solo_assegnati_vale_anche_per_call_center_e_follower');
  const contactPolicies=policySource.slice(policySource.indexOf('drop policy if exists "Staff can view marketing contacts if permitted"')).replaceAll('contatto_seguito_da_me(id)','id IN(SELECT public.contatti_seguiti_da_me())');
  // Same proven substitution as migration20280916800002; native predicates intact.
  await db.exec(contactPolicies);
  for(const [file,name]of [
   ['20280904070000_aiutanti_interni_niente_oracolo','chiamante_anonimo'],
   ['20280926180702_amministratore_di_quale_azienda_2_funzioni_centrali','has_permission'],
   ['20280926180702_amministratore_di_quale_azienda_2_funzioni_centrali','check_staff_visibility'],
   ['20280904120000_ricerca_contatti_veloce','mc_aziende_visibili'],
  ]){const text=migration(file);const start=text.indexOf('CREATE OR REPLACE FUNCTION public.'+name+'(');const match=text.slice(start).match(/^[\s\S]*?AS (\$[A-Za-z_]*\$)[\s\S]*?\1;/);if(start<0||!match)throw Error('Missing native child helper '+name);await db.exec(match[0]);}
  await db.exec('ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS assigned_to uuid;ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;DROP POLICY legacy_company ON public.quotes;');
  const quoteUpdate=migration('20270527080000_rls_close_5_leaks_staff_visibility');
  for(const policy of ['q_sel','q_upd']){const start=quoteUpdate.indexOf('CREATE POLICY "'+policy+'"');const end=quoteUpdate.indexOf(');',start);await db.exec(quoteUpdate.slice(start,end+2));}
  for(const [file,name]of [
   ['20280925001500_ultima_attivita_contatti_dal_registro','marketing_contatti_dei_gruppi'],
   ['20290507150000_importazioni_email_avvisi','contatti_per_email'],
   ['20280917091000_ricerca_contatti_call_center','marketing_contacts_cerca'],
  ]){const text=migration(file);const start=text.toLowerCase().indexOf('create or replace function public.'+name+'(');const match=text.slice(start).match(/^[\s\S]*?as (\$[A-Za-z_]*\$)[\s\S]*?\1;/i);if(start<0||!match)throw Error('Missing native contact reader '+name);await db.exec(match[0]);}
  await db.exec('REVOKE ALL ON FUNCTION public.marketing_contatti_dei_gruppi(uuid,jsonb),public.contatti_per_email(uuid,text[]),public.marketing_contacts_cerca(text,uuid,integer,integer)FROM PUBLIC,anon;GRANT EXECUTE ON FUNCTION public.marketing_contatti_dei_gruppi(uuid,jsonb),public.contatti_per_email(uuid,text[]),public.marketing_contacts_cerca(text,uuid,integer,integer)TO authenticated');
  await db.exec(migration("20290801124900_commercial_privileged_rpc_boundary"));
  // Exact native graph checker used by the existing contact-delete trigger.
  const deletion=migration("20290801125000_commercial_protected_contact_deletion");
  for(const name of ['commercial_contact_delete_graph','commercial_contact_delete_actor_allowed']){
   const start=deletion.indexOf('CREATE FUNCTION private.'+name+'(');const match=deletion.slice(start).match(/^[\s\S]*?AS (\$[A-Za-z_]*\$)[\s\S]*?\1;/);if(start<0||!match)throw Error('Missing native deletion '+name);await db.exec(match[0]);
  }
  await db.exec(`ALTER TABLE public.quotes ADD COLUMN IF NOT EXISTS contact_id uuid;ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS contact_id uuid;`);
  // Authorization primitives come after the native factory, just as canonical.
  for (
    const name of [
      "20300131000100_action_permissions_compatibility",
      "20300131000200_action_permissions_runtime",
      "20300131000300_action_permissions_delegation",
      "20300131000400_action_permissions_resource_bindings",
    ]
  ) await db.exec(migration(name));
  // Test-only catalog registration; candidate migration never activates actions.
  for (
    const a of AUTHORIZATION_ACTIONS.filter((a) =>
      a.id.startsWith("can_view_marketing_contacts.")
    )
  ) {
    await db.query(
      `INSERT INTO private.authorization_actions(action_id,resource,label,area,mutation,read_only_blocked,binding_ready,scope_options)VALUES($1,$2,$3,$4,$5,$6,true,ARRAY['legacy','company','branch','assigned','own'])ON CONFLICT(action_id)DO UPDATE SET binding_ready=true,scope_options=excluded.scope_options,grant_check='private.authorization_sedi_grant_eligible(uuid,uuid,text)'::regprocedure`,
      [a.id, a.resource, a.label, a.area, a.mutation, a.readOnlyBlocked],
    );
  }
  await db.exec(`CREATE TABLE private.crm_native_before AS SELECT oid,md5(prosrc)hash,proacl,prosecdef FROM pg_proc WHERE oid IN('private.commercial_module_allowed(uuid,uuid,text,text)'::regprocedure,'private.commercial_decision(uuid,uuid,text,uuid,text)'::regprocedure,'private.commercial_rpc_restricted(uuid,uuid[])'::regprocedure,'private.commercial_storage_source(uuid,text,uuid,text,uuid,integer,text[])'::regprocedure)`);
  await db.exec(migration("20300131020900_action_permissions_crm_context"));
  await db.exec(migration("20300131021000_action_permissions_crm_contacts_commands"));
  await db.exec(migration("20300131021100_action_permissions_crm_contacts_atomic_delete"));
  await db.exec(migration("20300131021200_action_permissions_crm_contacts_readers"));
  await db.exec(migration("20300131021300_action_permissions_crm_contacts_import"));
  await db.exec(migration("20300131021400_action_permissions_crm_contacts_registration"));
  await db.exec(`ALTER TABLE public.marketing_contacts ADD COLUMN IF NOT EXISTS optout_at timestamptz,ADD COLUMN IF NOT EXISTS optout_reason text,ADD COLUMN IF NOT EXISTS optout_email boolean,ADD COLUMN IF NOT EXISTS marketing_consent boolean,ADD COLUMN IF NOT EXISTS marketing_consent_at timestamptz,ADD COLUMN IF NOT EXISTS marketing_consent_source text,ADD COLUMN IF NOT EXISTS preferred_language text;
 CREATE TABLE IF NOT EXISTS public.marketing_custom_fields(id uuid PRIMARY KEY,company_id uuid,name text,object_type text,is_required boolean DEFAULT false,deleted_at timestamptz);
 CREATE TABLE IF NOT EXISTS public.marketing_contact_field_values(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),contact_id uuid,field_id uuid,value text);`);
  await db.exec(migration("20300131095000_crm_contatti_campi_mancanti"));
  return db;
}
