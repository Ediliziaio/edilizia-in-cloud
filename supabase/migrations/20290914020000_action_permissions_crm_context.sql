BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Private, reviewed resource definitions. Future families reuse the adapter only
-- after supplying their own finite source/columns; a body cannot select a table.
CREATE TABLE private.authorization_crm_resources(
 resource text PRIMARY KEY,table_name regclass NOT NULL,prefix text NOT NULL,
 read_fields text[]NOT NULL,edit_fields text[]NOT NULL
);
REVOKE ALL ON private.authorization_crm_resources FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO private.authorization_crm_resources VALUES('contacts','public.marketing_contacts'::regclass,'can_view_marketing_contacts',
 ARRAY['id','company_id','first_name','last_name','email','phone','company_name','address','city','province','postal_code','country','website','notes','source','tags','assigned_to','call_center_id','follower_id','created_at','updated_at'],
 ARRAY['first_name','last_name','email','phone','company_name','address','city','province','postal_code','country','website','notes','source','tags']);
CREATE FUNCTION private.authorization_crm_context(_company uuid,_resource text,_action integer,_row jsonb,_read boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();binding private.authorization_crm_resources;snapshot jsonb;rule jsonb;key text;owner uuid;assigned uuid[];
BEGIN
 SELECT * INTO binding FROM private.authorization_crm_resources WHERE resource=_resource;
 IF NOT FOUND OR _action IS NULL OR _action NOT BETWEEN 1 AND 7 THEN RAISE EXCEPTION'CRM action unavailable'USING ERRCODE='22023';END IF;
 IF actor IS NULL THEN RAISE EXCEPTION'CRM identity required'USING ERRCODE='42501';END IF;
 -- NULL is intentional: the caller keeps its original RLS/native path.
 IF private.authorization_target_is_administrator(_company,actor)THEN RETURN NULL;END IF;
 key:=binding.prefix||'.'||_action;
 SELECT action_permissions->'actions'->key INTO rule FROM public.staff_permissions WHERE user_id=actor AND company_id=_company;
 IF rule IS NULL OR rule->>'decision'='inherit'THEN RETURN NULL;END IF;
 IF _read AND _action<>1 AND rule->>'decision'='deny'THEN RETURN NULL;END IF;
 snapshot:=private.authorization_build_snapshot(actor,_company);
 IF _read AND _action<>1 THEN snapshot:=jsonb_set(snapshot,ARRAY['actions',key,'read_only_blocked'],'false');END IF;
 owner:=private.commercial_uuid(_row->>'assigned_to');
 assigned:=array_remove(ARRAY[owner,private.commercial_uuid(_row->>'call_center_id'),private.commercial_uuid(_row->>'follower_id')],NULL);
 RETURN public.authorization_decide(snapshot,key,_company,false,private.authorization_sedi_grant_eligible(_company,actor,'company'),true,owner,assigned);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_context(uuid,text,integer,jsonb,boolean)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_crm_project(_resource text,_row jsonb)RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$SELECT coalesce(jsonb_object_agg(f,_row->f),'{}')FROM private.authorization_crm_resources b CROSS JOIN unnest(b.read_fields)f WHERE b.resource=_resource AND _row?f;$fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_project(text,jsonb)FROM PUBLIC,anon,authenticated,service_role;
-- Real native source: active member, ancestor/causal privacy, assigned-only/team,
-- tenant consistency and existing private-resource decisions. No coarse grant,
-- values, child reader or global commercial rule is synthesized.
CREATE FUNCTION private.authorization_crm_source(_company uuid,_resource text,_id uuid,_operation text)RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF _resource<>'contacts'OR _operation NOT IN('view','edit')THEN RETURN false;END IF;
 RETURN(private.commercial_storage_source(auth.uid(),'contact',_id,_operation,_company)->>'allowed')IS NOT DISTINCT FROM'true';
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_crm_source(uuid,text,uuid,text)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_crm_record(_company uuid,_resource text,_id uuid,_intent text DEFAULT'read')RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE binding private.authorization_crm_resources;doc jsonb;decision jsonb;
BEGIN
 IF _intent NOT IN('read','modify')OR _intent IS NULL THEN RAISE EXCEPTION'CRM intent unavailable'USING ERRCODE='22023';END IF;
 SELECT * INTO binding FROM private.authorization_crm_resources WHERE resource=_resource;
 IF NOT FOUND THEN RAISE EXCEPTION'CRM resource unavailable'USING ERRCODE='22023';END IF;
 EXECUTE format('SELECT to_jsonb(x)FROM %s x WHERE id=$1 AND company_id=$2',binding.table_name)INTO doc USING _id,_company;
 decision:=private.authorization_crm_context(_company,_resource,CASE _intent WHEN'read'THEN 1 ELSE 3 END,doc,true);
 IF decision IS NULL THEN RETURN NULL;END IF;
 IF doc IS NULL OR decision->>'allowed'IS DISTINCT FROM'true'OR NOT private.authorization_crm_source(_company,_resource,_id,'view')THEN RAISE EXCEPTION'CRM source denied'USING ERRCODE='42501';END IF;
 RETURN private.authorization_crm_project(_resource,doc);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_record(uuid,text,uuid,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_record(uuid,text,uuid,text)TO authenticated;
CREATE FUNCTION public.authorization_crm_modify(_company uuid,_resource text,_id uuid,_patch jsonb)RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=auth.uid();binding private.authorization_crm_resources;doc jsonb;decision jsonb;columns text;result jsonb;
BEGIN
 IF actor IS NULL THEN RAISE EXCEPTION'CRM identity required'USING ERRCODE='42501';END IF;
 SELECT * INTO binding FROM private.authorization_crm_resources WHERE resource=_resource;
 IF NOT FOUND THEN RAISE EXCEPTION'CRM resource unavailable'USING ERRCODE='22023';END IF;
 -- Use the same lock order as permission and native commercial revocations.
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=actor AND company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=actor AND company_id=_company FOR SHARE;
 PERFORM 1 FROM private.commercial_access_serialization WHERE company_id=_company FOR SHARE;
 EXECUTE format('SELECT to_jsonb(x)FROM %s x WHERE id=$1 AND company_id=$2 FOR UPDATE',binding.table_name)INTO doc USING _id,_company;
 decision:=private.authorization_crm_context(_company,_resource,3,doc,false);
 IF decision IS NULL THEN RETURN NULL;END IF;
 IF doc IS NULL OR decision->>'allowed'IS DISTINCT FROM'true'OR NOT private.authorization_crm_source(_company,_resource,_id,'edit')THEN RAISE EXCEPTION'CRM mutation denied'USING ERRCODE='42501';END IF;
 IF jsonb_typeof(_patch)IS DISTINCT FROM'object'OR EXISTS(SELECT 1 FROM jsonb_object_keys(_patch)k WHERE NOT(k=ANY(binding.edit_fields)))THEN RAISE EXCEPTION'CRM fields unavailable'USING ERRCODE='22023';END IF;
 SELECT string_agg(format('%1$I=(jsonb_populate_record(NULL::%2$s,$1)).%1$I',k,binding.table_name),',')INTO columns FROM jsonb_object_keys(_patch)k;
 IF columns IS NULL THEN RETURN private.authorization_crm_project(_resource,doc);END IF;
 EXECUTE format('UPDATE %s x SET %s,updated_at=clock_timestamp()WHERE id=$2 AND company_id=$3 RETURNING to_jsonb(x)',binding.table_name,columns)INTO result USING _patch,_id,_company;
 IF result IS NULL OR NOT private.authorization_crm_source(_company,_resource,_id,'edit')THEN RAISE EXCEPTION'CRM source changed'USING ERRCODE='42501';END IF;
 RETURN private.authorization_crm_project(_resource,result);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_crm_modify(uuid,text,uuid,jsonb)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_crm_modify(uuid,text,uuid,jsonb)TO authenticated;
-- Adapter gate only. No action registration/readiness or UI route is changed.
COMMIT;
