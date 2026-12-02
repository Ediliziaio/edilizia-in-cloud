-- Additive commercial resource authorization. Existing rows without a policy
-- retain their original RLS. No tenant, user or campaign is preconfigured.
CREATE SCHEMA IF NOT EXISTS private;
CREATE TABLE public.commercial_resource_policies (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 resource_type text NOT NULL CHECK(resource_type IN('pipeline','calendar','campaign','report','automation')),
 resource_id uuid NOT NULL,
 mode text NOT NULL DEFAULT 'admin' CHECK(mode IN('company','teams','users','admin','custom')),
 protect_values boolean NOT NULL DEFAULT false,
 updated_by uuid,updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(company_id,resource_type,resource_id)
);
CREATE TABLE public.commercial_resource_grants (
 company_id uuid NOT NULL,resource_type text NOT NULL,resource_id uuid NOT NULL,
 subject_type text NOT NULL CHECK(subject_type IN('user','team')),subject_id uuid NOT NULL,
 effect text NOT NULL CHECK(effect IN('allow','deny')),actions text[] NOT NULL,
 PRIMARY KEY(company_id,resource_type,resource_id,subject_type,subject_id,effect),
 FOREIGN KEY(company_id,resource_type,resource_id) REFERENCES public.commercial_resource_policies ON DELETE CASCADE,
 CHECK(cardinality(actions)>0 AND actions <@ ARRAY['view','view_opportunities','create','edit','delete','assign','move','export','view_values','view_stats','manage_automations','configure']::text[])
);
CREATE INDEX commercial_resource_grants_subject_idx ON public.commercial_resource_grants(company_id,subject_type,subject_id,resource_type,resource_id);
CREATE TABLE public.commercial_access_revisions (
 company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
 revision bigint NOT NULL DEFAULT 0,updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.commercial_resource_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 resource_type text NOT NULL,resource_id uuid NOT NULL,actor_id uuid,
 before_config jsonb,after_config jsonb,created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.commercial_opportunity_values (
 opportunity_id uuid PRIMARY KEY REFERENCES public.marketing_opportunities(id) ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 value numeric,updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX commercial_opportunity_values_company_idx ON public.commercial_opportunity_values(company_id,opportunity_id);
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['commercial_resource_policies','commercial_resource_grants','commercial_access_revisions','commercial_resource_audit','commercial_opportunity_values'] LOOP
  EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',t);
  EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
  EXECUTE format('CREATE POLICY service_only ON public.%I TO service_role USING(true) WITH CHECK(true)',t);
 END LOOP;
END $$;

-- A stable row lock also fences REPEATABLE READ snapshots at the first ACL
-- activation. Advisory locks alone do not refresh an already acquired snapshot.
CREATE TABLE private.commercial_access_serialization(company_id uuid PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,epoch bigint NOT NULL DEFAULT 0);
INSERT INTO private.commercial_access_serialization(company_id) SELECT id FROM public.companies;
ALTER TABLE private.commercial_access_serialization ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.commercial_access_serialization FROM PUBLIC,anon,authenticated;
GRANT ALL ON private.commercial_access_serialization TO service_role;
CREATE POLICY service_only ON private.commercial_access_serialization TO service_role USING(true) WITH CHECK(true);
CREATE FUNCTION private.commercial_company_created() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$ BEGIN INSERT INTO private.commercial_access_serialization(company_id) VALUES(NEW.id);RETURN NEW;END $$;
CREATE TRIGGER commercial_company_created AFTER INSERT ON public.companies FOR EACH ROW EXECUTE FUNCTION private.commercial_company_created();
CREATE FUNCTION private.commercial_member(p_actor uuid,p_company uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT p_actor IS NOT NULL AND p_company IS NOT NULL AND EXISTS(
 SELECT 1 FROM public.profiles p WHERE p.id=p_actor AND NOT coalesce(p.is_blocked,false) AND (
 p.company_id=p_company OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p_actor AND m.company_id=p_company AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now()))
 OR EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor AND r.role::text='super_admin')))
 AND EXISTS(SELECT 1 FROM public.companies c WHERE c.id=p_company)
$$;
CREATE FUNCTION private.commercial_admin(p_actor uuid,p_company uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT private.commercial_member(p_actor,p_company) AND (
 EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=p_actor AND r.role::text='super_admin') OR
 EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id WHERE p.id=p_actor AND p.company_id=p_company AND r.role::text='company_admin') OR
 EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=p_actor AND m.company_id=p_company AND m.access_role::text='company_admin' AND m.status='active' AND(m.expires_at IS NULL OR m.expires_at>now())))
$$;
CREATE FUNCTION private.commercial_resource_exists(p_company uuid,p_type text,p_id uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t text;ok boolean;
BEGIN
 IF p_company IS NULL OR p_id IS NULL THEN RETURN false;END IF;
 IF p_type='report' THEN RETURN p_id=p_company AND EXISTS(SELECT 1 FROM public.companies WHERE id=p_company);END IF;
 FOREACH t IN ARRAY CASE p_type WHEN 'pipeline' THEN ARRAY['marketing_pipelines'] WHEN 'calendar' THEN ARRAY['marketing_calendars'] WHEN 'automation' THEN ARRAY['automation_flows'] WHEN 'campaign' THEN ARRAY['meta_campaigns','email_campaigns','sms_campaigns','google_ads_campaigns','ai_campaigns_v2','internal_outbound_campaigns'] ELSE ARRAY[]::text[] END LOOP
  IF to_regclass('public.'||t) IS NOT NULL AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='company_id') THEN
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I WHERE id=$1 AND company_id=$2)',t) INTO ok USING p_id,p_company;
   IF ok THEN RETURN true;END IF;
  END IF;
 END LOOP;RETURN false;
