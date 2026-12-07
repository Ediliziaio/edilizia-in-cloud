-- Additive public-client bridge, released before granular QR restrictions.
-- Existing table policies, grants, permissions and account data are unchanged.
BEGIN;
CREATE FUNCTION public.authorization_resolve_public_qr(_token text,_user_agent text DEFAULT NULL,_referrer text DEFAULT NULL,_device jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE qr public.company_qr_codes;destination text;
BEGIN
 IF _token IS NULL OR length(_token) NOT BETWEEN 1 AND 512 THEN RETURN '{"available":false}'::jsonb;END IF;
 SELECT * INTO qr FROM public.company_qr_codes WHERE public_token=_token
  AND access_level='public' AND status='active' AND (expires_at IS NULL OR expires_at>now()) FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"available":false}'::jsonb;END IF;
 destination:=btrim(qr.destination_url);
 IF destination !~* '^(https?://[^[:space:]/?#]+(/|[?#]|$)|mailto:[^[:space:]]+|tel:[^[:space:]]+|/($|[^/]))' THEN
  RETURN '{"available":false}'::jsonb;END IF;
 INSERT INTO public.company_qr_scan_logs(company_id,qr_code_id,scan_status,user_agent,referrer,device_info)
 VALUES(qr.company_id,qr.id,'opened',left(_user_agent,2048),left(_referrer,4096),
  jsonb_build_object('language',left(_device->>'language',128),'platform',left(_device->>'platform',128)));
 RETURN jsonb_build_object('available',true,'name',qr.name,'destination_url',destination);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_resolve_public_qr(text,text,text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.authorization_resolve_public_qr(text,text,text,jsonb) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
