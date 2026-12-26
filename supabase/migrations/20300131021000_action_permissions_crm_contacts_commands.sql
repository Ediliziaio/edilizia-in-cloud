BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
UPDATE private.authorization_crm_resources SET
 read_fields=read_fields||ARRAY['fiscal_code','vat_number','region','date_of_birth','contact_type','sede_id','last_activity_at','lead_score','icp_score','score','ai_score','ai_score_tier','ai_score_reasoning','ai_next_action','preferred_channel','attr_source','attr_campaign','opt_out','optout_email','optout_sms','optout_whatsapp','optout_call','unsubscribed','unsubscribed_at'],
 edit_fields=edit_fields||ARRAY['fiscal_code','vat_number','region','date_of_birth','contact_type','sede_id','preferred_channel','opt_out','optout_email','optout_sms','optout_whatsapp','optout_call','unsubscribed','unsubscribed_at'] WHERE resource='contacts';
CREATE FUNCTION private.authorization_crm_grant_eligible(_company uuid,_actor uuid,_scope text)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT _scope IN('legacy','company','branch','assigned','own')AND private.authorization_sedi_grant_eligible(_company,_actor,'company');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_grant_eligible(uuid,uuid,text)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_crm_contacts_capacity(_company uuid,_scope text)RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''AS $fn$
 SELECT jsonb_build_object('domain_allowed',private.authorization_crm_grant_eligible(_company,auth.uid(),_scope),'legacy_allowed',public.has_permission_for_company(auth.uid(),'can_edit_marketing_contacts',_company)AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND s.company_id=_company),false));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_contacts_capacity(uuid,text)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_crm_read_context()RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''AS $fn$
DECLARE snapshot jsonb;eligible jsonb;
BEGIN
 IF auth.uid()IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND EXISTS(SELECT 1 FROM jsonb_object_keys(coalesce(s.action_permissions->'actions','{}'))k WHERE k LIKE 'can_view_marketing_contacts.%'))THEN RETURN '{}';END IF;
 snapshot:=private.authorization_build_snapshot(auth.uid(),NULL);
 SELECT coalesce(jsonb_object_agg(c.key,private.authorization_crm_grant_eligible(c.key::uuid,auth.uid(),'company')),'{}')INTO eligible FROM jsonb_each(snapshot->'companies')c;
 RETURN snapshot||jsonb_build_object('crm_eligible',eligible);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_read_context()FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_read_context()TO authenticated;