END $$;
CREATE FUNCTION private.commercial_feature_enabled(p_company uuid,p_key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT coalesce(
 (SELECT o.is_enabled FROM public.company_feature_overrides o WHERE o.company_id=p_company AND o.feature_key=p_key AND(o.expires_at IS NULL OR o.expires_at>now()) LIMIT 1),
 (SELECT d.is_enabled FROM public.plan_feature_defaults d JOIN public.companies c ON c.subscription_plan_id=d.plan_id WHERE c.id=p_company AND d.feature_key=p_key LIMIT 1),
 (SELECT CASE WHEN s.slug=ANY(coalesce(f.plans_included,ARRAY[]::text[])) THEN true ELSE coalesce(f.default_value,false) END FROM public.platform_feature_flags f LEFT JOIN public.companies c ON c.id=p_company LEFT JOIN public.subscription_plans s ON s.id=c.subscription_plan_id WHERE f.key=p_key),false)
$$;
CREATE FUNCTION public.commercial_feature_enabled(p_company_id uuid,p_feature_key text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT private.commercial_system_writer() AND NOT private.commercial_member(auth.uid(),p_company_id) THEN RETURN false;END IF;
 RETURN private.commercial_feature_enabled(p_company_id,p_feature_key);
END $$;
CREATE FUNCTION private.commercial_module_allowed(p_actor uuid,p_company uuid,p_type text,p_action text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE read_perm text;write_perm text;detailed boolean;answer boolean;
BEGIN
 IF NOT private.commercial_member(p_actor,p_company) THEN RETURN false;END IF;
 IF private.commercial_admin(p_actor,p_company) THEN RETURN true;END IF;
 IF p_action='configure' THEN RETURN false;END IF;
 read_perm:=CASE p_type WHEN 'pipeline' THEN 'can_view_marketing_opportunities' WHEN 'calendar' THEN 'can_view_marketing_appointments' WHEN 'automation' THEN 'can_view_marketing_automations' WHEN 'report' THEN 'can_view_marketing_reports' ELSE 'can_view_marketing' END;
 write_perm:=CASE p_type WHEN 'pipeline' THEN 'can_edit_marketing_opportunities' WHEN 'calendar' THEN 'can_edit_marketing' WHEN 'automation' THEN 'can_view_marketing_automations' ELSE 'can_edit_marketing' END;
 SELECT coalesce(sp.permessi_dettagliati,false) INTO detailed FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=p_company;
 answer:=public.has_permission_for_company(p_actor,read_perm,p_company);
 IF p_type='automation' THEN answer:=answer OR public.has_permission_for_company(p_actor,'can_view_automazioni',p_company);END IF;
 IF p_type IN('pipeline','calendar') AND NOT coalesce(detailed,false) THEN answer:=answer OR public.has_permission_for_company(p_actor,'can_view_orders',p_company);END IF;
 IF p_action IN('create','edit','delete','assign','move','manage_automations') THEN
  answer:=answer AND public.has_permission_for_company(p_actor,write_perm,p_company) AND NOT EXISTS(SELECT 1 FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=p_company AND sp.sola_lettura);
 END IF;
 IF p_action='export' THEN answer:=answer AND public.has_permission_for_company(p_actor,'can_export_clients',p_company);END IF;
 RETURN coalesce(answer,false);
END $$;
CREATE FUNCTION private.commercial_principal_matches(p_actor uuid,p_company uuid,p_type text,p_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT (p_type='user' AND p_id=p_actor) OR(p_type='team' AND EXISTS(SELECT 1 FROM public.teams t LEFT JOIN public.team_members m ON m.team_id=t.id AND m.company_id=t.company_id WHERE t.id=p_id AND t.company_id=p_company AND(t.leader_id=p_actor OR m.user_id=p_actor))) $$;
CREATE FUNCTION private.commercial_decision(p_actor uuid,p_company uuid,p_type text,p_id uuid,p_action text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.commercial_resource_policies;matched boolean;reason text;allowed boolean;valid_actions text[]:=ARRAY['view','view_opportunities','create','edit','delete','assign','move','export','view_values','view_stats','manage_automations','configure'];
BEGIN
 IF p_action IS NULL OR p_type IS NULL OR NOT(p_action=ANY(valid_actions)) OR p_type NOT IN('pipeline','calendar','campaign','report','automation') THEN RETURN jsonb_build_object('allowed',false,'reason','invalid_action');END IF;
 IF NOT private.commercial_member(p_actor,p_company) THEN RETURN jsonb_build_object('allowed',false,'reason','tenant_denied');END IF;
 IF NOT private.commercial_resource_exists(p_company,p_type,p_id) THEN RETURN jsonb_build_object('allowed',false,'reason','resource_missing');END IF;
 IF private.commercial_admin(p_actor,p_company) THEN RETURN jsonb_build_object('allowed',true,'reason','admin');END IF;
 IF NOT private.commercial_module_allowed(p_actor,p_company,p_type,p_action) THEN RETURN jsonb_build_object('allowed',false,'reason','module_denied');END IF;
 IF p_type='pipeline' AND EXISTS(SELECT 1 FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=p_company AND cardinality(sp.pipeline_visibili)>0 AND NOT(p_id=ANY(sp.pipeline_visibili)) AND EXISTS(SELECT 1 FROM public.marketing_pipelines x WHERE x.company_id=p_company AND x.id=ANY(sp.pipeline_visibili))) THEN RETURN jsonb_build_object('allowed',false,'reason','legacy_pipeline_denied');END IF;
 SELECT * INTO p FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type=p_type AND resource_id=p_id;
 IF NOT FOUND THEN
 IF p_type='calendar' AND EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=p_id AND to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb) THEN RETURN jsonb_build_object('allowed',false,'reason','unconfigured_private_calendar');END IF;
 RETURN jsonb_build_object('allowed',true,'reason','allowed');END IF;
 IF NOT private.commercial_feature_enabled(p_company,'crm_advanced_access') THEN RETURN jsonb_build_object('allowed',false,'reason','feature_disabled');END IF;
 SELECT EXISTS(SELECT 1 FROM public.commercial_resource_grants g WHERE g.company_id=p_company AND g.resource_type=p_type AND g.resource_id=p_id AND g.effect='deny' AND('view'=ANY(g.actions) OR p_action=ANY(g.actions) OR(p_type='pipeline' AND p_action<>'view' AND 'view_opportunities'=ANY(g.actions))) AND private.commercial_principal_matches(p_actor,p_company,g.subject_type,g.subject_id)) INTO matched;
 IF matched THEN RETURN jsonb_build_object('allowed',false,'reason','explicit_deny');END IF;
 IF p.mode='admin' THEN RETURN jsonb_build_object('allowed',false,'reason','not_included');END IF;
 IF p_action<>'view' THEN
  IF NOT coalesce((private.commercial_decision(p_actor,p_company,p_type,p_id,'view')->>'allowed')::boolean,false) THEN RETURN private.commercial_decision(p_actor,p_company,p_type,p_id,'view');END IF;
  IF p_type='pipeline' AND p_action<>'view_opportunities' AND NOT coalesce((private.commercial_decision(p_actor,p_company,p_type,p_id,'view_opportunities')->>'allowed')::boolean,false) THEN RETURN private.commercial_decision(p_actor,p_company,p_type,p_id,'view_opportunities');END IF;
 END IF;
 IF p.mode='company' THEN RETURN jsonb_build_object('allowed',true,'reason','allowed');END IF;
 SELECT EXISTS(SELECT 1 FROM public.commercial_resource_grants g WHERE g.company_id=p_company AND g.resource_type=p_type AND g.resource_id=p_id AND g.effect='allow' AND p_action=ANY(g.actions) AND (p.mode='custom' OR(p.mode='users' AND g.subject_type='user') OR(p.mode='teams' AND g.subject_type='team')) AND private.commercial_principal_matches(p_actor,p_company,g.subject_type,g.subject_id)) INTO matched;
 RETURN jsonb_build_object('allowed',matched,'reason',CASE WHEN matched THEN 'allowed' ELSE 'not_included' END);
END $$;
CREATE FUNCTION public.commercial_can_access(p_company_id uuid,p_resource_type text,p_resource_id uuid,p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT coalesce((private.commercial_decision(auth.uid(),p_company_id,p_resource_type,p_resource_id,p_action)->>'allowed')::boolean,false) $$;
CREATE FUNCTION public.commercial_service_decision(p_actor_id uuid,p_company_id uuid,p_resource_type text,p_resource_id uuid,p_action text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT private.commercial_decision(p_actor_id,p_company_id,p_resource_type,p_resource_id,p_action) $$;
CREATE FUNCTION public.commercial_resource_decision(p_company_id uuid,p_resource_type text,p_resource_id uuid,p_action text,p_subject_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_subject_id IS NOT NULL AND p_subject_id<>auth.uid() AND NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative preview required' USING ERRCODE='42501';END IF;
 RETURN private.commercial_decision(coalesce(p_subject_id,auth.uid()),p_company_id,p_resource_type,p_resource_id,p_action);
END $$;
CREATE FUNCTION public.commercial_resource_config(p_company_id uuid,p_resource_type text,p_resource_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.commercial_resource_policies;g jsonb;
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 IF NOT private.commercial_resource_exists(p_company_id,p_resource_type,p_resource_id) THEN RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501';END IF;
 SELECT * INTO p FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type=p_resource_type AND resource_id=p_resource_id;
 SELECT coalesce(jsonb_agg(jsonb_build_object('subject_type',subject_type,'subject_id',subject_id,'effect',effect,'actions',actions) ORDER BY subject_type,subject_id,effect),'[]') INTO g FROM public.commercial_resource_grants WHERE company_id=p_company_id AND resource_type=p_resource_type AND resource_id=p_resource_id;
 RETURN jsonb_build_object('mode',coalesce(p.mode,'company'),'protect_values',coalesce(p.protect_values,false),'grants',g);
END $$;
CREATE FUNCTION private.commercial_opportunity_visible(p_actor uuid,p_company uuid,p_opportunity uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketing_opportunities;assigned_only boolean;
BEGIN
 SELECT * INTO o FROM public.marketing_opportunities WHERE id=p_opportunity AND company_id=p_company;
 IF NOT FOUND OR NOT private.commercial_member(p_actor,p_company) THEN RETURN false;END IF;
 IF private.commercial_admin(p_actor,p_company) THEN RETURN true;END IF;
 IF NOT private.commercial_module_allowed(p_actor,p_company,'pipeline','view_opportunities') THEN RETURN false;END IF;
 IF o.pipeline_id IS NOT NULL AND NOT coalesce((private.commercial_decision(p_actor,p_company,'pipeline',o.pipeline_id,'view_opportunities')->>'allowed')::boolean,false) THEN RETURN false;END IF;
 SELECT coalesce(sp.only_assigned,false) INTO assigned_only FROM public.staff_permissions sp WHERE sp.user_id=p_actor AND sp.company_id=p_company;
 RETURN NOT coalesce(assigned_only,false) OR coalesce(p_actor IN(o.assigned_to,o.call_center_id,o.follower_id),false) OR EXISTS(SELECT 1 FROM public.teams t JOIN public.team_members m ON m.team_id=t.id AND m.company_id=t.company_id WHERE t.company_id=p_company AND t.leader_id=p_actor AND m.user_id=o.assigned_to);
END $$;
CREATE FUNCTION private.commercial_actor_scope_allowed(p_actor_id uuid,p_company_id uuid,p_pipeline_id uuid,p_calendar_id uuid,p_opportunity_id uuid,p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF p_company_id IS NOT NULL AND NOT private.commercial_member(p_actor_id,p_company_id) THEN RETURN false;END IF;
 IF p_opportunity_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.marketing_opportunities WHERE id=p_opportunity_id AND company_id=p_company_id) THEN RETURN false;END IF;
 IF p_pipeline_id IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'pipeline',p_pipeline_id) THEN RETURN false;END IF;
 IF p_calendar_id IS NOT NULL AND NOT private.commercial_resource_exists(p_company_id,'calendar',p_calendar_id) THEN RETURN false;END IF;
 IF p_opportunity_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.commercial_resource_policies p JOIN public.marketing_opportunities o ON o.pipeline_id=p.resource_id AND o.company_id=p.company_id WHERE o.id=p_opportunity_id AND p.resource_type='pipeline') AND NOT private.commercial_opportunity_visible(p_actor_id,p_company_id,p_opportunity_id) THEN RETURN false;END IF;
 IF p_pipeline_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='pipeline' AND resource_id=p_pipeline_id) AND NOT coalesce((private.commercial_decision(p_actor_id,p_company_id,'pipeline',p_pipeline_id,CASE WHEN p_action='view' THEN 'view_opportunities' ELSE p_action END)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 IF p_calendar_id IS NOT NULL AND(EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='calendar' AND resource_id=p_calendar_id) OR EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=p_calendar_id AND to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb)) AND NOT coalesce((private.commercial_decision(p_actor_id,p_company_id,'calendar',p_calendar_id,p_action)->>'allowed')::boolean,false) THEN RETURN false;END IF;
 RETURN true;
END $$;
CREATE FUNCTION public.commercial_scope_access(p_company_id uuid,p_pipeline_id uuid,p_calendar_id uuid,p_opportunity_id uuid,p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT private.commercial_actor_scope_allowed(auth.uid(),p_company_id,p_pipeline_id,p_calendar_id,p_opportunity_id,p_action) $$;

CREATE FUNCTION public.commercial_opportunity_values(p_company_id uuid,p_opportunity_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT private.commercial_member(auth.uid(),p_company_id) THEN RETURN '[]';END IF;
 IF cardinality(p_opportunity_ids)>1000 THEN RAISE EXCEPTION 'Too many opportunities';END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'allowed',v.ok,'value',CASE WHEN v.ok THEN coalesce(s.value,o.value) ELSE NULL END)),'[]') INTO result
 FROM public.marketing_opportunities o LEFT JOIN public.commercial_opportunity_values s ON s.opportunity_id=o.id AND s.company_id=o.company_id
 CROSS JOIN LATERAL(SELECT o.pipeline_id IS NULL OR coalesce((private.commercial_decision(auth.uid(),p_company_id,'pipeline',o.pipeline_id,'view_values')->>'allowed')::boolean,false) AS ok) v
 WHERE o.company_id=p_company_id AND o.id=ANY(p_opportunity_ids) AND private.commercial_opportunity_visible(auth.uid(),p_company_id,o.id);
 RETURN result;
END $$;
CREATE FUNCTION private.commercial_value_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE protected boolean; previous_value numeric;
BEGIN
 SELECT coalesce(protect_values,false) INTO protected FROM public.commercial_resource_policies WHERE company_id=NEW.company_id AND resource_type='pipeline' AND resource_id=NEW.pipeline_id;
 IF NOT coalesce(protected,false) THEN
  IF TG_OP='UPDATE' AND NEW.value IS NULL THEN SELECT value INTO previous_value FROM public.commercial_opportunity_values WHERE opportunity_id=OLD.id AND company_id=OLD.company_id;NEW.value:=coalesce(previous_value,NEW.value);END IF;
  DELETE FROM public.commercial_opportunity_values WHERE opportunity_id=NEW.id AND company_id=NEW.company_id;
  RETURN NEW;
 END IF;
 IF NEW.value IS NOT NULL AND (TG_OP='INSERT' OR NEW.value IS DISTINCT FROM OLD.value OR NOT EXISTS(SELECT 1 FROM public.commercial_opportunity_values WHERE opportunity_id=NEW.id)) THEN
  IF NOT private.commercial_system_writer() AND pg_trigger_depth()<=1 AND ((TG_OP='INSERT' AND NEW.value<>0) OR(TG_OP='UPDATE' AND NEW.value IS DISTINCT FROM OLD.value)) AND NOT coalesce((private.commercial_decision(auth.uid(),NEW.company_id,'pipeline',NEW.pipeline_id,'view_values')->>'allowed')::boolean,false) THEN RAISE EXCEPTION 'Financial access required' USING ERRCODE='42501';END IF;
  INSERT INTO public.commercial_opportunity_values(opportunity_id,company_id,value) VALUES(NEW.id,NEW.company_id,NEW.value) ON CONFLICT(opportunity_id) DO UPDATE SET value=excluded.value,updated_at=now();
 END IF;
 NEW.value:=NULL;RETURN NEW;
END $$;
-- Deferred FK permits capture in the BEFORE INSERT trigger before parent exists.
ALTER TABLE public.commercial_opportunity_values DROP CONSTRAINT commercial_opportunity_values_opportunity_id_fkey;
ALTER TABLE public.commercial_opportunity_values ADD CONSTRAINT commercial_opportunity_values_opportunity_id_fkey FOREIGN KEY(opportunity_id) REFERENCES public.marketing_opportunities(id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED;
CREATE TRIGGER z_commercial_value_guard BEFORE INSERT OR UPDATE ON public.marketing_opportunities FOR EACH ROW EXECUTE FUNCTION private.commercial_value_guard();
CREATE FUNCTION public.commercial_set_opportunity_value(p_company_id uuid,p_opportunity_id uuid,p_value numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.marketing_opportunities;
BEGIN
 SELECT * INTO o FROM public.marketing_opportunities WHERE id=p_opportunity_id AND company_id=p_company_id FOR UPDATE;
 IF NOT FOUND OR NOT private.commercial_module_allowed(auth.uid(),p_company_id,'pipeline','edit') OR NOT private.commercial_opportunity_visible(auth.uid(),p_company_id,p_opportunity_id) OR(o.pipeline_id IS NOT NULL AND (NOT public.commercial_can_access(p_company_id,'pipeline',o.pipeline_id,'edit') OR NOT public.commercial_can_access(p_company_id,'pipeline',o.pipeline_id,'view_values'))) THEN RAISE EXCEPTION 'Financial access denied' USING ERRCODE='42501';END IF;
 UPDATE public.marketing_opportunities SET value=p_value WHERE id=p_opportunity_id AND company_id=p_company_id;
 IF EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type='pipeline' AND resource_id=o.pipeline_id AND protect_values) AND p_value IS NULL THEN UPDATE public.commercial_opportunity_values SET value=NULL,updated_at=now() WHERE opportunity_id=p_opportunity_id AND company_id=p_company_id;END IF;
 RETURN jsonb_build_object('id',p_opportunity_id,'value',p_value);
END $$;
CREATE FUNCTION public.commercial_save_resource_access(p_company_id uuid,p_resource_type text,p_resource_id uuid,p_config jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE previous jsonb;g jsonb;new_mode text;protect boolean;acts text[];new_revision bigint;
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 IF NOT private.commercial_resource_exists(p_company_id,p_resource_type,p_resource_id) THEN RAISE EXCEPTION 'Resource unavailable' USING ERRCODE='42501';END IF;
 IF NOT private.commercial_feature_enabled(p_company_id,'crm_advanced_access') THEN RAISE EXCEPTION 'Advanced commercial access is disabled' USING ERRCODE='42501';END IF;
 IF jsonb_typeof(p_config)<>'object' OR jsonb_typeof(coalesce(p_config->'grants','[]'))<>'array' OR jsonb_array_length(coalesce(p_config->'grants','[]'))>500 THEN RAISE EXCEPTION 'Invalid resource configuration';END IF;
 new_mode:=p_config->>'mode';IF new_mode IS NULL OR new_mode NOT IN('company','teams','users','admin','custom') THEN RAISE EXCEPTION 'Invalid visibility mode';END IF;
 -- A deny of financial visibility cannot be defeated by submitting protect_values=false.
 protect:=p_resource_type='pipeline' AND (coalesce((p_config->>'protect_values')::boolean,false) OR new_mode<>'company' OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(p_config->'grants','[]')) x WHERE x->>'effect'='deny' AND (x->'actions') ? 'view_values'));
 -- Readers lock the same company row in shared mode before their resource lock.
 UPDATE private.commercial_access_serialization SET epoch=epoch+1 WHERE company_id=p_company_id;
 -- Serialize configuration writers and ACL/money transitions for this resource.
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text||':'||p_resource_type||':'||p_resource_id::text,0));
 previous:=public.commercial_resource_config(p_company_id,p_resource_type,p_resource_id);
 INSERT INTO public.commercial_resource_policies(company_id,resource_type,resource_id,mode,protect_values,updated_by) VALUES(p_company_id,p_resource_type,p_resource_id,new_mode,protect,auth.uid()) ON CONFLICT(company_id,resource_type,resource_id) DO UPDATE SET mode=excluded.mode,protect_values=excluded.protect_values,updated_by=excluded.updated_by,updated_at=now();
 DELETE FROM public.commercial_resource_grants WHERE company_id=p_company_id AND resource_type=p_resource_type AND resource_id=p_resource_id;
 FOR g IN SELECT value FROM jsonb_array_elements(coalesce(p_config->'grants','[]')) LOOP
  IF g->>'subject_type' NOT IN('user','team') OR g->>'effect' NOT IN('allow','deny') OR jsonb_typeof(g->'actions')<>'array' THEN RAISE EXCEPTION 'Invalid principal grant';END IF;
  IF g->>'subject_type'='user' AND NOT private.commercial_member((g->>'subject_id')::uuid,p_company_id) THEN RAISE EXCEPTION 'Principal does not belong to this company' USING ERRCODE='42501';END IF;
  IF g->>'subject_type'='team' AND NOT EXISTS(SELECT 1 FROM public.teams WHERE id=(g->>'subject_id')::uuid AND company_id=p_company_id) THEN RAISE EXCEPTION 'Team does not belong to this company' USING ERRCODE='42501';END IF;
  SELECT array_agg(DISTINCT value) INTO acts FROM jsonb_array_elements_text(g->'actions');
  INSERT INTO public.commercial_resource_grants(company_id,resource_type,resource_id,subject_type,subject_id,effect,actions) VALUES(p_company_id,p_resource_type,p_resource_id,g->>'subject_type',(g->>'subject_id')::uuid,g->>'effect',acts);
 END LOOP;
 IF p_resource_type='pipeline' THEN
  IF protect THEN
   INSERT INTO public.commercial_opportunity_values(opportunity_id,company_id,value) SELECT id,company_id,value FROM public.marketing_opportunities WHERE company_id=p_company_id AND pipeline_id=p_resource_id AND value IS NOT NULL ON CONFLICT(opportunity_id) DO UPDATE SET value=excluded.value,updated_at=now();
   UPDATE public.marketing_opportunities SET value=NULL WHERE company_id=p_company_id AND pipeline_id=p_resource_id AND value IS NOT NULL;
  ELSE
   UPDATE public.marketing_opportunities o SET value=s.value FROM public.commercial_opportunity_values s WHERE o.id=s.opportunity_id AND o.company_id=p_company_id AND o.pipeline_id=p_resource_id;
   DELETE FROM public.commercial_opportunity_values s USING public.marketing_opportunities o WHERE o.id=s.opportunity_id AND o.company_id=p_company_id AND o.pipeline_id=p_resource_id;
  END IF;
 END IF;
 INSERT INTO public.commercial_access_revisions(company_id,revision) VALUES(p_company_id,1) ON CONFLICT(company_id) DO UPDATE SET revision=public.commercial_access_revisions.revision+1,updated_at=now() RETURNING revision INTO new_revision;
 INSERT INTO public.commercial_resource_audit(company_id,resource_type,resource_id,actor_id,before_config,after_config) VALUES(p_company_id,p_resource_type,p_resource_id,auth.uid(),previous,public.commercial_resource_config(p_company_id,p_resource_type,p_resource_id));
 RETURN public.commercial_resource_config(p_company_id,p_resource_type,p_resource_id)||jsonb_build_object('revision',new_revision);
END $$;
CREATE FUNCTION public.commercial_capabilities(p_company_id uuid,p_resource_type text,p_resource_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE id uuid;action text;item jsonb;resources jsonb:='[]';protected boolean;epoch bigint;
BEGIN
 IF NOT private.commercial_member(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Company access denied' USING ERRCODE='42501';END IF;
 IF cardinality(p_resource_ids)>1000 THEN RAISE EXCEPTION 'Too many resources';END IF;
 SELECT revision INTO epoch FROM public.commercial_access_revisions WHERE company_id=p_company_id;
 FOREACH id IN ARRAY coalesce(p_resource_ids,ARRAY[]::uuid[]) LOOP
  item:='{}';FOREACH action IN ARRAY ARRAY['view','view_opportunities','create','edit','delete','assign','move','export','view_values','view_stats','manage_automations','configure'] LOOP item:=item||jsonb_build_object(action,public.commercial_can_access(p_company_id,p_resource_type,id,action));END LOOP;
  SELECT protect_values INTO protected FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type=p_resource_type AND resource_id=id;
  resources:=resources||jsonb_build_array(jsonb_build_object('id',id,'actions',item,'protect_values',coalesce((item->>'view')::boolean,false) AND coalesce(protected,false)));
 END LOOP;
 RETURN jsonb_build_object('revision',coalesce(epoch,0),'resources',resources);
END $$;
CREATE FUNCTION public.commercial_subject_capabilities(p_company_id uuid,p_subject_id uuid,p_resource_type text,p_resource_ids uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE id uuid;action text;item jsonb;resources jsonb:='[]';protected boolean;epoch bigint;
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative preview required' USING ERRCODE='42501';END IF;
 IF cardinality(p_resource_ids)>1000 OR NOT private.commercial_member(p_subject_id,p_company_id) THEN RAISE EXCEPTION 'Invalid preview subject or resources' USING ERRCODE='42501';END IF;
 SELECT revision INTO epoch FROM public.commercial_access_revisions WHERE company_id=p_company_id;
 FOREACH id IN ARRAY coalesce(p_resource_ids,ARRAY[]::uuid[]) LOOP
  item:='{}';FOREACH action IN ARRAY ARRAY['view','view_opportunities','create','edit','delete','assign','move','export','view_values','view_stats','manage_automations','configure'] LOOP item:=item||jsonb_build_object(action,coalesce((private.commercial_decision(p_subject_id,p_company_id,p_resource_type,id,action)->>'allowed')::boolean,false));END LOOP;
  SELECT protect_values INTO protected FROM public.commercial_resource_policies WHERE company_id=p_company_id AND resource_type=p_resource_type AND resource_id=id;
  resources:=resources||jsonb_build_array(jsonb_build_object('id',id,'actions',item,'protect_values',coalesce(protected,false)));
 END LOOP;RETURN jsonb_build_object('revision',coalesce(epoch,0),'resources',resources);
END $$;
CREATE FUNCTION public.commercial_resource_inventory(p_company_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE t text;kind text;part jsonb;result jsonb:='[]';
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 FOREACH t IN ARRAY ARRAY['marketing_pipelines','marketing_calendars','automation_flows','meta_campaigns','email_campaigns','sms_campaigns','google_ads_campaigns','ai_campaigns_v2','internal_outbound_campaigns'] LOOP
  IF to_regclass('public.'||t) IS NULL OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='company_id') THEN CONTINUE;END IF;
  kind:=CASE t WHEN 'marketing_pipelines' THEN 'pipeline' WHEN 'marketing_calendars' THEN 'calendar' WHEN 'automation_flows' THEN 'automation' ELSE 'campaign' END;
  EXECUTE format('SELECT coalesce(jsonb_agg(jsonb_build_object(''resource_type'',$1,''resource_id'',r.id,''name'',coalesce(to_jsonb(r)->>''name'',to_jsonb(r)->>''nome'',r.id::text))),''[]''::jsonb) FROM public.%I r WHERE r.company_id=$2',t) INTO part USING kind,p_company_id;
  result:=result||part;
 END LOOP;
 RETURN result||jsonb_build_array(jsonb_build_object('resource_type','report','resource_id',p_company_id,'name','Confronto canali commerciali'));
END $$;

CREATE FUNCTION private.commercial_system_writer() RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$ SELECT current_setting('role',true) IN('service_role','postgres','supabase_admin') OR(coalesce(current_setting('role',true),'none') IN('none','') AND session_user::text IN('postgres','supabase_admin')) $$;
CREATE FUNCTION private.commercial_uuid(p_value text) RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$ BEGIN IF p_value IS NULL OR p_value='' THEN RETURN NULL;END IF;IF p_value !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'Invalid commercial scope identifier';END IF;RETURN p_value::uuid;END $$;
CREATE FUNCTION private.commercial_scope_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb:=to_jsonb(NEW);old_doc jsonb;scope jsonb;company uuid;opp uuid;cal uuid;pipe uuid;derived_pipe uuid;source_company uuid;app uuid;parent jsonb;is_system boolean:=private.commercial_system_writer();
BEGIN
 IF TG_OP='UPDATE' THEN old_doc:=to_jsonb(OLD);END IF;
 scope:=coalesce(d->'metadata'->'_commercial_scope',d->'payload'->'_commercial_scope',d->'context_json'->'_commercial_scope',d->'context_json'->'payload'->'_commercial_scope',d->'input_json'->'payload'->'_commercial_scope',d->'trigger_data'->'payload'->'_commercial_scope',d->'config_json'->'_commercial_scope','{}');
 company:=private.commercial_uuid(d->>'company_id');
 opp:=coalesce(private.commercial_uuid(d->>'opportunity_id'),private.commercial_uuid(d->>'commercial_opportunity_id'),private.commercial_uuid(scope->>'opportunity_id'),private.commercial_uuid(d->'metadata'->>'opportunity_id'));
 cal:=coalesce(private.commercial_uuid(d->>'calendar_id'),private.commercial_uuid(scope->>'calendar_id'),private.commercial_uuid(d->>'commercial_calendar_id'));
 pipe:=coalesce(private.commercial_uuid(d->>'pipeline_id'),private.commercial_uuid(scope->>'pipeline_id'),private.commercial_uuid(d->>'commercial_pipeline_id'));
 app:=coalesce(private.commercial_uuid(d->>'appointment_id'),private.commercial_uuid(d->'metadata'->>'appointment_id'),CASE WHEN d->>'entity_type'='appointment' THEN private.commercial_uuid(d->>'entity_id') ELSE NULL END);
 IF opp IS NULL AND d->>'entity_type' IN('opportunity','marketing_opportunity') THEN opp:=private.commercial_uuid(d->>'entity_id');END IF;
 IF app IS NOT NULL THEN
  SELECT to_jsonb(a) INTO parent FROM public.appointments a WHERE a.id=app;
  IF parent IS NULL THEN RAISE EXCEPTION 'Commercial appointment unavailable' USING ERRCODE='42501';END IF;
  source_company:=(parent->>'company_id')::uuid;IF company IS NOT NULL AND source_company<>company THEN RAISE EXCEPTION 'Cross-company appointment' USING ERRCODE='42501';END IF;company:=source_company;
  opp:=coalesce(opp,private.commercial_uuid(parent->>'opportunity_id'),private.commercial_uuid(parent->>'commercial_opportunity_id'));
  cal:=coalesce(cal,private.commercial_uuid(parent->>'calendar_id'),private.commercial_uuid(parent->>'commercial_calendar_id'));
  pipe:=coalesce(pipe,private.commercial_uuid(parent->>'commercial_pipeline_id'));
 END IF;
 IF opp IS NOT NULL THEN
  SELECT o.company_id,o.pipeline_id INTO source_company,derived_pipe FROM public.marketing_opportunities o WHERE o.id=opp;
  IF NOT FOUND OR(company IS NOT NULL AND company<>source_company) THEN RAISE EXCEPTION 'Commercial opportunity unavailable' USING ERRCODE='42501';END IF;company:=source_company;
  IF pipe IS NOT NULL AND pipe IS DISTINCT FROM derived_pipe AND(TG_OP='INSERT' OR d->>'commercial_pipeline_id' IS DISTINCT FROM old_doc->>'commercial_pipeline_id') THEN RAISE EXCEPTION 'Scope does not match opportunity' USING ERRCODE='42501';END IF;
  pipe:=derived_pipe;
 END IF;
 IF cal IS NOT NULL THEN
  SELECT to_jsonb(c) INTO parent FROM public.marketing_calendars c WHERE c.id=cal;
  IF parent IS NULL OR(company IS NOT NULL AND company<>(parent->>'company_id')::uuid) THEN RAISE EXCEPTION 'Commercial calendar unavailable' USING ERRCODE='42501';END IF;company:=(parent->>'company_id')::uuid;
  derived_pipe:=private.commercial_uuid(parent->>'booking_pipeline_id');
  IF derived_pipe IS NOT NULL THEN
   IF pipe IS NOT NULL AND pipe<>derived_pipe THEN RAISE EXCEPTION 'Scope does not match calendar' USING ERRCODE='42501';END IF;pipe:=derived_pipe;
  END IF;
 END IF;
 IF pipe IS NOT NULL AND NOT private.commercial_resource_exists(company,'pipeline',pipe) THEN RAISE EXCEPTION 'Commercial pipeline unavailable' USING ERRCODE='42501';END IF;
 IF TG_OP='UPDATE' AND NOT is_system THEN
  IF(old_doc->>'commercial_pipeline_id' IS NOT NULL AND d->>'commercial_pipeline_id' IS NULL) OR(old_doc->>'commercial_calendar_id' IS NOT NULL AND d->>'commercial_calendar_id' IS NULL) OR(old_doc->>'commercial_opportunity_id' IS NOT NULL AND d->>'commercial_opportunity_id' IS NULL) THEN RAISE EXCEPTION 'Commercial scope cannot be erased' USING ERRCODE='42501';END IF;
  IF NOT private.commercial_actor_scope_allowed(auth.uid(),private.commercial_uuid(old_doc->>'company_id'),private.commercial_uuid(old_doc->>'commercial_pipeline_id'),private.commercial_uuid(old_doc->>'commercial_calendar_id'),private.commercial_uuid(old_doc->>'commercial_opportunity_id'),'edit') THEN RAISE EXCEPTION 'Commercial source scope denied' USING ERRCODE='42501';END IF;
 END IF;
 IF NOT is_system AND NOT private.commercial_actor_scope_allowed(auth.uid(),company,pipe,cal,opp,'edit') THEN RAISE EXCEPTION 'Commercial scope denied' USING ERRCODE='42501';END IF;
 NEW:=jsonb_populate_record(NEW,jsonb_build_object('company_id',company,'commercial_pipeline_id',pipe,'commercial_calendar_id',cal,'commercial_opportunity_id',opp));RETURN NEW;
END $$;
CREATE FUNCTION private.commercial_opportunity_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE old_p uuid;new_p uuid;company uuid;
BEGIN
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=NEW.company_id FOR SHARE;
 IF NEW.pipeline_id IS NOT NULL THEN PERFORM pg_advisory_xact_lock_shared(hashtextextended(NEW.company_id::text||':pipeline:'||NEW.pipeline_id::text,0));END IF;
 IF TG_OP='UPDATE' AND OLD.pipeline_id IS NOT NULL AND OLD.pipeline_id IS DISTINCT FROM NEW.pipeline_id THEN PERFORM pg_advisory_xact_lock_shared(hashtextextended(OLD.company_id::text||':pipeline:'||OLD.pipeline_id::text,0));END IF;
 IF private.commercial_system_writer() THEN RETURN NEW;END IF;
 company:=NEW.company_id;new_p:=NEW.pipeline_id;IF TG_OP='UPDATE' THEN old_p:=OLD.pipeline_id;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE resource_type='pipeline' AND((company_id=company AND resource_id=new_p) OR(TG_OP='UPDATE' AND company_id=OLD.company_id AND resource_id=old_p))) THEN RETURN NEW;END IF;
 IF TG_OP='INSERT' THEN
  IF NOT public.commercial_can_access(company,'pipeline',new_p,'create') THEN RAISE EXCEPTION 'Opportunity creation denied' USING ERRCODE='42501';END IF;
 ELSE
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN RAISE EXCEPTION 'Opportunity company cannot change' USING ERRCODE='42501';END IF;
  IF NEW.pipeline_id IS DISTINCT FROM OLD.pipeline_id AND EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company AND resource_type='pipeline' AND resource_id=old_p AND protect_values) AND NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=company AND resource_type='pipeline' AND resource_id=new_p AND protect_values) AND NOT public.commercial_can_access(company,'pipeline',old_p,'view_values') THEN RAISE EXCEPTION 'Cannot expose hidden financial values by moving opportunity' USING ERRCODE='42501';END IF;
  IF NEW.pipeline_id IS DISTINCT FROM OLD.pipeline_id OR NEW.stage_id IS DISTINCT FROM OLD.stage_id THEN
   IF(old_p IS NOT NULL AND NOT public.commercial_can_access(company,'pipeline',old_p,'move')) OR(new_p IS NOT NULL AND NOT public.commercial_can_access(company,'pipeline',new_p,'move')) THEN RAISE EXCEPTION 'Opportunity move denied' USING ERRCODE='42501';END IF;
  END IF;
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to OR NEW.call_center_id IS DISTINCT FROM OLD.call_center_id OR NEW.follower_id IS DISTINCT FROM OLD.follower_id THEN
   IF NOT public.commercial_can_access(company,'pipeline',coalesce(old_p,new_p),'assign') THEN RAISE EXCEPTION 'Opportunity assignment denied' USING ERRCODE='42501';END IF;
  END IF;
  IF(to_jsonb(NEW)-ARRAY['pipeline_id','stage_id','assigned_to','call_center_id','follower_id','updated_at','stage_changed_at']) IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['pipeline_id','stage_id','assigned_to','call_center_id','follower_id','updated_at','stage_changed_at']) AND NOT public.commercial_can_access(company,'pipeline',coalesce(old_p,new_p),'edit') THEN RAISE EXCEPTION 'Opportunity edit denied' USING ERRCODE='42501';END IF;
 END IF;RETURN NEW;
END $$;
CREATE TRIGGER a_commercial_opportunity_guard BEFORE INSERT OR UPDATE ON public.marketing_opportunities FOR EACH ROW EXECUTE FUNCTION private.commercial_opportunity_guard();

CREATE FUNCTION private.commercial_resource_fence(p_company uuid,p_type text,p_id uuid,p_action text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$ SELECT (NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies WHERE company_id=p_company AND resource_type=p_type AND resource_id=p_id) AND NOT(p_type='calendar' AND EXISTS(SELECT 1 FROM public.marketing_calendars c WHERE c.id=p_id AND to_jsonb(c)->'booking_settings' IS NOT NULL AND to_jsonb(c)->'booking_settings'<>'null'::jsonb))) OR coalesce((private.commercial_decision(auth.uid(),p_company,p_type,p_id,p_action)->>'allowed')::boolean,false) $$;
CREATE FUNCTION public.commercial_row_access(p_company_id uuid,p_row jsonb,p_action text DEFAULT 'view') RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE comp uuid:=p_company_id;pipe uuid;cal uuid;opp uuid;app uuid;parent jsonb;scope jsonb;parent_comp uuid;derived_pipe uuid;
BEGIN
 scope:=coalesce(p_row->'metadata'->'_commercial_scope',p_row->'payload'->'_commercial_scope',p_row->'context_json'->'_commercial_scope',p_row->'context_json'->'payload'->'_commercial_scope',p_row->'input_json'->'payload'->'_commercial_scope',p_row->'trigger_data'->'payload'->'_commercial_scope','{}');
 pipe:=coalesce(private.commercial_uuid(p_row->>'commercial_pipeline_id'),private.commercial_uuid(scope->>'pipeline_id'));
 cal:=coalesce(private.commercial_uuid(p_row->>'calendar_id'),private.commercial_uuid(p_row->>'commercial_calendar_id'),private.commercial_uuid(scope->>'calendar_id'));
 opp:=coalesce(private.commercial_uuid(p_row->>'opportunity_id'),private.commercial_uuid(p_row->>'commercial_opportunity_id'),private.commercial_uuid(scope->>'opportunity_id'));
 app:=coalesce(private.commercial_uuid(p_row->>'appointment_id'),private.commercial_uuid(p_row->'metadata'->>'appointment_id'),CASE WHEN p_row->>'entity_type'='appointment' THEN private.commercial_uuid(p_row->>'entity_id') ELSE NULL END);
 IF opp IS NULL AND p_row->>'entity_type' IN('opportunity','marketing_opportunity') THEN opp:=private.commercial_uuid(p_row->>'entity_id');END IF;
 IF app IS NOT NULL THEN SELECT to_jsonb(a) INTO parent FROM public.appointments a WHERE a.id=app;IF parent IS NOT NULL THEN parent_comp:=(parent->>'company_id')::uuid;IF comp IS NOT NULL AND comp<>parent_comp THEN RETURN false;END IF;comp:=parent_comp;pipe:=coalesce(pipe,private.commercial_uuid(parent->>'commercial_pipeline_id'));cal:=coalesce(cal,private.commercial_uuid(parent->>'calendar_id'),private.commercial_uuid(parent->>'commercial_calendar_id'));opp:=coalesce(opp,private.commercial_uuid(parent->>'opportunity_id'),private.commercial_uuid(parent->>'commercial_opportunity_id'));END IF;END IF;
 IF opp IS NOT NULL THEN SELECT o.company_id,o.pipeline_id INTO parent_comp,derived_pipe FROM public.marketing_opportunities o WHERE o.id=opp;IF FOUND THEN IF comp IS DISTINCT FROM parent_comp THEN RETURN false;END IF;pipe:=derived_pipe;END IF;END IF;
 IF cal IS NOT NULL THEN SELECT to_jsonb(c) INTO parent FROM public.marketing_calendars c WHERE c.id=cal;IF parent IS NOT NULL THEN IF comp IS DISTINCT FROM (parent->>'company_id')::uuid THEN RETURN false;END IF;pipe:=coalesce(pipe,private.commercial_uuid(parent->>'booking_pipeline_id'));END IF;END IF;
 RETURN private.commercial_actor_scope_allowed(auth.uid(),comp,pipe,cal,opp,p_action);
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $$;
-- Restrictive policies only add a fence to configured resources; old grants remain authoritative.
CREATE POLICY commercial_pipeline_access ON public.marketing_pipelines AS RESTRICTIVE FOR SELECT TO authenticated USING(private.commercial_resource_fence(company_id,'pipeline',id,'view'));
CREATE POLICY commercial_pipeline_update ON public.marketing_pipelines AS RESTRICTIVE FOR UPDATE TO authenticated USING(private.commercial_resource_fence(company_id,'pipeline',id,'configure')) WITH CHECK(private.commercial_resource_fence(company_id,'pipeline',id,'configure'));
CREATE POLICY commercial_pipeline_delete ON public.marketing_pipelines AS RESTRICTIVE FOR DELETE TO authenticated USING(private.commercial_resource_fence(company_id,'pipeline',id,'configure'));
CREATE POLICY commercial_opportunity_access ON public.marketing_opportunities AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_scope_access(company_id,pipeline_id,NULL,id));
CREATE POLICY commercial_opportunity_insert ON public.marketing_opportunities AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(private.commercial_resource_fence(company_id,'pipeline',pipeline_id,'create'));
CREATE POLICY commercial_opportunity_update ON public.marketing_opportunities AS RESTRICTIVE FOR UPDATE TO authenticated USING(public.commercial_scope_access(company_id,pipeline_id,NULL,id)) WITH CHECK(public.commercial_scope_access(company_id,pipeline_id,NULL,id));
CREATE POLICY commercial_opportunity_delete ON public.marketing_opportunities AS RESTRICTIVE FOR DELETE TO authenticated USING(private.commercial_resource_fence(company_id,'pipeline',pipeline_id,'delete'));
CREATE POLICY commercial_stage_access ON public.marketing_pipeline_stages AS RESTRICTIVE FOR SELECT TO authenticated USING(public.commercial_scope_access(company_id,pipeline_id,NULL,NULL));
CREATE POLICY commercial_stage_insert ON public.marketing_pipeline_stages AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK(private.commercial_resource_fence(company_id,'pipeline',pipeline_id,'configure'));
CREATE POLICY commercial_stage_update ON public.marketing_pipeline_stages AS RESTRICTIVE FOR UPDATE TO authenticated USING(private.commercial_resource_fence(company_id,'pipeline',pipeline_id,'configure')) WITH CHECK(private.commercial_resource_fence(company_id,'pipeline',pipeline_id,'configure'));
CREATE POLICY commercial_stage_delete ON public.marketing_pipeline_stages AS RESTRICTIVE FOR DELETE TO authenticated USING(private.commercial_resource_fence(company_id,'pipeline',pipeline_id,'configure'));
CREATE POLICY commercial_calendar_access ON public.marketing_calendars AS RESTRICTIVE FOR SELECT TO authenticated USING(private.commercial_resource_fence(company_id,'calendar',id,'view'));
CREATE POLICY commercial_calendar_update ON public.marketing_calendars AS RESTRICTIVE FOR UPDATE TO authenticated USING(private.commercial_resource_fence(company_id,'calendar',id,'configure')) WITH CHECK(private.commercial_resource_fence(company_id,'calendar',id,'configure'));
CREATE POLICY commercial_calendar_delete ON public.marketing_calendars AS RESTRICTIVE FOR DELETE TO authenticated USING(private.commercial_resource_fence(company_id,'calendar',id,'configure'));
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['marketing_contacts','appointments','marketing_opportunity_stage_history','marketing_opportunity_notes','marketing_contact_notes','marketing_contact_activities','marketing_opportunity_field_values','marketing_documents','tasks','quotes','orders','surveys','contact_messages','email_logs','sms_logs','whatsapp_messages','company_openwa_messages','company_openwa_jobs','automation_flows','automation_queue','automation_execution_log','flow_execution_runs','automation_trigger_events','notifications','email_outbox','email_inbox','call_logs','human_call_logs','outreach_enrollments','outreach_send_queue','outreach_replies'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN CONTINUE;END IF;
  IF t='notifications' THEN EXECUTE 'ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS company_id uuid';END IF;
  IF NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='company_id') THEN CONTINUE;END IF;
  EXECUTE format('ALTER TABLE public.%I ADD COLUMN commercial_pipeline_id uuid,ADD COLUMN commercial_calendar_id uuid,ADD COLUMN commercial_opportunity_id uuid',t);
  EXECUTE format('CREATE INDEX %I ON public.%I(company_id,commercial_pipeline_id,commercial_calendar_id)', 'commercial_scope_'||t,t);
  EXECUTE format('CREATE TRIGGER a_commercial_scope_guard BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_scope_guard()',t);
  EXECUTE format('CREATE POLICY commercial_child_scope ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING(public.commercial_row_access(company_id,to_jsonb(%I))) WITH CHECK(public.commercial_row_access(company_id,to_jsonb(%I)))',t,t,t);
  EXECUTE format('CREATE POLICY commercial_child_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING(public.commercial_row_access(company_id,to_jsonb(%I),''delete''))',t,t);
 END LOOP;
END $$;
-- Campaigns and automation definitions have their own ACL in addition to parent scope.
DO $$DECLARE t text;kind text;edit_action text;BEGIN
 FOREACH t IN ARRAY ARRAY['automation_flows','meta_campaigns','email_campaigns','sms_campaigns','google_ads_campaigns','ai_campaigns_v2','internal_outbound_campaigns'] LOOP
  IF to_regclass('public.'||t) IS NULL OR NOT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=t AND column_name='company_id') THEN CONTINUE;END IF;
  kind:=CASE WHEN t='automation_flows' THEN 'automation' ELSE 'campaign' END;edit_action:=CASE WHEN kind='automation' THEN 'manage_automations' ELSE 'edit' END;
  EXECUTE format('CREATE POLICY commercial_definition_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(private.commercial_resource_fence(company_id,%L,id,''view''))',t,kind);
  EXECUTE format('CREATE POLICY commercial_definition_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING(private.commercial_resource_fence(company_id,%L,id,%L) AND private.commercial_resource_fence(company_id,%L,id,''edit'')) WITH CHECK(private.commercial_resource_fence(company_id,%L,id,%L) AND private.commercial_resource_fence(company_id,%L,id,''edit''))',t,kind,edit_action,kind,kind,edit_action,kind);
  EXECUTE format('CREATE POLICY commercial_definition_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING(private.commercial_resource_fence(company_id,%L,id,''delete''))',t,kind);
 END LOOP;
