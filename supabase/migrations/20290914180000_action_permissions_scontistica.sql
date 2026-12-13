-- Scontistica e approvazione degli sconti.
--
-- Impostazioni → Scontistica (can_view_settings_scontistica), tabella
-- public.discount_rules; fonte nativa il permesso stesso, che resta il tetto:
--   regola di un venditore (salesperson_id valorizzato)  → .3 gestire limiti dei venditori
--   ogni altra regola (fasce)                           → .2 modificare fasce sconto
--   lettura                                             → .1 consultare (negata: nessuna scrittura)
-- Approvazione sconti (can_approve_discounts), tabella public.quote_approvals:
--   decidere o cancellare una richiesta                 → .1 approvare sconto oltre soglia
-- La .2 («impostare sconto nei limiti») vive sul preventivo, dentro le regole
-- commerciali che questa migrazione non tocca: resta all'interfaccia.
-- Chiedere un'approvazione resta di chi prepara il preventivo. Un «consenti»
-- non aggiunge niente, un «nega» toglie.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_scontistica_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_scontistica_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_scontistica_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_settings_scontistica.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_scontistica.%' AND grant_check IS NOT NULL)<>3 THEN
  RAISE EXCEPTION 'Scontistica: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 3 azioni.
CREATE FUNCTION private.authorization_scontistica_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,3)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_settings_scontistica.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_scontistica_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_scontistica_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_view_settings_scontistica.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_view_settings_scontistica.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_scontistica_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_scontistica_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_scontistica_denied(private.authorization_scontistica_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sulla scontistica non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_scontistica_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_approva_sconti_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_approva_sconti_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_approva_sconti_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_approve_discounts.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_approve_discounts.%' AND grant_check IS NOT NULL)<>2 THEN
  RAISE EXCEPTION 'Approvazione sconti: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 2 azioni.
CREATE FUNCTION private.authorization_approva_sconti_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,2)g
  WHERE coalesce(s.action_permissions->'actions'->('can_approve_discounts.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_approva_sconti_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_approva_sconti_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_approve_discounts.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_approve_discounts.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_approva_sconti_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_approva_sconti_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_approva_sconti_denied(private.authorization_approva_sconti_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Non puoi approvare questo sconto.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_approva_sconti_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_scontistica_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP<>'INSERT' THEN PERFORM private.authorization_scontistica_assert(OLD.company_id,CASE WHEN OLD.salesperson_id IS NOT NULL THEN 3 ELSE 2 END);END IF;
 IF TG_OP<>'DELETE' THEN PERFORM private.authorization_scontistica_assert(NEW.company_id,CASE WHEN NEW.salesperson_id IS NOT NULL THEN 3 ELSE 2 END);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_scontistica_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_approva_sconti_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF pg_trigger_depth()>1 OR TG_OP='INSERT' THEN RETURN coalesce(NEW,OLD);END IF;
 PERFORM private.authorization_approva_sconti_assert(OLD.company_id,1);
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN PERFORM private.authorization_approva_sconti_assert(NEW.company_id,1);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_approva_sconti_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_scontistica_read_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_scontistica_denied(private.authorization_scontistica_policy(private.authorization_request_actor(),_company),1); $fn$;
REVOKE ALL ON FUNCTION public.authorization_scontistica_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_scontistica_read_allowed(uuid) TO authenticated,service_role;

CREATE FUNCTION public.authorization_scontistica_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_scontistica_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_scontistica_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_scontistica_has_rules() TO authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_scontistica ON public.discount_rules;
CREATE TRIGGER zz_authorization_scontistica BEFORE INSERT OR UPDATE OR DELETE ON public.discount_rules
 FOR EACH ROW EXECUTE FUNCTION private.authorization_scontistica_guard();
DROP POLICY IF EXISTS authorization_scontistica_read ON public.discount_rules;
CREATE POLICY authorization_scontistica_read ON public.discount_rules AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_scontistica_has_rules()) OR public.authorization_scontistica_read_allowed(company_id));
DROP TRIGGER IF EXISTS zz_authorization_approva_sconti ON public.quote_approvals;
CREATE TRIGGER zz_authorization_approva_sconti BEFORE INSERT OR UPDATE OR DELETE ON public.quote_approvals
 FOR EACH ROW EXECUTE FUNCTION private.authorization_approva_sconti_guard();
COMMIT;
