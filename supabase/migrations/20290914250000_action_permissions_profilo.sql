-- Impostazioni → Profilo azienda: cinque azioni sulle colonne di companies.
--
-- Fonte nativa: la regola companies_aggiorna_propria (amministratore o «Profilo»
-- in modifica), che resta il tetto. Il «nega» ferma le scritture dal browser
-- (current_user authenticated, come companies_campi_protetti) di chi non è
-- amministratore:
--   .2 anagrafica: ragione sociale, contatti, sedi, prefisso commesse, dimensioni
--   .3 branding: logo e colori (brand_*)
--   .4 dati fiscali: partita IVA, codice fiscale, PEC, SDI, REA, conto bancario
--   .5 portale clienti: customer_portal_enabled
--   .1 consultare negata ferma tutte e quattro. L'azienda resta leggibile: la
--      legge tutta l'applicazione; la pagina la nasconde l'interfaccia.
-- Le altre colonne (automazioni, moduli, sicurezza…) hanno le loro regole.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_profilo_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_profilo_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_profilo_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_settings_profile.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_profile.%' AND grant_check IS NOT NULL)<>5 THEN
  RAISE EXCEPTION 'Profilo azienda: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 5 azioni.
CREATE FUNCTION private.authorization_profilo_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,5)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_settings_profile.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_profilo_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_profilo_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_view_settings_profile.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_view_settings_profile.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_profilo_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_profilo_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_profilo_denied(private.authorization_profilo_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa modifica del profilo aziendale non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_profilo_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_profilo_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 cambiate text[];
 anagrafica constant text[]:=ARRAY['business_name','phone','website','legal_address','legal_city','legal_postal_code',
  'legal_province','operational_address','operational_city','operational_postal_code','operational_province',
  'operational_lat','operational_lng','region','order_code_prefix','anno_fondazione','company_size','employee_count',
  'annual_revenue_range'];
 fiscali constant text[]:=ARRAY['vat_number','fiscal_code','pec','sdi_code','numero_rea','bank_iban','bank_name','bank_account_holder'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN NEW;END IF;
 cambiate:=ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW))k WHERE to_jsonb(NEW)->k IS DISTINCT FROM to_jsonb(OLD)->k);
 IF cambiate&&anagrafica THEN PERFORM private.authorization_profilo_assert(NEW.id,2);END IF;
 IF EXISTS(SELECT 1 FROM unnest(cambiate)k WHERE k='logo_url' OR k LIKE 'brand\_%') THEN PERFORM private.authorization_profilo_assert(NEW.id,3);END IF;
 IF cambiate&&fiscali THEN PERFORM private.authorization_profilo_assert(NEW.id,4);END IF;
 IF 'customer_portal_enabled'=ANY(cambiate) THEN PERFORM private.authorization_profilo_assert(NEW.id,5);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_profilo_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_profilo ON public.companies;
CREATE TRIGGER zz_authorization_profilo BEFORE UPDATE ON public.companies
 -- Edge function, funzioni del database e script passano; il browser no (come companies_campi_protetti).
 -- Il WHEN si valuta con l'utente di chi scrive: dentro la funzione definer current_user è il proprietario.
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_profilo_guard();
COMMIT;