CREATE FUNCTION public.authorization_crm_overlay(_snapshot jsonb,_company uuid,_resource text,_action integer,_row jsonb)RETURNS boolean LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path=''AS $fn$
DECLARE key text;rule jsonb;owner uuid;assigned uuid[];
BEGIN
 IF _resource<>'contacts'OR _action NOT IN(1,2,3,4,5,7)THEN RETURN false;END IF;
 key:='can_view_marketing_contacts.'||_action;rule:=_snapshot->'actions'->key;
 IF rule IS NULL OR rule->>'decision'='inherit'THEN RETURN true;END IF;
 owner:=nullif(_row->>'assigned_to','')::uuid;
 assigned:=array_remove(ARRAY[owner,nullif(_row->>'call_center_id','')::uuid,nullif(_row->>'follower_id','')::uuid],NULL);
 RETURN(public.authorization_decide(_snapshot,key,_company,true,coalesce((_snapshot->'crm_eligible'->>_company::text)::boolean,false),true,owner,assigned)->>'allowed')IS NOT DISTINCT FROM'true';
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_overlay(jsonb,uuid,text,integer,jsonb)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_overlay(jsonb,uuid,text,integer,jsonb)TO authenticated;
CREATE POLICY authorization_crm_contacts_select ON public.marketing_contacts AS RESTRICTIVE FOR SELECT TO authenticated USING(public.authorization_crm_overlay((SELECT public.authorization_crm_read_context()),company_id,'contacts',1,to_jsonb(marketing_contacts)));
-- Triggers fence SECDEF mutations as well as direct RLS writes. Service-native
-- workers without a user keep their existing bound actor/queue guards.
CREATE FUNCTION private.authorization_crm_contacts_guard()RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''AS $fn$
DECLARE doc jsonb;previous jsonb;decision jsonb;a integer;ordinary boolean;assignment boolean;
BEGIN
 IF auth.uid()IS NULL THEN IF TG_OP='DELETE'THEN RETURN OLD;ELSE RETURN NEW;END IF;END IF;
 doc:=CASE WHEN TG_OP='DELETE'THEN to_jsonb(OLD)ELSE to_jsonb(NEW)END;
 previous:=CASE WHEN TG_OP='INSERT'THEN doc ELSE to_jsonb(OLD)END;
 IF TG_OP='INSERT'THEN a:=2;ELSIF TG_OP='DELETE'THEN a:=7;
 ELSE
  assignment:=EXISTS(SELECT 1 FROM unnest(ARRAY['assigned_to','call_center_id','follower_id'])k WHERE previous->k IS DISTINCT FROM doc->k);
  ordinary:=EXISTS(SELECT 1 FROM jsonb_each(doc)x WHERE x.key<>ALL(ARRAY['updated_at','assigned_to','call_center_id','follower_id'])AND previous->x.key IS DISTINCT FROM x.value);
  -- deleted_at is used by existing merge/undo, never a new archive workflow.
  IF previous->'deleted_at'IS DISTINCT FROM doc->'deleted_at'THEN a:=7;ELSIF ordinary THEN a:=3;END IF;
  IF assignment THEN decision:=private.authorization_crm_context(NEW.company_id,'contacts',4,previous,false);IF decision IS NOT NULL AND decision->>'allowed'IS DISTINCT FROM'true'THEN RAISE EXCEPTION'CRM assignment denied'USING ERRCODE='42501';END IF;END IF;
 END IF;
 IF a IS NOT NULL THEN decision:=private.authorization_crm_context((doc->>'company_id')::uuid,'contacts',a,previous,false);IF decision IS NOT NULL AND decision->>'allowed'IS DISTINCT FROM'true'THEN RAISE EXCEPTION'CRM action denied'USING ERRCODE='42501';END IF;END IF;
 IF TG_OP='DELETE'THEN RETURN OLD;ELSE RETURN NEW;END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_contacts_guard()FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER z90_authorization_crm_contacts BEFORE INSERT OR UPDATE OR DELETE ON public.marketing_contacts FOR EACH ROW EXECUTE FUNCTION private.authorization_crm_contacts_guard();
