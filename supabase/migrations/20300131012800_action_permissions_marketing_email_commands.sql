-- Campaign scheduling provenance binds background delivery to the verified
-- actor. Existing untracked system campaigns keep their native pipeline.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE private.authorization_marketing_campaign_origins(
 campaign_id uuid PRIMARY KEY REFERENCES public.email_campaigns(id)ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES public.companies(id)ON DELETE CASCADE,
 actor_id uuid NOT NULL,
 requires_grant boolean NOT NULL DEFAULT true,
 scheduled_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE private.authorization_marketing_campaign_origins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_marketing_campaign_origins FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_marketing_campaign_source(_company uuid,_id uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT private.authorization_email_settings_eligible(_company,_actor,'company')
 AND EXISTS(SELECT 1 FROM public.email_campaigns c WHERE c.id=_id AND c.company_id=_company)
 AND(NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=_company AND p.resource_type='campaign'AND p.resource_id=_id)
 OR coalesce((private.commercial_decision(_actor,_company,'campaign',_id,'view')->>'allowed')::boolean,false));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_marketing_campaign_source(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_marketing_campaign_authority(_company uuid,_id uuid,_actor uuid,_preview boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=_actor;context jsonb;origin private.authorization_marketing_campaign_origins;campaign public.email_campaigns;positive boolean;
BEGIN
 SELECT * INTO campaign FROM public.email_campaigns WHERE id=_id AND company_id=_company;
 IF NOT FOUND OR(NOT _preview AND campaign.status IN('sent','completed','cancelled'))THEN RETURN '{"allowed":false,"source_required":false}'::jsonb;END IF;
 IF actor IS NULL THEN
  SELECT * INTO origin FROM private.authorization_marketing_campaign_origins WHERE campaign_id=_id AND company_id=_company;
  IF NOT FOUND THEN RETURN '{"allowed":true,"source_required":false}'::jsonb;END IF;
  actor:=origin.actor_id;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=actor AND NOT coalesce(is_blocked,false))THEN RETURN '{"allowed":false,"source_required":false}'::jsonb;END IF;
 context:=private.authorization_marketing_email_context(actor,_company);
 positive:=public.authorization_marketing_email_granted(context,_company,'can_view_marketing_email.3');
 IF origin.campaign_id IS NOT NULL AND origin.requires_grant AND NOT positive AND NOT private.authorization_target_is_administrator(_company,actor)THEN RETURN '{"allowed":false,"source_required":true}'::jsonb;END IF;
 RETURN jsonb_build_object('allowed',public.authorization_marketing_email_overlay(context,_company,'can_view_marketing_email.1')
 AND public.authorization_marketing_email_overlay(context,_company,'can_view_marketing_email.3')
 AND(NOT positive OR private.authorization_marketing_campaign_source(_company,_id,actor)),
 'source_required',positive,'actor_id',actor);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_marketing_campaign_authority(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_marketing_campaign_check(_company uuid,_campaign uuid,_actor uuid DEFAULT NULL,_preview boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_marketing_campaign_authority(_company,_campaign,_actor,_preview);$fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_campaign_check(uuid,uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_campaign_check(uuid,uuid,uuid,boolean) TO service_role;
-- Source and recipient are looked up again before each actual provider attempt.
-- No contact IDs or actor identity supplied by an unverified request are trusted.
CREATE FUNCTION public.authorization_marketing_recipient_check(_company uuid,_campaign uuid,_contact uuid,_recipient text,_actor uuid DEFAULT NULL,_preview boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE decision jsonb:=private.authorization_marketing_campaign_authority(_company,_campaign,_actor,_preview);contact public.marketing_contacts;
BEGIN
 IF decision->>'allowed'IS DISTINCT FROM'true'THEN RETURN false;END IF;
 SELECT * INTO contact FROM public.marketing_contacts WHERE id=_contact AND company_id=_company;
 IF NOT FOUND OR lower(btrim(contact.email))IS DISTINCT FROM lower(btrim(_recipient))OR coalesce(contact.email,'')='' OR contact.unsubscribed IS DISTINCT FROM false OR coalesce(contact.optout_email,false)THEN RETURN false;END IF;
 IF decision->>'source_required'='true'THEN
 RETURN private.commercial_ancestor_allowed((decision->>'actor_id')::uuid,_company,to_jsonb(contact),'view');END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_recipient_check(uuid,uuid,uuid,text,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_recipient_check(uuid,uuid,uuid,text,uuid,boolean) TO service_role;
CREATE FUNCTION private.authorization_marketing_campaign_write_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();context jsonb;positive boolean;company uuid;editor_changed boolean;scheduling boolean;
BEGIN
 IF actor IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 IF NOT EXISTS(SELECT 1 FROM public.staff_permissions p CROSS JOIN LATERAL jsonb_each(coalesce(p.action_permissions->'actions','{}'))r
 WHERE p.user_id=actor AND r.key IN('can_view_marketing_email.1','can_view_marketing_email.2','can_view_marketing_email.3','can_view_marketing_email.4')AND r.value->>'decision'IS DISTINCT FROM'inherit')THEN RETURN coalesce(NEW,OLD);END IF;
 company:=CASE WHEN TG_OP='DELETE'THEN OLD.company_id ELSE NEW.company_id END;
 -- A fresh statement-level authority lock serializes permission revocation.
 PERFORM private.authorization_email_write_context(company);
 context:=private.authorization_marketing_email_context(actor,company);
 IF TG_OP='DELETE'THEN
 IF NOT public.authorization_marketing_email_overlay(context,company,'can_view_marketing_email.2')THEN RAISE EXCEPTION 'Campaign edit denied' USING ERRCODE='42501';END IF;RETURN OLD;END IF;
 IF TG_OP='UPDATE'AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN RAISE EXCEPTION 'Campaign tenant immutable' USING ERRCODE='42501';END IF;
 positive:=public.authorization_marketing_email_granted(context,company,'can_view_marketing_email.2');
 editor_changed:=TG_OP='INSERT';
 IF TG_OP='UPDATE'THEN editor_changed:=(to_jsonb(NEW)-ARRAY['status','scheduled_at','send_mode','updated_at'])IS DISTINCT FROM(to_jsonb(OLD)-ARRAY['status','scheduled_at','send_mode','updated_at']);END IF;
 IF editor_changed AND NOT public.authorization_marketing_email_overlay(context,company,'can_view_marketing_email.2')THEN RAISE EXCEPTION 'Campaign edit denied' USING ERRCODE='42501';END IF;
 IF positive AND NOT private.authorization_target_is_administrator(company,actor)THEN
 IF TG_OP='INSERT'THEN
 NEW.created_by:=actor;
 IF coalesce(NEW.sent_count,0)<>0 OR coalesce(NEW.failed_count,0)<>0 OR coalesce(NEW.credits_used,0)<>0 OR NEW.sent_at IS NOT NULL OR NEW.completed_at IS NOT NULL OR NEW.ab_winner IS NOT NULL THEN RAISE EXCEPTION 'Campaign result fields are server-owned' USING ERRCODE='42501';END IF;
 ELSE
 IF (to_jsonb(NEW)-ARRAY['name','subject','template_id','type','scheduled_at','recipient_filter','ab_test_enabled','ab_subject_b','folder_id','html_content','sender_name','sender_email','preview_text','track_clicks','utm_tracking','auto_tag','resend_to_unopened','send_mode','json_content','segment_json','ab_split_percent','ab_winner_criteria','ab_test_duration_hours','ab_html_content_b','status','updated_at'])IS DISTINCT FROM
 (to_jsonb(OLD)-ARRAY['name','subject','template_id','type','scheduled_at','recipient_filter','ab_test_enabled','ab_subject_b','folder_id','html_content','sender_name','sender_email','preview_text','track_clicks','utm_tracking','auto_tag','resend_to_unopened','send_mode','json_content','segment_json','ab_split_percent','ab_winner_criteria','ab_test_duration_hours','ab_html_content_b','status','updated_at'])THEN RAISE EXCEPTION 'Campaign source/result fields immutable' USING ERRCODE='42501';END IF;
 END IF;
 IF NEW.status NOT IN('draft','scheduled','failed')THEN RAISE EXCEPTION 'Campaign state is server-owned' USING ERRCODE='42501';END IF;
 END IF;
 scheduling:=NEW.status='scheduled'AND(TG_OP='INSERT'OR NEW.status IS DISTINCT FROM OLD.status OR NEW.scheduled_at IS DISTINCT FROM OLD.scheduled_at);
 IF scheduling THEN
 IF NOT public.authorization_marketing_email_overlay(context,company,'can_view_marketing_email.3')THEN RAISE EXCEPTION 'Campaign scheduling denied' USING ERRCODE='42501';END IF;
 IF public.authorization_marketing_email_granted(context,company,'can_view_marketing_email.3')THEN
 IF NOT private.authorization_marketing_campaign_source(company,NEW.id,actor)THEN RAISE EXCEPTION 'Campaign source denied' USING ERRCODE='42501';END IF;
 END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_marketing_campaign_write_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_marketing_campaign_write BEFORE INSERT OR UPDATE OR DELETE ON public.email_campaigns FOR EACH ROW EXECUTE FUNCTION private.authorization_marketing_campaign_write_guard();
CREATE FUNCTION private.authorization_marketing_campaign_schedule_origin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF TG_OP='UPDATE'AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.scheduled_at IS NOT DISTINCT FROM OLD.scheduled_at THEN RETURN NEW;END IF;
 IF auth.uid()IS NOT NULL AND NEW.status='scheduled'AND(public.authorization_marketing_email_granted(private.authorization_marketing_email_context(auth.uid(),NEW.company_id),NEW.company_id,'can_view_marketing_email.3')
 OR EXISTS(SELECT 1 FROM private.authorization_marketing_campaign_origins WHERE campaign_id=NEW.id))THEN
 INSERT INTO private.authorization_marketing_campaign_origins(campaign_id,company_id,actor_id,requires_grant)
 VALUES(NEW.id,NEW.company_id,auth.uid(),public.authorization_marketing_email_granted(private.authorization_marketing_email_context(auth.uid(),NEW.company_id),NEW.company_id,'can_view_marketing_email.3'))
 ON CONFLICT(campaign_id)DO UPDATE SET company_id=excluded.company_id,actor_id=excluded.actor_id,requires_grant=excluded.requires_grant,scheduled_at=now();
 END IF;RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_marketing_campaign_schedule_origin() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_marketing_campaign_origin AFTER INSERT OR UPDATE OF status,scheduled_at ON public.email_campaigns FOR EACH ROW EXECUTE FUNCTION private.authorization_marketing_campaign_schedule_origin();
CREATE FUNCTION public.authorization_marketing_campaign_schedule(_company uuid,_campaign uuid,_at timestamptz)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();decision jsonb;campaign public.email_campaigns;
BEGIN
 PERFORM private.authorization_email_write_context(_company);
 IF _company IS DISTINCT FROM public.get_effective_company_id()OR _at<=now()OR _at>now()+interval'2 years'THEN RAISE EXCEPTION 'Invalid campaign scheduling' USING ERRCODE='42501';END IF;
 SELECT * INTO campaign FROM public.email_campaigns WHERE id=_campaign AND company_id=_company FOR UPDATE;
 IF NOT FOUND OR campaign.status NOT IN('draft','scheduled','failed')THEN RAISE EXCEPTION 'Campaign state denied' USING ERRCODE='42501';END IF;
 decision:=private.authorization_marketing_campaign_authority(_company,_campaign,actor);
 IF actor IS NULL OR decision->>'allowed'IS DISTINCT FROM'true' OR NOT private.authorization_marketing_campaign_source(_company,_campaign,actor)
 OR NOT public.authorization_marketing_email_granted(private.authorization_marketing_email_context(actor,_company),_company,'can_view_marketing_email.3')THEN RAISE EXCEPTION 'Campaign scheduling denied' USING ERRCODE='42501';END IF;
 UPDATE public.email_campaigns SET status='scheduled',send_mode='scheduled',scheduled_at=_at WHERE id=_campaign AND company_id=_company;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_campaign_schedule(uuid,uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_campaign_schedule(uuid,uuid,timestamptz) TO authenticated;
-- Independent grant/delegation contracts; bindings remain inactive here.
DO $capacity$
DECLARE n integer;
BEGIN
 FOR n IN 1..4 LOOP
 EXECUTE format($def$CREATE FUNCTION private.authorization_marketing_email_%s_capacity(_company uuid,_scope text)RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''AS $body$
 SELECT jsonb_build_object('domain_allowed',private.authorization_email_settings_eligible(_company,auth.uid(),_scope)%s,
 'legacy_allowed',private.authorization_target_is_administrator(_company,auth.uid())OR public.has_permission_for_company(auth.uid(),'can_view_marketing_email',_company)OR public.has_permission_for_company(auth.uid(),'can_view_marketing',_company));$body$;$def$,n,
 CASE WHEN n IN(2,3)THEN'AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND s.company_id=_company),false)'ELSE''END);
 EXECUTE format('REVOKE ALL ON FUNCTION private.authorization_marketing_email_%s_capacity(uuid,text)FROM PUBLIC,anon,authenticated,service_role',n);
 END LOOP;
END $capacity$;
CREATE FUNCTION private.authorization_marketing_definition_source_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb;folder uuid;expected text;parent public.email_folders;
BEGIN
 IF auth.uid()IS NULL THEN RETURN NEW;END IF;
 context:=private.authorization_marketing_email_context(auth.uid(),NEW.company_id);
 IF NOT public.authorization_marketing_email_granted(context,NEW.company_id,'can_view_marketing_email.2')THEN RETURN NEW;END IF;
 IF TG_TABLE_NAME='email_folders'THEN
  IF NEW.user_id IS NOT NULL OR NEW.folder_type NOT IN('campaign','template')THEN RAISE EXCEPTION 'Private folder not granted' USING ERRCODE='42501';END IF;
  folder:=NEW.parent_id;expected:=NEW.folder_type;
 ELSE folder:=NEW.folder_id;expected:=CASE WHEN TG_TABLE_NAME='email_campaigns'THEN'campaign'ELSE'template'END;END IF;
 IF folder IS NOT NULL THEN
  SELECT * INTO parent FROM public.email_folders WHERE id=folder FOR SHARE;
  IF NOT FOUND OR parent.company_id IS DISTINCT FROM NEW.company_id OR parent.user_id IS NOT NULL OR parent.folder_type IS DISTINCT FROM expected THEN RAISE EXCEPTION 'Campaign folder source denied' USING ERRCODE='42501';END IF;
 END IF;
 IF TG_TABLE_NAME='email_campaigns'THEN
 IF NEW.template_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.email_templates t WHERE t.id=NEW.template_id AND t.company_id=NEW.company_id)THEN RAISE EXCEPTION 'Campaign template source denied' USING ERRCODE='42501';END IF;END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_marketing_definition_source_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER authorization_marketing_definition_source BEFORE INSERT OR UPDATE ON public.email_campaigns FOR EACH ROW EXECUTE FUNCTION private.authorization_marketing_definition_source_guard();
CREATE TRIGGER authorization_marketing_definition_source BEFORE INSERT OR UPDATE ON public.email_templates FOR EACH ROW EXECUTE FUNCTION private.authorization_marketing_definition_source_guard();
CREATE TRIGGER authorization_marketing_definition_source BEFORE INSERT OR UPDATE ON public.email_folders FOR EACH ROW EXECUTE FUNCTION private.authorization_marketing_definition_source_guard();
-- Restriction only: the native company-prefix storage policies stay in force.
-- This does not activate the historical campaign-id upload path or a sender.
CREATE FUNCTION public.authorization_marketing_storage_overlay(_path text,_action text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE company uuid;context jsonb;
BEGIN
 IF split_part(_path,'/',1)!~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'THEN RETURN false;END IF;
 company:=split_part(_path,'/',1)::uuid;
 context:=private.authorization_marketing_email_context(auth.uid(),company);
 RETURN public.authorization_marketing_email_overlay(context,company,CASE WHEN _action='select'THEN'can_view_marketing_email.1'ELSE'can_view_marketing_email.2'END);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_storage_overlay(text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_storage_overlay(text,text) TO authenticated;
DO $storage$
DECLARE op text;
BEGIN
 FOREACH op IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE']LOOP
 EXECUTE format('CREATE POLICY authorization_marketing_attachment_%s ON storage.objects AS RESTRICTIVE FOR %s TO authenticated %s',lower(op),op,
 CASE op WHEN'INSERT'THEN'WITH CHECK(bucket_id<>''campaign-attachments''OR public.authorization_marketing_storage_overlay(name,''insert''))'
 WHEN'UPDATE'THEN'USING(bucket_id<>''campaign-attachments''OR public.authorization_marketing_storage_overlay(name,''update''))WITH CHECK(bucket_id<>''campaign-attachments''OR public.authorization_marketing_storage_overlay(name,''update''))'
 ELSE 'USING(bucket_id<>''campaign-attachments''OR public.authorization_marketing_storage_overlay(name,'||quote_literal(lower(op))||'))'END);
 END LOOP;
END $storage$;
-- Shared template tables are also used by native personal/document email.
-- Only this marketing command adds the marketing overlay; their original
-- direct personal/document routes are deliberately unchanged.
CREATE FUNCTION public.authorization_marketing_template_command(_company uuid,_kind text,_id uuid DEFAULT NULL,_input jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE entry public.email_templates;folder uuid;result uuid;
BEGIN
 IF _company IS DISTINCT FROM public.get_effective_company_id()OR auth.uid()IS NULL
 OR NOT public.authorization_marketing_email_overlay(public.authorization_marketing_email_read_context(),_company,'can_view_marketing_email.2')
 OR jsonb_typeof(_input)IS DISTINCT FROM'object'OR octet_length(_input::text)>2097152
 OR EXISTS(SELECT 1 FROM jsonb_object_keys(_input)k WHERE k<>ALL(ARRAY['name','subject','html_content','json_content','type','folder_id']))THEN RAISE EXCEPTION 'Marketing template command denied' USING ERRCODE='42501';END IF;
 IF _kind NOT IN('create','update','delete')THEN RAISE EXCEPTION 'Invalid template command' USING ERRCODE='22023';END IF;
 IF _kind<>'create'THEN
 SELECT * INTO entry FROM public.email_templates WHERE id=_id AND company_id=_company FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Template source unavailable' USING ERRCODE='42501';END IF;
 END IF;
 folder:=CASE WHEN _input?'folder_id'THEN(_input->>'folder_id')::uuid ELSE entry.folder_id END;
 IF folder IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.email_folders f WHERE f.id=folder AND f.company_id=_company AND f.user_id IS NULL AND f.folder_type='template')THEN RAISE EXCEPTION 'Template folder source denied' USING ERRCODE='42501';END IF;
 IF _kind='create'THEN
 INSERT INTO public.email_templates(company_id,name,subject,html_content,json_content,type,folder_id,created_by)
 VALUES(_company,_input->>'name',coalesce(_input->>'subject',''),coalesce(_input->>'html_content',''),_input->'json_content',coalesce(_input->>'type','html'),folder,auth.uid())RETURNING id INTO result;
 ELSIF _kind='update'THEN
 UPDATE public.email_templates SET name=CASE WHEN _input?'name'THEN _input->>'name'ELSE entry.name END,
 subject=CASE WHEN _input?'subject'THEN _input->>'subject'ELSE entry.subject END,
 html_content=CASE WHEN _input?'html_content'THEN _input->>'html_content'ELSE entry.html_content END,
 json_content=CASE WHEN _input?'json_content'THEN _input->'json_content'ELSE entry.json_content END,
 type=CASE WHEN _input?'type'THEN _input->>'type'ELSE entry.type END,folder_id=folder WHERE id=_id AND company_id=_company RETURNING id INTO result;
 ELSE DELETE FROM public.email_templates WHERE id=_id AND company_id=_company RETURNING id INTO result;END IF;
 IF result IS NULL THEN RAISE EXCEPTION 'Template source denied' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('id',result);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_template_command(uuid,text,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_template_command(uuid,text,uuid,jsonb) TO authenticated;
CREATE FUNCTION private.authorization_marketing_filter(_value jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE result jsonb:=_value;
BEGIN
 IF jsonb_typeof(result)='string'THEN result:=(result#>>'{}')::jsonb;END IF;
 RETURN CASE WHEN jsonb_typeof(result)='object'THEN result ELSE '{}'::jsonb END;
EXCEPTION WHEN invalid_text_representation THEN RETURN '{}'::jsonb;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_marketing_filter(jsonb) FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_marketing_campaign_recipient_count(_company uuid,_campaign uuid,_override boolean DEFAULT false,_segment jsonb DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE campaign public.email_campaigns;context jsonb;segment jsonb;filter jsonb;segment_tags text[];filter_tags text[];result bigint;actor uuid:=auth.uid();
BEGIN
 context:=private.authorization_marketing_email_context(actor,_company);
 IF _company IS DISTINCT FROM public.get_effective_company_id()OR NOT public.authorization_marketing_email_read_granted(context,_company,'can_view_marketing_email.3')
 OR NOT public.authorization_marketing_email_overlay(context,_company,'can_view_marketing_email.1')
 OR NOT private.authorization_marketing_campaign_source(_company,_campaign,actor)THEN RAISE EXCEPTION 'Campaign recipients denied' USING ERRCODE='42501';END IF;
 SELECT * INTO campaign FROM public.email_campaigns WHERE id=_campaign AND company_id=_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Campaign source unavailable' USING ERRCODE='42501';END IF;
 IF _override AND NOT public.authorization_marketing_email_granted(context,_company,'can_view_marketing_email.2')AND NOT private.authorization_target_is_administrator(_company,actor)THEN RAISE EXCEPTION 'Campaign recipient edit preview denied' USING ERRCODE='42501';END IF;
 IF _override AND octet_length(coalesce(_segment,'{}')::text)>65536 THEN RAISE EXCEPTION 'Invalid campaign segment' USING ERRCODE='22023';END IF;
 segment:=private.authorization_marketing_filter(CASE WHEN _override THEN _segment ELSE campaign.segment_json END);
 filter:=private.authorization_marketing_filter(campaign.recipient_filter);
 IF jsonb_typeof(segment->'tags')='array'THEN SELECT array_agg(v)INTO segment_tags FROM jsonb_array_elements_text(segment->'tags')v;END IF;
 IF jsonb_typeof(filter->'tags')='array'THEN SELECT array_agg(v)INTO filter_tags FROM jsonb_array_elements_text(filter->'tags')v;END IF;
 SELECT count(DISTINCT lower(btrim(c.email)))INTO result FROM public.marketing_contacts c
 WHERE c.company_id=_company AND c.unsubscribed=false AND c.optout_email IS DISTINCT FROM true
 AND btrim(coalesce(c.email,''))~'^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
 AND(coalesce(cardinality(segment_tags),0)=0 OR c.tags&&segment_tags)AND(coalesce(cardinality(filter_tags),0)=0 OR c.tags&&filter_tags)
 AND(nullif(segment->>'source','')IS NULL OR c.source=segment->>'source')
 AND(nullif(segment->>'contact_type','')IS NULL OR c.contact_type=segment->>'contact_type')
 AND private.commercial_ancestor_allowed(actor,_company,to_jsonb(c),'view');
 RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_marketing_campaign_recipient_count(uuid,uuid,boolean,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_marketing_campaign_recipient_count(uuid,uuid,boolean,jsonb) TO authenticated;
COMMIT;
