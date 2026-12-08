-- Il controllo «numero già collegato altrove» scambiava per un'altra
-- integrazione il gemello del bot operativo (07/12/2026).
--
-- Quando un numero WhatsApp Locale con scopo «operativo» si collega, il trigger
-- di 20290814100000 crea in ai_whatsapp_numbers una riga gemella con lo STESSO
-- numero (provider 'openwa', openwa_session_id = la sessione). Il webhook, subito
-- dopo, chiede company_openwa_identity_conflict(telefono): la funzione cercava il
-- numero anche in ai_whatsapp_numbers, trovava il gemello appena creato e metteva
-- in quarantena la sessione («Numero già collegato ad altra azienda: revoca in
-- corso»). Successo al primo collegamento vero su Demo Azienda 2.
--
-- Il gemello non è un'altra integrazione: è il numero Locale stesso, e i numeri
-- Locale fra loro sono già tenuti unici da company_openwa_phone_uidx. Si ignorano
-- quindi le righe con openwa_session_id. Il resto della funzione è identico.
-- Idempotente (CREATE OR REPLACE mantiene i GRANT).

CREATE OR REPLACE FUNCTION public.company_openwa_identity_conflict(p_phone text)
RETURNS boolean LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE hit boolean;
BEGIN
 IF p_phone IS NULL THEN RETURN false; END IF;
 IF to_regclass('public.openwa_numbers') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.openwa_numbers WHERE deleted_at IS NULL AND regexp_replace(numero,''[^0-9]'','''',''g'')=$1)' INTO hit USING p_phone;
  IF hit THEN RETURN true; END IF;
 END IF;
 IF to_regclass('public.ai_whatsapp_numbers') IS NOT NULL THEN
  EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.ai_whatsapp_numbers WHERE stato IS DISTINCT FROM ''removed'' AND openwa_session_id IS NULL AND regexp_replace(numero,''[^0-9]'','''',''g'')=$1)' INTO hit USING p_phone;
  IF hit THEN RETURN true; END IF;
 END IF;
 RETURN false;
END $$;
REVOKE ALL ON FUNCTION public.company_openwa_identity_conflict(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.company_openwa_identity_conflict(text) TO service_role;