CREATE FUNCTION private.authorization_crm_lock(_company uuid)RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=''AS $fn$
BEGIN
 IF auth.uid()IS NULL THEN RAISE EXCEPTION'CRM identity required'USING ERRCODE='42501';END IF;
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=auth.uid()FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=auth.uid()ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=auth.uid()AND company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=auth.uid()AND company_id=_company FOR SHARE;
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=_company FOR SHARE;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_lock(uuid)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_crm_contacts(_company uuid,_intent text DEFAULT'read')RETURNS SETOF public.marketing_contacts LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''AS $fn$
DECLARE doc jsonb;decision jsonb;a integer;
BEGIN
 a:=CASE _intent WHEN'read'THEN 1 WHEN'modify'THEN 3 WHEN'assign'THEN 4 WHEN'delete'THEN 7 ELSE NULL END;
 IF a IS NULL OR auth.uid()IS NULL THEN RAISE EXCEPTION'CRM source unavailable'USING ERRCODE='42501';END IF;
 FOR doc IN SELECT to_jsonb(c)FROM public.marketing_contacts c WHERE c.company_id=_company AND c.deleted_at IS NULL LOOP
  decision:=private.authorization_crm_context(_company,'contacts',a,doc,true);
  IF decision->>'allowed'='true'AND private.authorization_crm_source(_company,'contacts',(doc->>'id')::uuid,'view')THEN RETURN NEXT jsonb_populate_record(NULL::public.marketing_contacts,private.authorization_crm_project('contacts',doc));END IF;
 END LOOP;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_contacts(uuid,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_contacts(uuid,text)TO authenticated;
CREATE FUNCTION public.authorization_crm_contact_create(_company uuid,_patch jsonb)RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''AS $fn$
DECLARE decision jsonb;binding private.authorization_crm_resources;doc jsonb;cols text;vals text;actor uuid:=auth.uid();
BEGIN
 PERFORM private.authorization_crm_lock(_company);
 decision:=private.authorization_crm_context(_company,'contacts',2,jsonb_build_object('assigned_to',actor),false);
 IF decision IS NULL THEN RETURN NULL;END IF;
 IF decision->>'allowed'IS DISTINCT FROM'true'THEN RAISE EXCEPTION'CRM creation denied'USING ERRCODE='42501';END IF;
 SELECT * INTO binding FROM private.authorization_crm_resources WHERE resource='contacts';
 IF jsonb_typeof(_patch)IS DISTINCT FROM'object'OR EXISTS(SELECT 1 FROM jsonb_object_keys(_patch)k WHERE NOT(k=ANY(binding.edit_fields)))THEN RAISE EXCEPTION'CRM fields unavailable'USING ERRCODE='22023';END IF;
 -- A new leaf creates a plain contact owned by the actor; it cannot attach a
 -- private commercial source or assign a different collaborator implicitly.
 SELECT string_agg(format('%I',k),','),string_agg(format('(jsonb_populate_record(NULL::public.marketing_contacts,$1)).%I',k),',')INTO cols,vals FROM jsonb_object_keys(_patch)k;
 IF cols IS NULL THEN RAISE EXCEPTION'CRM contact fields required'USING ERRCODE='22023';END IF;
 EXECUTE format('INSERT INTO public.marketing_contacts(%s,company_id,assigned_to)VALUES(%s,$2,$3)RETURNING to_jsonb(marketing_contacts)',cols,vals)INTO doc USING _patch,_company,actor;
 IF NOT private.authorization_crm_source(_company,'contacts',(doc->>'id')::uuid,'edit')THEN RAISE EXCEPTION'CRM creation source denied'USING ERRCODE='42501';END IF;
 RETURN private.authorization_crm_project('contacts',doc);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_contact_create(uuid,jsonb)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_contact_create(uuid,jsonb)TO authenticated;
CREATE FUNCTION public.authorization_crm_contact_assign(_company uuid,_id uuid,_patch jsonb)RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''AS $fn$
DECLARE doc jsonb;decision jsonb;person uuid;cols text;result jsonb;
BEGIN
 PERFORM private.authorization_crm_lock(_company);
 SELECT to_jsonb(c)INTO doc FROM public.marketing_contacts c WHERE id=_id AND company_id=_company FOR UPDATE;
 decision:=private.authorization_crm_context(_company,'contacts',4,doc,false);
 IF decision IS NULL THEN RETURN NULL;END IF;
 IF decision->>'allowed'IS DISTINCT FROM'true'OR doc IS NULL OR NOT private.authorization_crm_source(_company,'contacts',_id,'edit')THEN RAISE EXCEPTION'CRM assignment denied'USING ERRCODE='42501';END IF;
 IF jsonb_typeof(_patch)IS DISTINCT FROM'object'OR EXISTS(SELECT 1 FROM jsonb_object_keys(_patch)k WHERE k<>ALL(ARRAY['assigned_to','call_center_id','follower_id']))THEN RAISE EXCEPTION'CRM assignment fields unavailable'USING ERRCODE='22023';END IF;
 FOR person IN SELECT value::text::jsonb#>>'{}'FROM jsonb_each(_patch)WHERE value<>'null'::jsonb LOOP
  IF NOT private.authorization_target_in_company(_company,person)OR EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=person AND p.is_blocked)THEN RAISE EXCEPTION'CRM assignee unavailable'USING ERRCODE='42501';END IF;
 END LOOP;
 SELECT string_agg(format('%1$I=(jsonb_populate_record(NULL::public.marketing_contacts,$1)).%1$I',k),',')INTO cols FROM jsonb_object_keys(_patch)k;
 IF cols IS NULL THEN RETURN private.authorization_crm_project('contacts',doc);END IF;
 EXECUTE format('UPDATE public.marketing_contacts c SET %s,updated_at=clock_timestamp()WHERE id=$2 AND company_id=$3 RETURNING to_jsonb(c)',cols)INTO result USING _patch,_id,_company;
 RETURN private.authorization_crm_project('contacts',result);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_contact_assign(uuid,uuid,jsonb)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_contact_assign(uuid,uuid,jsonb)TO authenticated;
COMMIT;
