BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE TABLE private.authorization_sms_message_origins(
 message_id uuid PRIMARY KEY REFERENCES public.sms_messages(id)ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES public.companies(id)ON DELETE CASCADE,
 actor_id uuid NOT NULL,contact_id uuid
);
ALTER TABLE private.authorization_sms_message_origins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.authorization_sms_message_origins FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION private.authorization_sms_send_authority(_company uuid,_actor uuid,_campaign uuid DEFAULT NULL,_sending boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb;positive boolean;c public.sms_campaigns;native boolean;
BEGIN
 IF _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=_actor AND NOT coalesce(is_blocked,false))OR NOT(private.authorization_target_in_company(_company,_actor)OR private.authorization_target_is_administrator(_company,_actor))THEN RETURN '{"allowed":false,"granted":false}'::jsonb;END IF;
 context:=private.authorization_sms_write_context(_actor,_company);positive:=public.authorization_sms_granted(context,_company,'can_view_sms_marketing.2');
 IF NOT public.authorization_sms_overlay(context,_company,'can_view_sms_marketing.2')THEN RETURN '{"allowed":false,"granted":false}'::jsonb;END IF;
 IF _campaign IS NULL THEN RETURN jsonb_build_object('allowed',true,'granted',positive);END IF;
 SELECT * INTO c FROM public.sms_campaigns WHERE id=_campaign AND company_id=_company;
 IF NOT FOUND OR(_sending AND c.stato<>'in_corso')OR(NOT _sending AND c.stato NOT IN('bozza','pianificata'))THEN RETURN '{"allowed":false,"granted":false}'::jsonb;END IF;
 native:=private.authorization_target_is_administrator(_company,_actor)OR public.has_permission_for_company(_actor,'can_view_sms_marketing',_company);
 RETURN jsonb_build_object('allowed',(positive OR native)AND(NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=_company AND p.resource_type='campaign'AND p.resource_id=_campaign)OR coalesce((private.commercial_decision(_actor,_company,'campaign',_campaign,'view')->>'allowed')::boolean,false)),'granted',positive);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sms_send_authority(uuid,uuid,uuid,boolean)FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.authorization_sms_send_check(_company uuid,_actor uuid,_campaign uuid DEFAULT NULL,_sending boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT private.authorization_sms_send_authority(_company,_actor,_campaign,_sending);$fn$;
REVOKE ALL ON FUNCTION public.authorization_sms_send_check(uuid,uuid,uuid,boolean)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sms_send_check(uuid,uuid,uuid,boolean)TO service_role;
CREATE FUNCTION public.authorization_sms_recipient_check(_company uuid,_actor uuid,_campaign uuid,_contact uuid,_recipient text,_message text,_sender text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE authority jsonb:=private.authorization_sms_send_authority(_company,_actor,_campaign,true);
BEGIN
 RETURN authority->>'allowed'='true'AND EXISTS(SELECT 1 FROM public.sms_contacts sc JOIN public.sms_campaigns c ON c.company_id=sc.company_id AND c.id=_campaign AND c.messaggio=_message AND c.mittente=_sender
 WHERE sc.company_id=_company AND sc.id=_contact AND btrim(sc.telefono)=_recipient AND _recipient~'^\+[0-9]{7,15}$'AND sc.consenso_marketing IS TRUE AND sc.opt_out IS FALSE
 AND(coalesce(cardinality(c.filtro_tags),0)=0 OR sc.tags&&c.filtro_tags));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_sms_recipient_check(uuid,uuid,uuid,uuid,text,text,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sms_recipient_check(uuid,uuid,uuid,uuid,text,text,text)TO service_role;
CREATE FUNCTION public.authorization_sms_message_check(_company uuid,_actor uuid,_message uuid,_recipient text,_body text,_contact uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE authority jsonb:=private.authorization_sms_send_authority(_company,_actor,NULL,false);m public.sms_messages;source jsonb;origin private.authorization_sms_message_origins;
BEGIN
 IF authority->>'allowed'IS DISTINCT FROM'true'THEN RETURN false;END IF;
 SELECT * INTO m FROM public.sms_messages WHERE id=_message AND company_id=_company AND created_by=_actor AND direction='outbound'AND status='queued'AND to_number=_recipient AND body=_body;
 IF NOT FOUND THEN RETURN false;END IF;
 SELECT * INTO origin FROM private.authorization_sms_message_origins WHERE message_id=_message;
 IF FOUND AND(origin.company_id<>_company OR origin.actor_id<>_actor OR origin.contact_id IS DISTINCT FROM _contact)THEN RETURN false;END IF;
 IF m.commercial_manual_opportunity_id IS NOT NULL OR m.commercial_manual_calendar_id IS NOT NULL THEN
 source:=public.commercial_message_manual_context(p_company_id=>_company,p_channel=>'sms',p_opportunity_id=>m.commercial_manual_opportunity_id,p_calendar_id=>m.commercial_manual_calendar_id,p_contact_id=>_contact,p_to=>m.to_number,p_actor_id=>_actor);
 ELSE
 source:=public.commercial_message_send_context(p_company_id=>_company,p_channel=>'sms',p_queue_id=>m.commercial_source_queue_id,p_reply_to_id=>m.commercial_reply_to_id,p_contact_id=>_contact,p_to=>m.to_number,p_actor_id=>_actor);
 END IF;
 IF source->>'allowed'IS DISTINCT FROM'true'THEN RETURN false;END IF;
 INSERT INTO private.authorization_sms_message_origins(message_id,company_id,actor_id,contact_id)VALUES(_message,_company,_actor,_contact)ON CONFLICT(message_id)DO NOTHING;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_sms_message_check(uuid,uuid,uuid,text,text,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sms_message_check(uuid,uuid,uuid,text,text,uuid)TO service_role;
CREATE FUNCTION public.authorization_sms_status_check(_company uuid,_actor uuid,_provider text)RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE context jsonb:=private.authorization_sms_context(_actor,_company);
BEGIN
 IF _actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=_actor AND NOT coalesce(is_blocked,false))OR NOT(private.authorization_target_in_company(_company,_actor)OR private.authorization_target_is_administrator(_company,_actor))OR NOT public.authorization_sms_overlay(context,_company,'can_view_sms_marketing.3')THEN RETURN false;END IF;
 -- Default preserves the native status reader; a new grant has a finite,
 -- persisted receipt source rather than arbitrary provider identifiers.
 IF NOT public.authorization_sms_granted(context,_company,'can_view_sms_marketing.3')THEN RETURN true;END IF;
 RETURN EXISTS(SELECT 1 FROM public.sms_messages m WHERE m.company_id=_company AND m.telnyx_id=_provider AND private.commercial_actor_row_allowed(_actor,_company,to_jsonb(m),'view'))
 OR EXISTS(SELECT 1 FROM public.sms_logs l WHERE l.company_id=_company AND l.telnyx_message_id=_provider AND private.commercial_actor_row_allowed(_actor,_company,to_jsonb(l),'view'))
 OR EXISTS(SELECT 1 FROM public.sms_log l JOIN public.sms_campaigns c ON c.id=l.campagna_id AND c.company_id=l.company_id WHERE l.company_id=_company AND(l.provider_message_id=_provider OR l.telnyx_message_id=_provider)
 AND(NOT EXISTS(SELECT 1 FROM public.commercial_resource_policies p WHERE p.company_id=_company AND p.resource_type='campaign'AND p.resource_id=c.id)OR coalesce((private.commercial_decision(_actor,_company,'campaign',c.id,'view')->>'allowed')::boolean,false)));
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_sms_status_check(uuid,uuid,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sms_status_check(uuid,uuid,text)TO service_role;
COMMIT;
