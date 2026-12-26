BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE private.authorization_whatsapp_meta_origins(
 operation_id uuid PRIMARY KEY REFERENCES public.whatsapp_operations(id)ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES public.companies(id)ON DELETE CASCADE,
 actor_id uuid NOT NULL,owner_id uuid NOT NULL,number_id uuid,phone_number_id text NOT NULL,recipient text NOT NULL
);
ALTER TABLE private.authorization_whatsapp_meta_origins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_whatsapp_meta_origins FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_whatsapp_require_action(_company uuid,_actor uuid,_action integer,_read boolean DEFAULT false)RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$BEGIN IF(public.authorization_whatsapp_action_check(_company,_actor,_action,_read)->>'allowed')IS DISTINCT FROM'true'THEN RAISE EXCEPTION'WhatsApp action denied'USING ERRCODE='42501';END IF;END $fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_require_action(uuid,uuid,integer,boolean)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_require_action(uuid,uuid,integer,boolean)TO service_role;
CREATE FUNCTION public.authorization_whatsapp_meta_attempt(_company uuid,_actor uuid,_operation uuid,_owner uuid,_number uuid,_phone text,_recipient text)RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE origin private.authorization_whatsapp_meta_origins;op public.whatsapp_operations;
BEGIN
 IF(public.authorization_whatsapp_action_check(_company,_actor,2,false)->>'allowed')IS DISTINCT FROM'true'THEN RETURN false;END IF;
 SELECT * INTO op FROM public.whatsapp_operations WHERE id=_operation AND company_id=_company AND owner=_owner AND kind='send'AND status='running';
 IF NOT FOUND OR op.context->>'wa_number_id'IS DISTINCT FROM _number::text THEN RETURN false;END IF;
 IF _number IS NOT NULL THEN
 IF NOT EXISTS(SELECT 1 FROM public.ai_whatsapp_numbers n WHERE n.id=_number AND n.company_id=_company AND n.deleted_at IS NULL AND n.phone_number_id=_phone AND nullif(n.access_token_encrypted,'')IS NOT NULL)THEN RETURN false;END IF;
 ELSIF NOT EXISTS(SELECT 1 FROM public.messaging_whatsapp_config n WHERE n.company_id=_company AND n.is_connected AND n.phone_number_id=_phone AND nullif(n.access_token_encrypted,'')IS NOT NULL)THEN RETURN false;END IF;
 SELECT * INTO origin FROM private.authorization_whatsapp_meta_origins WHERE operation_id=_operation;
 IF FOUND THEN RETURN origin.company_id=_company AND origin.actor_id=_actor AND origin.owner_id=_owner AND origin.number_id IS NOT DISTINCT FROM _number AND origin.phone_number_id=_phone AND origin.recipient=_recipient;END IF;
 INSERT INTO private.authorization_whatsapp_meta_origins(operation_id,company_id,actor_id,owner_id,number_id,phone_number_id,recipient)VALUES(_operation,_company,_actor,_owner,_number,_phone,_recipient);RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_meta_attempt(uuid,uuid,uuid,uuid,uuid,text,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_meta_attempt(uuid,uuid,uuid,uuid,uuid,text,text)TO service_role;
CREATE FUNCTION public.authorization_whatsapp_openwa_attempt(_company uuid,_actor uuid,_message uuid)RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 RETURN(public.authorization_whatsapp_action_check(_company,_actor,2,false)->>'allowed')='true'AND EXISTS(
 SELECT 1 FROM public.company_openwa_messages m JOIN public.company_openwa_sessions s ON s.id=m.session_id AND s.company_id=m.company_id
 WHERE m.id=_message AND m.company_id=_company AND m.commercial_actor_id=_actor AND m.direction='outbound'AND m.status='sending'AND s.revoked_at IS NULL AND NOT s.revocation_pending
 AND private.commercial_actor_row_allowed(_actor,_company,to_jsonb(m),'edit'));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_openwa_attempt(uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_openwa_attempt(uuid,uuid,uuid)TO service_role;
CREATE FUNCTION public.authorization_whatsapp_job_check(_company uuid,_actor uuid,_job uuid)RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN RETURN(public.authorization_whatsapp_action_check(_company,_actor,3,false)->>'allowed')='true'AND(public.authorization_whatsapp_action_check(_company,_actor,2,false)->>'allowed')='true'AND EXISTS(SELECT 1 FROM public.company_openwa_jobs j WHERE j.id=_job AND j.company_id=_company AND j.actor_id=_actor AND j.status='processing'AND private.commercial_actor_row_allowed(_actor,_company,to_jsonb(j),'edit'));END $fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_job_check(uuid,uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_job_check(uuid,uuid,uuid)TO service_role;
-- Fence the two real native commands inside their own transaction. Keep source
-- bodies, native service-only ACL and invoker classification unchanged.
DO $native$
DECLARE t record;p record;body text;definition text;
BEGIN
 FOR t IN SELECT * FROM(VALUES
 ('public.commercial_openwa_cancel_job(uuid,uuid,uuid)','9671943296103bef9a343fcac40cdbc6','PERFORM public.authorization_whatsapp_require_action(p_company,p_actor,3,false);'),
 ('public.company_openwa_enqueue_job(uuid,uuid,uuid,uuid,text,text,text,text,time,time,text,uuid,uuid,uuid,uuid)','98b5ae2ec68e0e8d47c4fb2928f014d6','PERFORM public.authorization_whatsapp_require_action(p_company,p_actor,3,false);PERFORM public.authorization_whatsapp_require_action(p_company,p_actor,2,false);')
 )x(signature,hash,prefix)LOOP
 SELECT * INTO p FROM pg_proc WHERE oid=to_regprocedure(t.signature);
 IF p.oid IS NULL OR p.prosecdef OR md5(p.prosrc)<>t.hash OR has_function_privilege('authenticated',p.oid,'EXECUTE')THEN RAISE EXCEPTION'WhatsApp native command drift: %',t.signature USING ERRCODE='55000';END IF;
 body:=regexp_replace(p.prosrc,'(^|\n)([ \t]*)BEGIN([ \t\r\n])',E'\\1\\2BEGIN '||t.prefix||E'\\3','i');
 IF body=p.prosrc THEN RAISE EXCEPTION'WhatsApp native command prefix absent'USING ERRCODE='55000';END IF;
 definition:=pg_get_functiondef(p.oid);EXECUTE replace(definition,p.prosrc,body);
 IF EXISTS(SELECT 1 FROM pg_proc x WHERE x.oid=p.oid AND(x.proacl IS DISTINCT FROM p.proacl OR x.proowner<>p.proowner OR x.prosecdef<>p.prosecdef))THEN RAISE EXCEPTION'WhatsApp command privileges changed'USING ERRCODE='55000';END IF;
 END LOOP;
END $native$;
-- Local transport holds only a verified user JWT, never a service key. Return
-- that user's own bounded overlay; native source/admin guards still decide.
CREATE FUNCTION public.authorization_whatsapp_self_check(_company uuid,_action integer,_read boolean DEFAULT false)RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$SELECT public.authorization_whatsapp_action_check(_company,auth.uid(),_action,_read);$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_self_check(uuid,integer,boolean)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_self_check(uuid,integer,boolean)TO authenticated;
-- Minimal send dependencies do not grant full conversation or configuration
-- access. In particular deny1 cannot invent a closed native sending window.
CREATE FUNCTION public.authorization_whatsapp_window(_company uuid,_phone text,_number uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb:=private.authorization_whatsapp_context(auth.uid(),_company);latest timestamptz;digits text:=regexp_replace(coalesce(_phone,''),'[^0-9]','','g');
BEGIN
 IF _company IS DISTINCT FROM public.get_effective_company_id()OR NOT private.authorization_sedi_grant_eligible(_company,auth.uid(),'company')OR length(digits)NOT BETWEEN 8 AND 15 OR NOT((NOT coalesce((SELECT s.only_assigned OR s.only_my_warehouse FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND s.company_id=_company),false)AND(public.authorization_whatsapp_granted(context,_company,'can_view_marketing_whatsapp.1')OR public.authorization_whatsapp_read_granted(context,_company,'can_view_marketing_whatsapp.2')))OR(public.authorization_whatsapp_overlay(context,_company,'can_view_marketing_whatsapp.2')AND _company=ANY(public.aziende_area(ARRAY['can_view_marketing_whatsapp','can_view_marketing','can_view_marketing_contacts','can_view_marketing_opportunities','can_view_marketing_activities','can_view_customers','can_view_settings_integrations','can_view_tickets','can_view_manutenzione','can_view_subappaltatori']))))THEN RAISE EXCEPTION'WhatsApp window source denied'USING ERRCODE='42501';END IF;
 IF NOT EXISTS(SELECT 1 FROM public.ai_whatsapp_numbers n WHERE n.id=_number AND n.company_id=_company AND n.deleted_at IS NULL)THEN RETURN '{"open":false,"lastInboundAt":null}';END IF;
 SELECT m.created_at INTO latest FROM public.whatsapp_messages m WHERE m.company_id=_company AND m.wa_number_id=_number AND m.direction='inbound'AND m.created_at>=now()-interval'24 hours'AND regexp_replace(coalesce(m.from_phone,''),'[^0-9]','','g')=digits AND private.commercial_actor_row_allowed(auth.uid(),_company,to_jsonb(m),'view')ORDER BY m.created_at DESC LIMIT 1;
 RETURN jsonb_build_object('open',latest IS NOT NULL,'lastInboundAt',latest);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_window(uuid,text,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_window(uuid,text,uuid)TO authenticated;
CREATE FUNCTION public.authorization_whatsapp_templates(_company uuid,_number uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT coalesce(jsonb_agg(x ORDER BY x.template_name),'[]')FROM(
 SELECT t.id,t.template_name,t.template_language,t.category,t.variables_count,t.variable_mapping,t.status,t.wa_number_id FROM public.wa_meta_templates t
 WHERE t.company_id=_company AND private.authorization_whatsapp_source_granted(_company,auth.uid())AND t.status='APPROVED'AND(_number IS NULL OR t.wa_number_id=_number)
 AND(t.wa_number_id IS NULL OR EXISTS(SELECT 1 FROM public.ai_whatsapp_numbers n WHERE n.id=t.wa_number_id AND n.company_id=t.company_id AND n.deleted_at IS NULL)))x;$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_templates(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_templates(uuid,uuid)TO authenticated;
COMMIT;
