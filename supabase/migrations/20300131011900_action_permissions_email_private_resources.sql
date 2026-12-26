-- Explicit email grants never substitute for the private mailbox/source fence.
-- The native inherited path remains byte-for-byte unchanged in its commands.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION private.authorization_email_message_visible(_company uuid,_message uuid,_actor uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _actor IS NOT NULL AND _actor=private.authorization_request_actor()
 AND NOT public.utente_bloccato() AND EXISTS(
  SELECT 1 FROM public.email_inbox i WHERE i.id=_message AND i.company_id=_company
  AND(i.user_id=_actor OR(i.user_id IS NULL AND i.company_id=public.get_my_company_id()
    AND public.is_email_staff_interno()) OR public.has_role(_actor,'super_admin'::public.app_role))
  AND public.commercial_row_access(i.company_id,to_jsonb(i))
  AND(NOT i.commercial_unresolved OR public.commercial_is_admin(i.company_id)));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_message_visible(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.authorization_email_resource_guard(_id uuid,_kind text,_action text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();company uuid;context jsonb;message uuid;
BEGIN
 IF actor IS NULL OR NOT EXISTS(SELECT 1 FROM public.staff_permissions s
  CROSS JOIN LATERAL jsonb_each(coalesce(s.action_permissions->'actions','{}'::jsonb)) r
  WHERE s.user_id=actor AND r.key LIKE 'email_operativa.%' AND r.value->>'decision' IS DISTINCT FROM 'inherit') THEN RETURN;END IF;
 IF _kind='message' THEN SELECT company_id,id INTO company,message FROM public.email_inbox WHERE id=_id FOR SHARE;
 ELSIF _kind='load' THEN SELECT company_id,email_id INTO company,message FROM public.email_ddt_carico WHERE id=_id FOR SHARE;
 ELSIF _kind='deadline' THEN SELECT company_id,email_id INTO company,message FROM public.email_scadenza_bozza WHERE id=_id FOR SHARE;
 ELSIF _kind='sequence' THEN SELECT company_id INTO company FROM public.sequenze WHERE id=_id;
 ELSIF _kind='sequence_run' THEN SELECT company_id INTO company FROM public.sequenze_esecuzioni WHERE id=_id;
 ELSIF _kind='sequence_send' THEN SELECT company_id INTO company FROM public.sequenze_invii WHERE id=_id;
 ELSIF _kind='cleanup' THEN SELECT company_id INTO company FROM public.bonifica_azioni WHERE id=_id;
 ELSIF _kind='company' THEN company:=public.get_effective_company_id();
 ELSE RAISE EXCEPTION 'Unknown email resource' USING ERRCODE='22023';END IF;
 IF company IS NULL THEN RAISE EXCEPTION 'Email resource unavailable' USING ERRCODE='42501';END IF;
 -- The runtime deliberately ignores stale operational rules after promotion.
 -- Keep that same native administrator path here.
 IF private.authorization_target_is_administrator(company,actor) THEN RETURN;END IF;
 context:=private.authorization_email_write_context(company);
 IF _action<>ALL(ARRAY['email_operativa.8','email_operativa.10','email_operativa.11'])
  OR NOT public.authorization_email_overlay(context,company,'email_operativa.1')
  OR NOT public.authorization_email_overlay(context,company,'email_operativa.2')
  OR NOT public.authorization_email_overlay(context,company,_action)
  OR(message IS NOT NULL AND NOT private.authorization_email_message_visible(company,message,actor)) THEN
  RAISE EXCEPTION 'Email operation denied' USING ERRCODE='42501';END IF;
END $fn$;
-- CREATE OR REPLACE retains the exact existing public command ACL.
COMMIT;
