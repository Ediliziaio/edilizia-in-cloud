-- Finanziamenti (Impostazioni → Finanziamenti): tre azioni.
--
-- Fonte nativa: can_view/can_edit_settings_finanziamenti, che resta il tetto.
--   eic_finanziarie                                        → .2 gestire finanziarie
--   eic_tabelle_finanziamento, _righe, eic_tabelle_noleggio → .3 gestire tassi e piani
--   lettura delle quattro tabelle                          → .1 consultare (negata: nessuna scrittura)
-- I preventivi leggono tassi e piani col proprio permesso: chi ha «consultare»
-- negata non li vede nemmeno lì. Un «consenti» non aggiunge niente.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_finanziamenti_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_finanziamenti_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_finanziamenti_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_settings_finanziamenti.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_finanziamenti.%' AND grant_check IS NOT NULL)<>3 THEN
  RAISE EXCEPTION 'Finanziamenti: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 3 azioni.
CREATE FUNCTION private.authorization_finanziamenti_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,3)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_settings_finanziamenti.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_finanziamenti_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_finanziamenti_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_view_settings_finanziamenti.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_view_settings_finanziamenti.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_finanziamenti_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_finanziamenti_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_finanziamenti_denied(private.authorization_finanziamenti_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sui finanziamenti non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_finanziamenti_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_finanziamenti_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE azione constant int:=CASE WHEN TG_TABLE_NAME='eic_finanziarie' THEN 2 ELSE 3 END;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP<>'INSERT' THEN PERFORM private.authorization_finanziamenti_assert(OLD.company_id,azione);END IF;
 IF TG_OP<>'DELETE' THEN PERFORM private.authorization_finanziamenti_assert(NEW.company_id,azione);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_finanziamenti_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_finanziamenti_read_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_finanziamenti_denied(private.authorization_finanziamenti_policy(private.authorization_request_actor(),_company),1); $fn$;
REVOKE ALL ON FUNCTION public.authorization_finanziamenti_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_finanziamenti_read_allowed(uuid) TO authenticated,service_role;

CREATE FUNCTION public.authorization_finanziamenti_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_finanziamenti_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_finanziamenti_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_finanziamenti_has_rules() TO authenticated,service_role;

DROP POLICY IF EXISTS authorization_finanziamenti_read ON public.eic_finanziarie;
CREATE POLICY authorization_finanziamenti_read ON public.eic_finanziarie AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_finanziamenti_has_rules()) OR public.authorization_finanziamenti_read_allowed(company_id));
DROP POLICY IF EXISTS authorization_finanziamenti_read ON public.eic_tabelle_finanziamento;
CREATE POLICY authorization_finanziamenti_read ON public.eic_tabelle_finanziamento AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_finanziamenti_has_rules()) OR public.authorization_finanziamenti_read_allowed(company_id));
DROP POLICY IF EXISTS authorization_finanziamenti_read ON public.eic_tabelle_finanziamento_righe;
CREATE POLICY authorization_finanziamenti_read ON public.eic_tabelle_finanziamento_righe AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_finanziamenti_has_rules()) OR public.authorization_finanziamenti_read_allowed(company_id));
DROP POLICY IF EXISTS authorization_finanziamenti_read ON public.eic_tabelle_noleggio;
CREATE POLICY authorization_finanziamenti_read ON public.eic_tabelle_noleggio AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_finanziamenti_has_rules()) OR public.authorization_finanziamenti_read_allowed(company_id));
DROP TRIGGER IF EXISTS zz_authorization_finanziamenti ON public.eic_finanziarie;
CREATE TRIGGER zz_authorization_finanziamenti BEFORE INSERT OR UPDATE OR DELETE ON public.eic_finanziarie
 FOR EACH ROW EXECUTE FUNCTION private.authorization_finanziamenti_guard();
DROP TRIGGER IF EXISTS zz_authorization_finanziamenti ON public.eic_tabelle_finanziamento;
CREATE TRIGGER zz_authorization_finanziamenti BEFORE INSERT OR UPDATE OR DELETE ON public.eic_tabelle_finanziamento
 FOR EACH ROW EXECUTE FUNCTION private.authorization_finanziamenti_guard();
DROP TRIGGER IF EXISTS zz_authorization_finanziamenti ON public.eic_tabelle_finanziamento_righe;
CREATE TRIGGER zz_authorization_finanziamenti BEFORE INSERT OR UPDATE OR DELETE ON public.eic_tabelle_finanziamento_righe
 FOR EACH ROW EXECUTE FUNCTION private.authorization_finanziamenti_guard();
DROP TRIGGER IF EXISTS zz_authorization_finanziamenti ON public.eic_tabelle_noleggio;
CREATE TRIGGER zz_authorization_finanziamenti BEFORE INSERT OR UPDATE OR DELETE ON public.eic_tabelle_noleggio
 FOR EACH ROW EXECUTE FUNCTION private.authorization_finanziamenti_guard();
COMMIT;
