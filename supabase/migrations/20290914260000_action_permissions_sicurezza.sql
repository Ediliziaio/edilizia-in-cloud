-- Impostazioni → Sicurezza e privacy: quattro azioni.
--
-- Le prime tre passano dalla edge function gdpr-compliance (service role), che
-- chiede a authorization_sicurezza_negata prima di agire:
--   get_consents, get_requests → .1 consultare la propria privacy
--   update_consent             → .2 gestire i propri consensi
--   request_export             → .3 richiedere l'esportazione personale
--   .1 negata ferma anche .2 e .3.
-- La quarta, l'archivio completo dell'azienda, passa da registra_esportazione_crm
-- (oggetto archivio_azienda): un trigger sulla riga crm_exported, come per
-- «Esporta clienti». Vale da sé.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_sicurezza_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_sicurezza_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_sicurezza_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_settings_security.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_security.%' AND grant_check IS NOT NULL)<>4 THEN
  RAISE EXCEPTION 'Sicurezza: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 4 azioni.
CREATE FUNCTION private.authorization_sicurezza_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,4)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_settings_security.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_sicurezza_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei, o la consultazione per le prime tre).
CREATE FUNCTION private.authorization_sicurezza_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT (_action<4 AND coalesce(_policy->'can_view_settings_security.1'->>'decision','')='deny')
  OR coalesce(_policy->('can_view_settings_security.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_sicurezza_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_sicurezza_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_sicurezza_denied(private.authorization_sicurezza_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione di privacy non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sicurezza_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

-- Per la edge function: l'utente e l'azienda li ha già verificati lei (token e profilo).
CREATE FUNCTION public.authorization_sicurezza_negata(_user uuid,_company uuid,_action int)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _company IS NOT NULL AND private.authorization_sicurezza_denied(private.authorization_sicurezza_policy(_user,_company),_action); $fn$;
REVOKE ALL ON FUNCTION public.authorization_sicurezza_negata(uuid,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sicurezza_negata(uuid,uuid,int) TO service_role;

CREATE FUNCTION private.authorization_sicurezza_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_sicurezza_assert(NEW.company_id,4);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sicurezza_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_sicurezza ON public.user_audit_log;
CREATE TRIGGER zz_authorization_sicurezza BEFORE INSERT ON public.user_audit_log
 FOR EACH ROW WHEN (NEW.action='crm_exported' AND NEW.details->>'oggetto'='archivio_azienda')
 EXECUTE FUNCTION private.authorization_sicurezza_guard();
COMMIT;
