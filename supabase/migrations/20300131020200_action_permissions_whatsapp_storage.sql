BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';
-- Invoker RLS on the acquired DDT remains authoritative. A WhatsApp denial
-- cannot revoke an independently visible document referencing its old bucket.
CREATE FUNCTION public.authorization_whatsapp_media_allowed(_context jsonb,_bucket text,_name text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE company uuid;
BEGIN
 IF _bucket IS DISTINCT FROM'whatsapp-media'THEN RETURN true;END IF;
 BEGIN company:=split_part(_name,'/',1)::uuid;EXCEPTION WHEN invalid_text_representation THEN RETURN false;END;
 IF public.authorization_whatsapp_overlay(_context,company,'can_view_marketing_whatsapp.1')THEN RETURN true;END IF;
 RETURN EXISTS(SELECT 1 FROM public.ddt_ricezione d WHERE d.company_id=company AND d.ddt_file_bucket='whatsapp-media'AND d.ddt_file_url=_name);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_media_allowed(jsonb,text,text)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_media_allowed(jsonb,text,text)TO authenticated;
CREATE POLICY authorization_whatsapp_media ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
USING(public.authorization_whatsapp_media_allowed((SELECT public.authorization_whatsapp_read_context()),bucket_id,name));
CREATE FUNCTION public.authorization_whatsapp_granted_media(_company uuid,_message uuid)RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT m.media_storage_path FROM public.whatsapp_messages m WHERE m.id=_message AND m.company_id=_company AND _company=public.get_effective_company_id()
 AND public.authorization_whatsapp_granted((SELECT public.authorization_whatsapp_read_context()),_company,'can_view_marketing_whatsapp.1')
 AND private.authorization_sedi_grant_eligible(_company,auth.uid(),'company')AND NOT coalesce((SELECT s.only_assigned OR s.only_my_warehouse FROM public.staff_permissions s WHERE s.user_id=auth.uid()AND s.company_id=_company),false)
 AND private.commercial_actor_row_allowed(auth.uid(),_company,to_jsonb(m),'view')AND split_part(m.media_storage_path,'/',1)=_company::text;$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_granted_media(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_granted_media(uuid,uuid)TO authenticated;
CREATE FUNCTION public.authorization_whatsapp_media_source(_company uuid,_message uuid)RETURNS text LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
AS $fn$ SELECT coalesce((SELECT m.media_storage_path FROM public.whatsapp_messages m WHERE m.id=_message AND m.company_id=_company AND split_part(m.media_storage_path,'/',1)=_company::text),public.authorization_whatsapp_granted_media(_company,_message));$fn$;
REVOKE ALL ON FUNCTION public.authorization_whatsapp_media_source(uuid,uuid)FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_whatsapp_media_source(uuid,uuid)TO authenticated;
COMMIT;
