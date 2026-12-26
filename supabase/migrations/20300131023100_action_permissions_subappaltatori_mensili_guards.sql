-- Documenti mensili dei subappaltatori: le cinque azioni sulle scritture e
-- sulle letture.
--
-- Scritture su subappaltatori_documenti_mensili (guardia per riga, valida per
-- ogni strada; chi non ha regole esplicite esce al primo controllo):
--   insert                                   → .2 caricare
--   stato verso o da «verificato», verificato_da, verificato_il → .3 verificare
--   (gli altri stati, come «ricevuto» al caricamento del file, sono .2)
--   file_path/file_name su un file già caricato → .4 sostituire
--   (il primo file su una riga vuota è ancora .2 caricare)
--   il resto (termine, note, referente…)     → .2 caricare
-- La cancellazione non ha regola nativa (nessuno può cancellare): la guardia
-- la tratta come «sostituire», nel caso una regola nativa arrivi.
-- Censimento del 08/12/2026 (produzione): nessuna funzione scrive su questa
-- tabella; i trigger sub_mensili_guardia e sub_mensili_evento sono della
-- tabella stessa. Zero righe.
--
-- Letture: restrittiva «consultare» (.1) su documenti ed eventi; il registro
-- degli eventi (lo storico degli stati) pretende anche «consultare lo stato
-- degli adempimenti» (.5).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_sub_mensili_assert(_company uuid,_action text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL OR private.authorization_target_is_administrator(_company,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor;
 IF coalesce(policy->_action->>'decision','inherit')='inherit'
  AND coalesce(policy->'can_view_subappaltatori_amministrazione.1'->>'decision','inherit')<>'deny' THEN RETURN;END IF;
 IF NOT private.authorization_sub_mensili_allowed(private.authorization_sub_mensili_context(actor,_company),_company,_action) THEN
  RAISE EXCEPTION 'Questa operazione sui documenti mensili non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sub_mensili_assert(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_sub_mensili_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE prima jsonb;dopo jsonb;
 verifica constant text[]:=ARRAY['verificato_da','verificato_il'];
 file constant text[]:=ARRAY['file_path','file_name'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='INSERT' THEN PERFORM private.authorization_sub_mensili_assert(NEW.company_id,'can_view_subappaltatori_amministrazione.2');RETURN NEW;END IF;
 IF TG_OP='DELETE' THEN PERFORM private.authorization_sub_mensili_assert(OLD.company_id,'can_view_subappaltatori_amministrazione.4');RETURN OLD;END IF;
 prima:=to_jsonb(OLD)-'updated_at';dopo:=to_jsonb(NEW)-'updated_at';
 IF EXISTS(SELECT 1 FROM unnest(verifica)k WHERE prima->k IS DISTINCT FROM dopo->k) THEN
  PERFORM private.authorization_sub_mensili_assert(NEW.company_id,'can_view_subappaltatori_amministrazione.3');END IF;
 IF NEW.stato IS DISTINCT FROM OLD.stato THEN
  PERFORM private.authorization_sub_mensili_assert(NEW.company_id,
   CASE WHEN 'verificato' IN(NEW.stato,OLD.stato) THEN 'can_view_subappaltatori_amministrazione.3' ELSE 'can_view_subappaltatori_amministrazione.2' END);END IF;
 prima:=prima-'stato';dopo:=dopo-'stato';
 IF EXISTS(SELECT 1 FROM unnest(file)k WHERE prima->k IS DISTINCT FROM dopo->k) THEN
  PERFORM private.authorization_sub_mensili_assert(NEW.company_id,
   CASE WHEN nullif(OLD.file_path,'') IS NULL THEN 'can_view_subappaltatori_amministrazione.2' ELSE 'can_view_subappaltatori_amministrazione.4' END);END IF;
 IF (prima-verifica-file) IS DISTINCT FROM (dopo-verifica-file) THEN
  PERFORM private.authorization_sub_mensili_assert(NEW.company_id,'can_view_subappaltatori_amministrazione.2');
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN
   PERFORM private.authorization_sub_mensili_assert(OLD.company_id,'can_view_subappaltatori_amministrazione.2');END IF;
 END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_sub_mensili_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_sub_mensili_read_allowed(_context jsonb,_company uuid,_storico boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE policy jsonb:=_context->'companies'->_company::text->'policy';
BEGIN
 IF _context IS NULL OR _company IS NULL OR policy IS NULL THEN RETURN true;END IF;
 IF coalesce(policy->'can_view_subappaltatori_amministrazione.1'->>'decision','inherit')<>'inherit'
  AND NOT private.authorization_sub_mensili_allowed(_context,_company,'can_view_subappaltatori_amministrazione.1') THEN RETURN false;END IF;
 IF _storico AND (coalesce(policy->'can_view_subappaltatori_amministrazione.1'->>'decision','inherit')='deny'
  OR coalesce(policy->'can_view_subappaltatori_amministrazione.5'->>'decision','inherit')<>'inherit'
  AND NOT private.authorization_sub_mensili_allowed(_context,_company,'can_view_subappaltatori_amministrazione.5')) THEN RETURN false;END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_sub_mensili_read_allowed(jsonb,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_sub_mensili_read_allowed(jsonb,uuid,boolean) TO authenticated,service_role;

DO $agganci$
BEGIN
 IF to_regclass('public.subappaltatori_documenti_mensili') IS NULL OR to_regclass('public.subappaltatori_mensili_eventi') IS NULL THEN
  RAISE EXCEPTION 'Documenti mensili: tabelle assenti' USING ERRCODE='55000';END IF;
 DROP TRIGGER IF EXISTS zz_authorization_sub_mensili ON public.subappaltatori_documenti_mensili;
 CREATE TRIGGER zz_authorization_sub_mensili BEFORE INSERT OR UPDATE OR DELETE ON public.subappaltatori_documenti_mensili
  FOR EACH ROW EXECUTE FUNCTION private.authorization_sub_mensili_guard();
 DROP POLICY IF EXISTS authorization_sub_mensili_read ON public.subappaltatori_documenti_mensili;
 CREATE POLICY authorization_sub_mensili_read ON public.subappaltatori_documenti_mensili AS RESTRICTIVE FOR SELECT TO authenticated
  USING((SELECT public.authorization_sub_mensili_read_context()) IS NULL
   OR public.authorization_sub_mensili_read_allowed((SELECT public.authorization_sub_mensili_read_context()),company_id));
 DROP POLICY IF EXISTS authorization_sub_mensili_read ON public.subappaltatori_mensili_eventi;
 CREATE POLICY authorization_sub_mensili_read ON public.subappaltatori_mensili_eventi AS RESTRICTIVE FOR SELECT TO authenticated
  USING((SELECT public.authorization_sub_mensili_read_context()) IS NULL
   OR public.authorization_sub_mensili_read_allowed((SELECT public.authorization_sub_mensili_read_context()),company_id,true));
END $agganci$;
COMMIT;
