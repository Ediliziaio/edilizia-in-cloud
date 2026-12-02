-- Minimal faithful base schema for the additive ACL migration. No production data.
DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon;END IF;IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated;END IF;IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS;END IF;END $$;
CREATE SCHEMA auth;CREATE SCHEMA private;
CREATE TYPE public.app_role AS ENUM('super_admin','company_admin','company_staff','salesperson','call_center');
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
GRANT USAGE ON SCHEMA public,auth,private TO authenticated,anon,service_role;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated,anon,service_role;
CREATE TABLE companies(id uuid PRIMARY KEY,subscription_plan_id uuid);
CREATE TABLE profiles(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),is_blocked boolean DEFAULT false);
CREATE TABLE user_roles(user_id uuid,role public.app_role);
CREATE TABLE multi_company_access(user_id uuid,company_id uuid,access_role text,status text,expires_at timestamptz);
CREATE TABLE staff_permissions(user_id uuid,company_id uuid,only_assigned boolean DEFAULT false,sola_lettura boolean DEFAULT false,permessi_dettagliati boolean DEFAULT true,pipeline_visibili uuid[] DEFAULT '{}',can_view_marketing_opportunities boolean DEFAULT true,can_edit_marketing_opportunities boolean DEFAULT true,can_view_marketing_contacts boolean DEFAULT true,can_view_marketing_appointments boolean DEFAULT true,can_view_marketing_automations boolean DEFAULT true,can_view_automazioni boolean DEFAULT true,can_view_marketing_reports boolean DEFAULT true,can_view_marketing boolean DEFAULT true,can_edit_marketing boolean DEFAULT true,can_view_orders boolean DEFAULT true,can_export_clients boolean DEFAULT true,PRIMARY KEY(user_id,company_id));
CREATE TABLE teams(id uuid PRIMARY KEY,company_id uuid,leader_id uuid);
CREATE TABLE team_members(team_id uuid,user_id uuid,company_id uuid);
CREATE TABLE marketing_pipelines(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,name text,position integer DEFAULT 0);
CREATE TABLE marketing_pipeline_stages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,pipeline_id uuid REFERENCES marketing_pipelines(id),name text,position int,auto_status text);
CREATE TABLE marketing_calendars(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,name text,owner_id uuid,booking_pipeline_id uuid,booking_settings jsonb);
CREATE TABLE marketing_contacts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,assigned_to uuid,first_name text);
CREATE TABLE marketing_opportunities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,contact_id uuid REFERENCES marketing_contacts(id),pipeline_id uuid REFERENCES marketing_pipelines(id),stage_id uuid,name text,value numeric DEFAULT 0,assigned_to uuid,call_center_id uuid,follower_id uuid,notes text,updated_at timestamptz DEFAULT now(),stage_changed_at timestamptz);
CREATE TABLE appointments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,calendar_id uuid,contact_id uuid,opportunity_id uuid,title text);
CREATE TABLE marketing_opportunity_stage_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,opportunity_id uuid,stage_id uuid);
CREATE TABLE marketing_opportunity_notes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,opportunity_id uuid,body text);
CREATE TABLE marketing_contact_notes(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,opportunity_id uuid,contact_id uuid,body text);
CREATE TABLE marketing_contact_activities(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,contact_id uuid,metadata jsonb,description text);
CREATE TABLE contact_messages(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,contact_id uuid,metadata jsonb,body text);
CREATE TABLE automation_flows(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,name text,config_json jsonb);
CREATE TABLE notifications(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,entity_type text,entity_id uuid);
CREATE TABLE subscription_plans(id uuid PRIMARY KEY,slug text);
CREATE TABLE platform_feature_flags(key text PRIMARY KEY,name text,category text,default_value boolean DEFAULT false,plans_included text[],icon text,sort_order int);
CREATE TABLE company_feature_overrides(company_id uuid,feature_key text,is_enabled boolean,expires_at timestamptz);
CREATE TABLE plan_feature_defaults(plan_id uuid,feature_key text,is_enabled boolean);
CREATE FUNCTION public.get_user_company_id(p_user uuid) RETURNS uuid LANGUAGE sql STABLE AS $$SELECT company_id FROM public.profiles WHERE id=p_user$$;
CREATE FUNCTION public.has_role(p_user uuid,p_role public.app_role) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_user AND role=p_role)$$;
CREATE FUNCTION public.chiamante_anonimo() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT current_setting('role',true)='anon'$$;
CREATE FUNCTION public.e_ruolo_piattaforma(p_user uuid) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_role(p_user,'super_admin')$$;
-- Baseline company policy deliberately broad, as existing child-table policies;
-- restrictive ACL must remain authoritative even when another permissive policy grants all.
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['marketing_pipelines','marketing_pipeline_stages','marketing_calendars','marketing_contacts','marketing_opportunities','appointments','marketing_opportunity_stage_history','marketing_opportunity_notes','marketing_contact_notes','marketing_contact_activities','contact_messages','automation_flows'] LOOP
 EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY legacy_company ON public.%I TO authenticated USING(company_id=(SELECT public.get_user_company_id(auth.uid()))) WITH CHECK(company_id=(SELECT public.get_user_company_id(auth.uid())))',t);
 END LOOP;
END $$;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON marketing_pipelines,marketing_pipeline_stages,marketing_calendars,marketing_contacts,marketing_opportunities,appointments,marketing_opportunity_stage_history,marketing_opportunity_notes,marketing_contact_notes,marketing_contact_activities,contact_messages,automation_flows,notifications TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;

-- Actual current catalog definition, dependencies restricted to fixture actors.
CREATE OR REPLACE FUNCTION public.has_permission_for_company(_user_id uuid, _permission text, _company_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare _has boolean;
begin
 if public.chiamante_anonimo() then return false; end if;
 if _user_id is null or _company_id is null then return false; end if;
 if exists(select 1 from public.profiles p where p.id=_user_id and coalesce(p.is_blocked,false)) then return false; end if;
 if public.has_role(_user_id,'super_admin'::public.app_role) then return true; end if;
 if public.has_role(_user_id,'company_admin'::public.app_role) and _company_id=public.get_user_company_id(_user_id) then return true; end if;
 if exists(select 1 from public.multi_company_access m where m.user_id=_user_id and m.company_id=_company_id and m.status='active' and (m.expires_at is null or m.expires_at>now()) and m.access_role::text='company_admin') then return true; end if;
 -- Stessa qualificazione del ruolo usata da has_permission, limitata all'azienda richiesta.
 if not ((public.has_role(_user_id,'company_staff'::public.app_role) and _company_id=public.get_user_company_id(_user_id))
   or public.e_ruolo_piattaforma(_user_id)
   or exists(select 1 from public.multi_company_access m where m.user_id=_user_id and m.company_id=_company_id and m.status='active' and (m.expires_at is null or m.expires_at>now()) and m.access_role::text='company_staff'))
 then return false; end if;
 if not exists(select 1 from pg_catalog.pg_attribute a where a.attrelid='public.staff_permissions'::regclass and a.attname=_permission and a.attnum>0 and not a.attisdropped) then return false; end if;
 begin
  execute pg_catalog.format('select %I from public.staff_permissions where user_id=$1 and company_id=$2 limit 1',_permission) into _has using _user_id,_company_id;
 exception when others then return false; end;
 return coalesce(_has,false);
end $function$
;
