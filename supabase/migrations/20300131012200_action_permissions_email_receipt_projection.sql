-- Delivery outcomes expose only native-visible documents or the caller's own
-- persisted outbox. No permissive policy or raw log grant is introduced.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
CREATE FUNCTION public.authorization_email_native_log_visible(_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 RETURN EXISTS(SELECT 1 FROM public.email_delivery_log WHERE id=_id);
 EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_native_log_visible(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_native_log_visible(uuid) TO authenticated;

CREATE FUNCTION public.authorization_email_own_outbox_visible(_company uuid,_id uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 RETURN EXISTS(SELECT 1 FROM public.email_outbox WHERE id=_id AND company_id=_company AND user_id=auth.uid()
  AND(procurement_context IS NULL OR public.authorization_email_overlay((SELECT public.authorization_email_read_context()),_company,'email_documenti.3')));
 EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_email_own_outbox_visible(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_own_outbox_visible(uuid,uuid) TO authenticated;

CREATE FUNCTION public.authorization_email_receipt_granted(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT coalesce((_context->_company::text->'email_caselle.6'->>'granted')::boolean,false)
 AND private.authorization_email_settings_eligible(_company,auth.uid(),'company');
$fn$;
REVOKE ALL ON FUNCTION public.authorization_email_receipt_granted(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_receipt_granted(jsonb,uuid) TO authenticated;

CREATE VIEW private.authorization_email_receipts WITH(security_barrier=true) AS
 SELECT l.id,l.company_id,l.sent_at,l.recipient,l.subject,l.status,l.delivered_at,l.opened_at,l.error_message,
 coalesce(ARRAY(SELECT value FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(l.metadata->'allegati')='array'
  THEN l.metadata->'allegati' ELSE '[]'::jsonb END)),ARRAY[]::text[]) AS attachments
 FROM public.email_delivery_log l
 WHERE public.authorization_email_overlay((SELECT public.authorization_email_read_context()),l.company_id,'email_caselle.6')
 AND(public.authorization_email_native_log_visible(l.id)
  OR(public.authorization_email_receipt_granted((SELECT public.authorization_email_read_context()),l.company_id)
   AND(public.authorization_email_own_outbox_visible(l.company_id,l.commercial_source_outbox_id)
    OR EXISTS(SELECT 1 FROM private.authorization_document_receipts d WHERE d.id=l.id))));
REVOKE ALL ON private.authorization_email_receipts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON private.authorization_email_receipts TO authenticated;

CREATE FUNCTION public.authorization_email_delivery_history(_company uuid,_limit integer DEFAULT 50)
RETURNS TABLE(id uuid,inviata_il timestamptz,destinatario text,oggetto text,stato text,consegnata_il timestamptz,aperta_il timestamptz,errore text,allegati text[])
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT id,sent_at,recipient,subject,status,delivered_at,opened_at,error_message,attachments
 FROM private.authorization_email_receipts WHERE company_id=_company ORDER BY sent_at DESC,id LIMIT greatest(1,least(coalesce(_limit,50),200));
$fn$;
REVOKE ALL ON FUNCTION public.authorization_email_delivery_history(uuid,integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_email_delivery_history(uuid,integer) TO authenticated;

CREATE FUNCTION private.authorization_email_receipt_capacity(_company uuid,_scope text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT jsonb_build_object('domain_allowed',private.authorization_email_settings_eligible(_company,auth.uid(),_scope),
  'legacy_allowed',private.authorization_target_is_administrator(_company,auth.uid()) OR public.has_permission_for_company(auth.uid(),'can_view_marketing_email',_company));
$fn$;
REVOKE ALL ON FUNCTION private.authorization_email_receipt_capacity(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
