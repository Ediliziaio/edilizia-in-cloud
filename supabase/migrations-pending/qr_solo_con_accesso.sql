-- Difetto 69 delle guide: un QR «Solo chi ha fatto l'accesso» non si apriva a nessuno, perché la funzione
-- pubblica cercava solo access_level='public'. Ora lo apre chi è collegato e lavora nella stessa azienda
-- (non i clienti né i segnalatori, non un utente bloccato, non un'altra azienda). Chi non è collegato
-- riceve solo «serve l'accesso». I permessi di esecuzione restano quelli di prima.
-- IN ATTESA del sì di Florin: poi si applica con apply_migration, si sposta in supabase/migrations con la
-- versione registrata e si riallinea il registro.
CREATE OR REPLACE FUNCTION public.authorization_resolve_public_qr(_token text,_user_agent text DEFAULT NULL,_referrer text DEFAULT NULL,_device jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE qr public.company_qr_codes;destination text;
BEGIN
 IF _token IS NULL OR length(_token) NOT BETWEEN 1 AND 512 THEN RETURN '{"available":false}'::jsonb;END IF;
 SELECT * INTO qr FROM public.company_qr_codes WHERE public_token=_token
  AND status='active' AND (expires_at IS NULL OR expires_at>now()) FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"available":false}'::jsonb;END IF;
 IF qr.access_level IS DISTINCT FROM 'public' THEN
  IF auth.uid() IS NULL THEN RETURN '{"available":false,"login_required":true}'::jsonb;END IF;
  IF NOT (
   EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=auth.uid() AND r.role::text='super_admin')
   OR (
    (EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND p.company_id=qr.company_id)
     OR EXISTS(SELECT 1 FROM public.multi_company_access m WHERE m.user_id=auth.uid() AND m.company_id=qr.company_id
                AND m.status='active' AND (m.expires_at IS NULL OR m.expires_at>now())))
    AND EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=auth.uid()
                AND r.role::text NOT IN ('customer','referrer','produttore_admin'))
   )
  ) OR EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND coalesce(p.is_blocked,false))
  THEN RETURN '{"available":false}'::jsonb;END IF;
 END IF;
 destination:=btrim(qr.destination_url);
 IF destination !~* '^(https?://[^[:space:]/?#]+(/|[?#]|$)|mailto:[^[:space:]]+|tel:[^[:space:]]+|/($|[^/]))' THEN
  RETURN '{"available":false}'::jsonb;END IF;
 INSERT INTO public.company_qr_scan_logs(company_id,qr_code_id,scan_status,user_agent,referrer,device_info)
 VALUES(qr.company_id,qr.id,'opened',left(_user_agent,2048),left(_referrer,4096),
  jsonb_build_object('language',left(_device->>'language',128),'platform',left(_device->>'platform',128)));
 RETURN jsonb_build_object('available',true,'name',qr.name,'destination_url',destination);
END $fn$;
NOTIFY pgrst,'reload schema';