END $$;
GRANT SELECT ON public.commercial_access_revisions TO authenticated;
CREATE POLICY revision_members ON public.commercial_access_revisions FOR SELECT TO authenticated USING(private.commercial_member(auth.uid(),company_id));
DO $$BEGIN
 IF EXISTS(SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
  IF NOT EXISTS(SELECT 1 FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='commercial_access_revisions') THEN ALTER PUBLICATION supabase_realtime ADD TABLE public.commercial_access_revisions;END IF;
 END IF;
END $$;
INSERT INTO public.platform_feature_flags(key,name,category,default_value,plans_included,icon,sort_order) VALUES
 ('crm_advanced_access','Permessi avanzati risorse commerciali','addon',false,'{}','Shield',801),
 ('crm_public_calendars','Calendari pubblici','addon',false,'{}','Calendar',802),
 ('crm_self_booking','Prenotazioni autonome','addon',false,'{}','Calendar',803),
 ('crm_private_calendars','Calendari riservati','addon',false,'{}','Lock',804),
 ('crm_advanced_attribution','Attribuzione commerciale avanzata','addon',false,'{}','ChartLine',805),
 ('crm_channel_analytics','Confronto canali commerciali','addon',false,'{}','ChartLine',806),
 ('crm_booking_branding','Personalizzazione prenotazioni','addon',false,'{}','Palette',807),
 ('crm_multiple_google_calendars','Calendari Google multipli','addon',false,'{}','Calendar',808)
ON CONFLICT(key) DO NOTHING;
CREATE FUNCTION public.commercial_create_pipeline(p_company_id uuid,p_name text,p_stages jsonb,p_config jsonb DEFAULT '{"mode":"admin","grants":[],"protect_values":true}'::jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE created uuid;stage jsonb;position integer:=0;config jsonb;
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) OR NOT private.commercial_feature_enabled(p_company_id,'crm_advanced_access') THEN RAISE EXCEPTION 'Administrative access and feature required' USING ERRCODE='42501';END IF;
 IF p_name IS NULL OR p_stages IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 160 OR jsonb_typeof(p_stages)<>'array' OR jsonb_array_length(p_stages) NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid pipeline definition';END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(p_stages) x GROUP BY lower(btrim(x->>'name')) HAVING count(*)>1) THEN RAISE EXCEPTION 'Duplicate stage names';END IF;
 INSERT INTO public.marketing_pipelines(company_id,name,position) VALUES(p_company_id,btrim(p_name),coalesce((SELECT max(p.position)+1 FROM public.marketing_pipelines p WHERE p.company_id=p_company_id),0)) RETURNING id INTO created;
 FOR stage IN SELECT value FROM jsonb_array_elements(p_stages) LOOP
  IF stage->>'name' IS NULL OR length(btrim(stage->>'name')) NOT BETWEEN 1 AND 160 OR(stage->>'auto_status' IS NOT NULL AND stage->>'auto_status' NOT IN('won','lost','abandoned','open')) THEN RAISE EXCEPTION 'Invalid pipeline stage';END IF;
  INSERT INTO public.marketing_pipeline_stages(company_id,pipeline_id,name,position,auto_status) VALUES(p_company_id,created,btrim(stage->>'name'),position,stage->>'auto_status');position:=position+1;
 END LOOP;
 config:=public.commercial_save_resource_access(p_company_id,'pipeline',created,p_config);
 RETURN jsonb_build_object('id',created,'revision',config->'revision');
END $$;
CREATE FUNCTION public.commercial_resource_audit_log(p_company_id uuid,p_limit integer DEFAULT 100) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT private.commercial_admin(auth.uid(),p_company_id) THEN RAISE EXCEPTION 'Administrative access required' USING ERRCODE='42501';END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]') INTO result FROM(SELECT id,resource_type,resource_id,actor_id,before_config,after_config,created_at FROM public.commercial_resource_audit WHERE company_id=p_company_id ORDER BY created_at DESC LIMIT greatest(1,least(p_limit,500))) x;RETURN result;
END $$;
CREATE FUNCTION private.commercial_epoch_changed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d jsonb;old_d jsonb;company uuid;actor uuid;
BEGIN
 IF TG_OP='DELETE' THEN d:=to_jsonb(OLD);ELSE d:=to_jsonb(NEW);END IF;IF TG_OP='UPDATE' THEN old_d:=to_jsonb(OLD);END IF;
 actor:=coalesce(private.commercial_uuid(d->>'user_id'),CASE WHEN TG_TABLE_NAME='profiles' THEN private.commercial_uuid(d->>'id') ELSE NULL END);
 FOR company IN SELECT DISTINCT id FROM(SELECT private.commercial_uuid(d->>'company_id') id UNION SELECT private.commercial_uuid(old_d->>'company_id') UNION SELECT p.company_id FROM public.profiles p WHERE p.id=actor UNION SELECT m.company_id FROM public.multi_company_access m WHERE m.user_id=actor) candidates WHERE id IS NOT NULL LOOP
  INSERT INTO public.commercial_access_revisions(company_id,revision) SELECT company,1 FROM public.companies WHERE id=company ON CONFLICT(company_id) DO UPDATE SET revision=public.commercial_access_revisions.revision+1,updated_at=now();
 END LOOP;RETURN NULL;
