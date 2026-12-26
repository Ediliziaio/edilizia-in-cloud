-- Four WhatsApp capabilities. Native sender, tenant, privacy and admin guards remain authoritative.
-- No binding, provider activation, wallet or user data is changed.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_whatsapp_context(_actor uuid,_company uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE snapshot jsonb;read_snapshot jsonb;s record;n integer;action text;rule jsonb;allowed boolean;granted boolean;read_granted boolean;decisions jsonb;result jsonb:='{}';
BEGIN
 IF _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions p
 CROSS JOIN LATERAL jsonb_each(coalesce(p.action_permissions->'actions','{}'))r
 WHERE p.user_id=_actor AND(_company IS NULL OR p.company_id=_company)
 AND r.key IN('can_view_marketing_whatsapp.1','can_view_marketing_whatsapp.2','can_view_marketing_whatsapp.3','can_view_marketing_whatsapp.4')AND r.value->>'decision'IS DISTINCT FROM'inherit')THEN RETURN result;END IF;
 snapshot:=private.authorization_build_snapshot(_actor,_company);
 FOR s IN SELECT p.company_id FROM public.staff_permissions p WHERE p.user_id=_actor AND(_company IS NULL OR p.company_id=_company)LOOP
 decisions:='{}';
 FOR n IN 1..4 LOOP
 action:='can_view_marketing_whatsapp.'||n;rule:=snapshot->'companies'->s.company_id::text->'policy'->'actions'->action;
 allowed:=public.authorization_allowed(snapshot,action,s.company_id,true,CASE WHEN rule->>'decision'='allow'THEN private.authorization_sedi_grant_eligible(s.company_id,_actor,rule->>'scope')ELSE true END,true,_actor);
 granted:=allowed AND rule->>'decision'='allow'AND NOT private.authorization_target_is_administrator(s.company_id,_actor);read_granted:=granted;
 IF n IN(2,3,4)AND rule->>'decision'='allow'THEN
 -- Source consultation survives read-only; the mutation snapshot is unchanged.
 read_snapshot:=jsonb_set(snapshot,ARRAY['actions',action,'read_only_blocked'],'false');
 read_granted:=public.authorization_allowed(read_snapshot,action,s.company_id,true,private.authorization_sedi_grant_eligible(s.company_id,_actor,rule->>'scope'),true,_actor);
 END IF;
 decisions:=decisions||jsonb_build_object(action,jsonb_build_object('allowed',allowed,'granted',coalesce(granted,false),'read_granted',coalesce(read_granted,false),'read_allowed',CASE WHEN n=1 THEN allowed WHEN rule->>'decision'='allow'THEN coalesce(read_granted,false)ELSE true END));
 END LOOP;result:=result||jsonb_build_object(s.company_id,decisions);END LOOP;RETURN result;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_whatsapp_context(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_whatsapp_read_context()RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_whatsapp_context(private.authorization_request_actor(),NULL);$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_read_context()FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_read_context()TO authenticated;
CREATE FUNCTION public.authorization_whatsapp_overlay(_context jsonb,_company uuid,_action text)RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'allowed')::boolean,true);$fn$;
CREATE FUNCTION public.authorization_whatsapp_granted(_context jsonb,_company uuid,_action text)RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'granted')::boolean,false);$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_overlay(jsonb,uuid,text),public.authorization_whatsapp_granted(jsonb,uuid,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_overlay(jsonb,uuid,text),public.authorization_whatsapp_granted(jsonb,uuid,text)TO authenticated;
CREATE FUNCTION public.authorization_whatsapp_read_granted(_context jsonb,_company uuid,_action text)RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((_context->_company::text->_action->>'read_granted')::boolean,false);$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_read_granted(jsonb,uuid,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_read_granted(jsonb,uuid,text)TO authenticated;
-- Service checks accept only an actor already verified by JWT or a real queued
-- record. Mutation denials do not erase independently authorized consultation.
CREATE FUNCTION public.authorization_whatsapp_action_check(_company uuid,_actor uuid,_action integer,_read boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb;action_key text:='can_view_marketing_whatsapp.'||_action;
BEGIN
 _read:=coalesce(_read,false);
 IF _company IS NULL OR _action IS NULL OR _action NOT BETWEEN 1 AND 4 OR _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=_actor AND NOT coalesce(is_blocked,false))OR NOT(private.authorization_target_in_company(_company,_actor)OR private.authorization_target_is_administrator(_company,_actor))THEN RETURN '{"allowed":false,"granted":false}'::jsonb;END IF;
 IF NOT _read THEN
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('authorization-company:'||_company::text,0));
 PERFORM 1 FROM public.profiles WHERE id=_actor FOR SHARE;
 PERFORM 1 FROM public.user_roles WHERE user_id=_actor ORDER BY role::text FOR SHARE;
 PERFORM 1 FROM public.multi_company_access WHERE user_id=_actor AND company_id=_company FOR SHARE;
 PERFORM 1 FROM public.staff_permissions WHERE user_id=_actor AND company_id=_company FOR SHARE;
 END IF;
 context:=private.authorization_whatsapp_context(_actor,_company);
 RETURN jsonb_build_object('allowed',CASE WHEN _read THEN coalesce((context->_company::text->action_key->>'read_allowed')::boolean,true)ELSE public.authorization_whatsapp_overlay(context,_company,action_key)END,
 'granted',CASE WHEN _read THEN public.authorization_whatsapp_read_granted(context,_company,action_key)ELSE public.authorization_whatsapp_granted(context,_company,action_key)END);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_action_check(uuid,uuid,integer,boolean)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_action_check(uuid,uuid,integer,boolean)TO service_role;
-- Denial fences preserve the original permissive/native source predicates.
CREATE POLICY authorization_whatsapp_read ON public.whatsapp_messages AS RESTRICTIVE FOR SELECT TO authenticated
USING(public.authorization_whatsapp_overlay((SELECT public.authorization_whatsapp_read_context()),company_id,'can_view_marketing_whatsapp.1'));
CREATE POLICY authorization_whatsapp_read ON public.company_openwa_messages AS RESTRICTIVE FOR SELECT TO authenticated
USING(public.authorization_whatsapp_overlay((SELECT public.authorization_whatsapp_read_context()),company_id,'can_view_marketing_whatsapp.1'));
CREATE POLICY authorization_whatsapp_broadcast_read ON public.whatsapp_broadcasts AS RESTRICTIVE FOR SELECT TO authenticated
USING(public.authorization_whatsapp_overlay((SELECT public.authorization_whatsapp_read_context()),company_id,'can_view_marketing_whatsapp.1'));
DO $policies$DECLARE t text;op text;expr text;BEGIN
 FOREACH t IN ARRAY ARRAY['contact_messages','customer_messages']LOOP
 EXECUTE format('CREATE POLICY authorization_whatsapp_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING(channel IS DISTINCT FROM''whatsapp''OR public.authorization_whatsapp_overlay((SELECT public.authorization_whatsapp_read_context()),company_id,''can_view_marketing_whatsapp.1''))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['ai_whatsapp_numbers','messaging_whatsapp_config','whatsapp_broadcasts']LOOP
 FOREACH op IN ARRAY ARRAY['INSERT','UPDATE','DELETE']LOOP
 expr:='public.authorization_whatsapp_overlay((SELECT public.authorization_whatsapp_read_context()),company_id,''can_view_marketing_whatsapp.'||CASE WHEN t<>'whatsapp_broadcasts'THEN'4'ELSE'3'END||''')';
 EXECUTE format('CREATE POLICY authorization_whatsapp_%s ON public.%I AS RESTRICTIVE FOR %s TO authenticated %s',lower(op),t,op,CASE op WHEN'INSERT'THEN'WITH CHECK('||expr||')'WHEN'DELETE'THEN'USING('||expr||')'ELSE'USING('||expr||')WITH CHECK('||expr||')'END);
 END LOOP;END LOOP;
END $policies$;
CREATE FUNCTION public.authorization_whatsapp_broadcast_visible(_id uuid)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT EXISTS(SELECT 1 FROM public.whatsapp_broadcasts b WHERE b.id=_id AND public.authorization_whatsapp_overlay((SELECT public.authorization_whatsapp_read_context()),b.company_id,'can_view_marketing_whatsapp.1'));$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_broadcast_visible(uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_broadcast_visible(uuid)TO authenticated;
CREATE POLICY authorization_whatsapp_read ON public.whatsapp_broadcast_recipients AS RESTRICTIVE FOR SELECT TO authenticated USING(public.authorization_whatsapp_broadcast_visible(broadcast_id));
-- New grants receive finite company message projections, never general CRM,
-- provider secrets, private reply sources or raw table grants.
CREATE FUNCTION public.authorization_whatsapp_messages(_company uuid,_number uuid DEFAULT NULL,_before timestamptz DEFAULT NULL,_before_id uuid DEFAULT NULL,_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT coalesce(jsonb_agg(x ORDER BY x.created_at DESC,x.id DESC),'[]')FROM(
 SELECT m.id,m.company_id,m.wa_number_id,m.wa_message_id,m.direction,m.from_phone,m.to_phone,m.message_type,m.content_text,(m.media_storage_path IS NOT NULL)AS media_available,m.delivery_status,m.created_at
 FROM public.whatsapp_messages m WHERE m.company_id=_company AND _company=public.get_effective_company_id()
 AND public.authorization_whatsapp_granted((SELECT public.authorization_whatsapp_read_context()),_company,'can_view_marketing_whatsapp.1')
 AND private.authorization_sedi_grant_eligible(_company,auth.uid(),'company')AND NOT coalesce((SELECT s.only_assigned OR s.only_my_warehouse FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND s.company_id=_company),false)AND private.commercial_actor_row_allowed(auth.uid(),_company,to_jsonb(m),'view')
 AND(_number IS NULL OR m.wa_number_id=_number)AND(_before IS NULL OR(m.created_at,m.id)<(_before,_before_id))ORDER BY m.created_at DESC,m.id DESC LIMIT greatest(1,least(_limit,100)))x;$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_messages(uuid,uuid,timestamptz,uuid,integer)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_messages(uuid,uuid,timestamptz,uuid,integer)TO authenticated;
CREATE FUNCTION private.authorization_whatsapp_source_granted(_company uuid,_actor uuid)RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _company=public.get_effective_company_id()AND private.authorization_sedi_grant_eligible(_company,_actor,'company')AND EXISTS(SELECT 1 FROM jsonb_each(private.authorization_whatsapp_context(_actor,_company)->_company::text)d WHERE(d.value->>'read_granted')::boolean IS TRUE);$fn$;
REVOKE ALL ON FUNCTION private.authorization_whatsapp_source_granted(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_whatsapp_senders(_company uuid)RETURNS TABLE(id uuid,company_id uuid,purpose text,display_name text,nome_account text,numero text,phone_number_id text,waba_id text,stato text,webhook_verified boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT n.id,n.company_id,n.purpose,n.display_name,n.nome_account,n.numero,n.phone_number_id,n.waba_id,n.stato,n.webhook_verified FROM public.ai_whatsapp_numbers n WHERE n.company_id=_company AND n.deleted_at IS NULL AND private.authorization_whatsapp_source_granted(_company,auth.uid());$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_senders(uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_senders(uuid)TO authenticated;
DO $capacity$DECLARE n integer;native text;BEGIN FOR n IN 1..4 LOOP
 native:=CASE n
 WHEN 1 THEN 'public.has_permission_for_company(auth.uid(),''can_view_marketing_whatsapp'',_company)OR public.has_permission_for_company(auth.uid(),''can_view_marketing_contacts'',_company)OR public.has_permission_for_company(auth.uid(),''can_view_marketing'',_company)OR public.has_permission_for_company(auth.uid(),''can_edit_marketing'',_company)'
 WHEN 2 THEN 'public.has_permission_for_company(auth.uid(),''can_edit_marketing_contacts'',_company)OR public.has_permission_for_company(auth.uid(),''can_edit_marketing'',_company)OR public.has_permission_for_company(auth.uid(),''can_edit_settings_integrations'',_company)'
 WHEN 3 THEN 'public.has_permission_for_company(auth.uid(),''can_edit_marketing_automations'',_company)OR public.has_permission_for_company(auth.uid(),''can_edit_automazioni'',_company)OR public.has_permission_for_company(auth.uid(),''can_edit_marketing'',_company)'
 ELSE 'public.has_permission_for_company(auth.uid(),''can_edit_settings_integrations'',_company)'END;
 EXECUTE format($def$CREATE FUNCTION private.authorization_whatsapp_%s_capacity(_company uuid,_scope text)RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''AS $body$ SELECT jsonb_build_object('domain_allowed',private.authorization_sedi_grant_eligible(_company,auth.uid(),_scope)AND NOT coalesce((SELECT s.only_assigned OR s.only_my_warehouse FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND s.company_id=_company),false)%s,'legacy_allowed',private.authorization_target_is_administrator(_company,auth.uid())OR %s);$body$;$def$,n,CASE WHEN n IN(2,3,4)THEN'AND NOT coalesce((SELECT s.sola_lettura FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND s.company_id=_company),false)'ELSE''END,native);
 EXECUTE format('REVOKE ALL ON FUNCTION private.authorization_whatsapp_%s_capacity(uuid,text)FROM PUBLIC,anon,authenticated,service_role',n);
 END LOOP;END $capacity$;
-- Extend the already reviewed SMS view instead of reopening any raw clone,
-- dispatcher, ACL or native view. Its complete original query remains nested.
DO $combined$
DECLARE original text;reference text;v record;
BEGIN
 SELECT * INTO v FROM pg_class WHERE oid=to_regclass('private.authorization_sms_conversation_messages');
 IF v.oid IS NULL OR NOT coalesce(v.reloptions@>ARRAY['security_invoker=true','security_barrier=true'],false)THEN RAISE EXCEPTION'WhatsApp SMS view dependency missing'USING ERRCODE='55000';END IF;
 original:=pg_get_viewdef(v.oid,true);
 CREATE TEMP VIEW authorization_whatsapp_sms_reference AS SELECT m.* FROM public.v_conversazioni_messaggi m WHERE m.canale IS DISTINCT FROM'sms'
 OR public.authorization_sms_overlay((SELECT public.authorization_sms_read_context()),m.company_id,'can_view_sms_marketing.3');
 reference:=pg_get_viewdef('pg_temp.authorization_whatsapp_sms_reference'::regclass,true);
 IF original IS DISTINCT FROM reference THEN RAISE EXCEPTION'WhatsApp SMS source requires review'USING ERRCODE='55000';END IF;
 EXECUTE 'CREATE OR REPLACE VIEW private.authorization_sms_conversation_messages WITH(security_invoker=true,security_barrier=true)AS SELECT m.* FROM('||regexp_replace(original,';[[:space:]]*$','')||')m WHERE m.canale IS DISTINCT FROM''whatsapp''OR public.authorization_whatsapp_overlay((SELECT public.authorization_whatsapp_read_context()),m.company_id,''can_view_marketing_whatsapp.1'')';
 IF EXISTS(SELECT 1 FROM pg_class WHERE oid=v.oid AND(relowner<>v.relowner OR relacl IS DISTINCT FROM v.relacl OR reloptions IS DISTINCT FROM v.reloptions))THEN RAISE EXCEPTION'WhatsApp SMS view privileges changed'USING ERRCODE='55000';END IF;
 DROP VIEW pg_temp.authorization_whatsapp_sms_reference;
END $combined$;
-- No binding, provider, queue or configuration is activated here.
COMMIT;
