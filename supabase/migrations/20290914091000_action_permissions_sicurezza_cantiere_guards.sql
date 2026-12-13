-- Sicurezza Cantiere: le quattro azioni sulle scritture e sulle letture.
--
-- Scritture: guardia per riga, valida per ogni strada. Chi non ha regole
-- esplicite sulla sicurezza (oggi: tutti) esce al primo controllo.
--   sicurezza_documenti    data_scadenza → .3 scadenze; il resto (insert,
--                          delete, file, titolo…) → .2 caricare documenti
--   sicurezza_fascicolo    data_scadenza, termine, applicabile_dal/_al → .3;
--                          il resto (insert, delete, file, stato, verifica) → .2
--   verbali_sicurezza      → .2 caricare documenti
--   adempimenti_sicurezza  → .3 gestire scadenze
--   pos_documents          → .4 gestire POS/PSC
--   duvri_documents        → .4 gestire POS/PSC
-- Censimento del 08/12/2026 (produzione): scrivono su queste tabelle
-- pos_apri_revisione e pos_completa_emissione (invoker), gli strumenti di
-- Silvio che generano POS/DUVRI e aggiungono adempimenti (definer, per conto
-- dell'utente: la guardia vale anche lì) e la consegna POS sul fascicolo.
-- Le scritture fatte dai trigger di altre tabelle (profondità >1) passano.
--
-- Letture: regola restrittiva «consultare» (.1) sulle sei tabelle.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_sicurezza_cantiere_assert(_company uuid,_action text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL OR private.authorization_target_is_administrator(_company,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor;
 IF coalesce(policy->_action->>'decision','inherit')='inherit'
  AND coalesce(policy->'can_view_sicurezza_cantiere.1'->>'decision','inherit')<>'deny' THEN RETURN;END IF;
 IF NOT private.authorization_sicurezza_cantiere_allowed(private.authorization_sicurezza_cantiere_context(actor,_company),_company,_action) THEN
  RAISE EXCEPTION 'Questa operazione sulla sicurezza di cantiere non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sicurezza_cantiere_assert(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_sicurezza_cantiere_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE prima jsonb;dopo jsonb;azienda uuid;scadenze text[];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 azienda:=CASE WHEN TG_OP='DELETE' THEN OLD.company_id ELSE NEW.company_id END;
 IF TG_TABLE_NAME IN('pos_documents','duvri_documents') THEN
  PERFORM private.authorization_sicurezza_cantiere_assert(azienda,'can_view_sicurezza_cantiere.4');
 ELSIF TG_TABLE_NAME='adempimenti_sicurezza' THEN
  PERFORM private.authorization_sicurezza_cantiere_assert(azienda,'can_view_sicurezza_cantiere.3');
 ELSIF TG_TABLE_NAME='verbali_sicurezza' OR TG_OP<>'UPDATE' THEN
  PERFORM private.authorization_sicurezza_cantiere_assert(azienda,'can_view_sicurezza_cantiere.2');
 ELSE
  scadenze:=CASE WHEN TG_TABLE_NAME='sicurezza_fascicolo'
   THEN ARRAY['data_scadenza','termine','applicabile_dal','applicabile_al'] ELSE ARRAY['data_scadenza'] END;
  prima:=to_jsonb(OLD)-'updated_at';dopo:=to_jsonb(NEW)-'updated_at';
  IF EXISTS(SELECT 1 FROM unnest(scadenze)k WHERE prima->k IS DISTINCT FROM dopo->k) THEN
   PERFORM private.authorization_sicurezza_cantiere_assert(azienda,'can_view_sicurezza_cantiere.3');END IF;
  IF (prima-scadenze) IS DISTINCT FROM (dopo-scadenze) THEN
   PERFORM private.authorization_sicurezza_cantiere_assert(azienda,'can_view_sicurezza_cantiere.2');END IF;
 END IF;
 -- Spostare una riga su un'altra azienda vale anche per quella.
 IF TG_OP='UPDATE' AND NEW.company_id IS DISTINCT FROM OLD.company_id THEN
  PERFORM private.authorization_sicurezza_cantiere_assert(OLD.company_id,
   CASE WHEN TG_TABLE_NAME IN('pos_documents','duvri_documents') THEN 'can_view_sicurezza_cantiere.4'
        WHEN TG_TABLE_NAME='adempimenti_sicurezza' THEN 'can_view_sicurezza_cantiere.3'
        ELSE 'can_view_sicurezza_cantiere.2' END);
 END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sicurezza_cantiere_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_sicurezza_cantiere_read_allowed(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF _context IS NULL OR _company IS NULL
  OR coalesce(_context->'companies'->_company::text->'policy'->'can_view_sicurezza_cantiere.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 RETURN private.authorization_sicurezza_cantiere_allowed(_context,_company,'can_view_sicurezza_cantiere.1');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_sicurezza_cantiere_read_allowed(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sicurezza_cantiere_read_allowed(jsonb,uuid) TO authenticated,service_role;

DO $agganci$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['sicurezza_documenti','sicurezza_fascicolo','verbali_sicurezza','adempimenti_sicurezza','pos_documents','duvri_documents'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN RAISE EXCEPTION 'Sicurezza Cantiere: tabella % assente',t USING ERRCODE='55000';END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_sicurezza_cantiere ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_authorization_sicurezza_cantiere BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_sicurezza_cantiere_guard()',t);
  EXECUTE format('DROP POLICY IF EXISTS authorization_sicurezza_cantiere_read ON public.%I',t);
  EXECUTE format('CREATE POLICY authorization_sicurezza_cantiere_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING((SELECT public.authorization_sicurezza_cantiere_read_context()) IS NULL
    OR public.authorization_sicurezza_cantiere_read_allowed((SELECT public.authorization_sicurezza_cantiere_read_context()),company_id))',t);
 END LOOP;
END $agganci$;
COMMIT;