END $$;
DO $$ DECLARE t text;BEGIN
 FOREACH t IN ARRAY ARRAY['staff_permissions','teams','team_members','multi_company_access','user_roles'] LOOP
  EXECUTE format('CREATE TRIGGER commercial_membership_epoch AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.commercial_epoch_changed()',t);
 END LOOP;
 CREATE TRIGGER commercial_profile_epoch AFTER UPDATE OF is_blocked,company_id ON public.profiles FOR EACH ROW EXECUTE FUNCTION private.commercial_epoch_changed();
END $$;
-- Keep private evaluators out of the public RPC surface. Explicit actor entrypoint is service-only.
DO $$ DECLARE f record;BEGIN
 FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname LIKE 'commercial_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.signature);END LOOP;
 FOR f IN SELECT p.oid::regprocedure AS signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname LIKE 'commercial_%' LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,anon,authenticated',f.signature);IF f.signature::text NOT LIKE '%commercial_service_decision(%' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated,service_role',f.signature);ELSE EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',f.signature);END IF;END LOOP;
END $$;
-- Revision RLS uses this actor-bound membership predicate only; no business DTO.
GRANT USAGE ON SCHEMA private TO authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.commercial_member(uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.commercial_resource_fence(uuid,text,uuid,text) TO authenticated;
