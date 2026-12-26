-- Gestione Fornitori: quattro azioni (consultare, creare, modificare,
-- archiviare) sulla tabella suppliers.
--
-- Fonti native: due, e restano loro a decidere. Leggono can_view_orders o
-- can_view_settings_suppliers; scrivono can_edit_orders o
-- can_edit_settings_suppliers (cancella solo il secondo). Il flag
-- can_manage_suppliers non entra in nessuna regola. Un «consenti» qui non
-- aggiunge niente; un «nega» toglie:
--   insert                       → .2 creare
--   is_active, delete            → .4 archiviare
--   ogni altra colonna           → .3 modificare
--   select                       → .1 consultare (negata: nessuna scrittura)
-- Il fornitore creato in automatico dall'import di una fattura nasce dentro
-- il trigger acquisti_fornitore_automatico_da_fattura: passa, come ogni
-- scrittura fatta dai trigger di altre tabelle (profondità >1).
-- Censimento del 08/12/2026 (produzione): scrivono su suppliers
-- accordi_fornitori_conferma, acquisti_crea_fornitore_da_cedente,
-- acquisti_fornitore_automatico_da_fattura (definer) e le RPC commerciali.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_fornitori_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_fornitori_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_fornitori_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id=ANY(ARRAY['can_manage_suppliers.1','can_manage_suppliers.2','can_manage_suppliers.3','can_manage_suppliers.4']);
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_manage_suppliers.%' AND grant_check IS NOT NULL)<>4 THEN
  RAISE EXCEPTION 'Fornitori: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle quattro azioni.
CREATE FUNCTION private.authorization_fornitori_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM unnest(ARRAY['can_manage_suppliers.1','can_manage_suppliers.2','can_manage_suppliers.3','can_manage_suppliers.4'])a
  WHERE coalesce(s.action_permissions->'actions'->a->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_fornitori_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_fornitori_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_manage_suppliers.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_manage_suppliers.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_fornitori_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_fornitori_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_fornitori_denied(private.authorization_fornitori_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sui fornitori non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_fornitori_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_fornitori_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE prima jsonb;dopo jsonb;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='INSERT' THEN
  PERFORM private.authorization_fornitori_assert(NEW.company_id,2);RETURN NEW;END IF;
 IF TG_OP='DELETE' THEN PERFORM private.authorization_fornitori_assert(OLD.company_id,4);RETURN OLD;END IF;
 prima:=to_jsonb(OLD)-'updated_at';dopo:=to_jsonb(NEW)-'updated_at';
 IF prima->'is_active' IS DISTINCT FROM dopo->'is_active' THEN PERFORM private.authorization_fornitori_assert(NEW.company_id,4);END IF;
 IF (prima-'is_active') IS DISTINCT FROM (dopo-'is_active') THEN
  PERFORM private.authorization_fornitori_assert(NEW.company_id,3);
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN PERFORM private.authorization_fornitori_assert(OLD.company_id,3);END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_fornitori_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Per la regola di lettura: vero salvo «consultare» negata.
CREATE FUNCTION public.authorization_fornitori_read_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_fornitori_denied(private.authorization_fornitori_policy(private.authorization_request_actor(),_company),1); $fn$;
REVOKE ALL ON FUNCTION public.authorization_fornitori_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_fornitori_read_allowed(uuid) TO authenticated,service_role;

-- Chi ha almeno una regola esplicita sui fornitori, in qualche azienda: senza,
-- la regola di lettura non chiama niente riga per riga.
CREATE FUNCTION public.authorization_fornitori_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_fornitori_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_fornitori_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_fornitori_has_rules() TO authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_fornitori ON public.suppliers;
CREATE TRIGGER zz_authorization_fornitori BEFORE INSERT OR UPDATE OR DELETE ON public.suppliers
 FOR EACH ROW EXECUTE FUNCTION private.authorization_fornitori_guard();
DROP POLICY IF EXISTS authorization_fornitori_read ON public.suppliers;
CREATE POLICY authorization_fornitori_read ON public.suppliers AS RESTRICTIVE FOR SELECT TO authenticated
 USING(NOT (SELECT public.authorization_fornitori_has_rules()) OR public.authorization_fornitori_read_allowed(company_id));
COMMIT;
