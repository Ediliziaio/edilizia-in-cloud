-- Firma elettronica: le cinque azioni sulle edge function e sulle letture.
--
-- Scritture: su signature_requests e fea_audit_log il browser non scrive
-- (nessuna regola di scrittura per authenticated): scrivono solo le edge
-- function, col service role. Per questo il controllo è una funzione che le
-- edge function chiamano (_shared/authorizationFirma.ts) prima di agire:
--   fea-richiedi-firma, send-quote-signature   → .2 preparare + .3 inviare
--     (+ .5 annullare quando l'invio chiude richieste ancora aperte)
--   generate-signature-token                   → .2 preparare
--   fea-pdf-firmato                            → .4 esito e documento firmato
-- Chi non ha regole esplicite (oggi: tutti) passa: decidono i controlli che
-- la funzione fa già (permesso del documento, azienda).
--
-- Letture: «consultare pratiche» (.1) su signature_requests e fea_audit_log
-- toglie le righe SOLO se negata. Lo stato di una firma compare anche nei
-- preventivi e nelle commesse a chi non ha l'area FEA: un «consenti» senza la
-- fonte nativa non deve nascondere niente.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

-- Per le edge function (service role). Restituisce false solo per una regola
-- esplicita che toglie l'azione; per le letture (.1, .4) solo per un «nega».
CREATE FUNCTION public.authorization_firma_action_check(_company uuid,_actor uuid,_action int)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE azione text;policy jsonb;
BEGIN
 IF _company IS NULL OR _actor IS NULL OR _action IS NULL OR _action NOT BETWEEN 1 AND 5 THEN RETURN false;END IF;
 azione:='can_view_firma_elettronica.'||_action;
 IF private.authorization_target_is_administrator(_company,_actor) THEN RETURN true;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=_actor;
 IF coalesce(policy->'can_view_firma_elettronica.1'->>'decision','inherit')='deny' THEN RETURN false;END IF;
 IF coalesce(policy->azione->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 IF _action IN(1,4) THEN RETURN policy->azione->>'decision'<>'deny';END IF;
 RETURN private.authorization_firma_allowed(private.authorization_firma_context(_actor,_company),_company,azione);
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_firma_action_check(uuid,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_firma_action_check(uuid,uuid,int) TO service_role;

CREATE FUNCTION public.authorization_firma_read_allowed(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT _context IS NULL OR _company IS NULL
  OR coalesce(_context->'companies'->_company::text->'policy'->'can_view_firma_elettronica.1'->>'decision','inherit')<>'deny';
$fn$;
REVOKE ALL ON FUNCTION public.authorization_firma_read_allowed(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_firma_read_allowed(jsonb,uuid) TO authenticated,service_role;

DO $agganci$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['signature_requests','fea_audit_log'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN RAISE EXCEPTION 'Firma elettronica: tabella % assente',t USING ERRCODE='55000';END IF;
  EXECUTE format('DROP POLICY IF EXISTS authorization_firma_read ON public.%I',t);
  EXECUTE format('CREATE POLICY authorization_firma_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING((SELECT public.authorization_firma_read_context()) IS NULL
    OR public.authorization_firma_read_allowed((SELECT public.authorization_firma_read_context()),company_id))',t);
 END LOOP;
END $agganci$;
COMMIT;
