-- Manutenzione programmata: le cinque azioni sulle scritture e sulle letture.
--
-- Scritture: guardia per riga, valida per ogni strada. Chi non ha regole
-- esplicite sulla manutenzione (oggi: tutti) esce al primo controllo.
--   piani_manutenzione       insert → .2 creare; delete o attivo → .5 archiviare;
--                            scadenza, frequenza, tecnico → .4 programmare;
--                            il resto → .3 modificare. ultima_esecuzione segue
--                            l'esecuzione registrata.
--   esecuzioni_manutenzione  → .4 programmare (l'azienda arriva dal piano)
-- Censimento del 07/12/2026: nessun trigger e nessuna funzione definer scrive
-- su queste tabelle. manutenzione_registra_esecuzione (invoker) inserisce
-- l'esecuzione e sposta la scadenza: «programmare», tutte e due. In produzione
-- c'è un piano e nessuna esecuzione.
--
-- Letture: regola restrittiva «consultare» (.1) su piani ed esecuzioni.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_manutenzione_assert(_company uuid,_action text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL OR private.authorization_target_is_administrator(_company,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor;
 IF coalesce(policy->_action->>'decision','inherit')='inherit'
  AND coalesce(policy->'can_view_manutenzione.1'->>'decision','inherit')<>'deny' THEN RETURN;END IF;
 IF NOT private.authorization_manutenzione_allowed(private.authorization_manutenzione_context(actor,_company),_company,_action) THEN
  RAISE EXCEPTION 'Questa operazione sulla manutenzione non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_manutenzione_assert(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_manutenzione_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE prima jsonb;dopo jsonb;azienda uuid;
 seguono constant text[]:=ARRAY['ultima_esecuzione'];
 programma constant text[]:=ARRAY['prossima_scadenza','frequenza_tipo','frequenza_giorni','tecnico_preferito'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='piani_manutenzione' THEN
  IF TG_OP='INSERT' THEN PERFORM private.authorization_manutenzione_assert(NEW.company_id,'can_view_manutenzione.2');RETURN NEW;END IF;
  IF TG_OP='DELETE' THEN PERFORM private.authorization_manutenzione_assert(OLD.company_id,'can_view_manutenzione.5');RETURN OLD;END IF;
  prima:=to_jsonb(OLD)-seguono;dopo:=to_jsonb(NEW)-seguono;
  IF prima=dopo THEN RETURN NEW;END IF;
  IF prima->'attivo' IS DISTINCT FROM dopo->'attivo' THEN
   PERFORM private.authorization_manutenzione_assert(NEW.company_id,'can_view_manutenzione.5');
   prima:=prima-'attivo';dopo:=dopo-'attivo';END IF;
  IF EXISTS(SELECT 1 FROM unnest(programma)k WHERE prima->k IS DISTINCT FROM dopo->k) THEN
   PERFORM private.authorization_manutenzione_assert(NEW.company_id,'can_view_manutenzione.4');
   prima:=prima-programma;dopo:=dopo-programma;END IF;
  IF prima IS DISTINCT FROM dopo THEN PERFORM private.authorization_manutenzione_assert(NEW.company_id,'can_view_manutenzione.3');END IF;
  RETURN NEW;
 END IF;
 SELECT p.company_id INTO azienda FROM public.piani_manutenzione p WHERE p.id=coalesce(NEW.piano_id,OLD.piano_id);
 PERFORM private.authorization_manutenzione_assert(azienda,'can_view_manutenzione.4');
 IF TG_OP='UPDATE' AND NEW.piano_id IS DISTINCT FROM OLD.piano_id THEN
  SELECT p.company_id INTO azienda FROM public.piani_manutenzione p WHERE p.id=NEW.piano_id;
  PERFORM private.authorization_manutenzione_assert(azienda,'can_view_manutenzione.4');
 END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_manutenzione_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_manutenzione_read_allowed(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF _context IS NULL OR _company IS NULL
  OR coalesce(_context->'companies'->_company::text->'policy'->'can_view_manutenzione.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 RETURN private.authorization_manutenzione_allowed(_context,_company,'can_view_manutenzione.1');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_manutenzione_read_allowed(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_manutenzione_read_allowed(jsonb,uuid) TO authenticated,service_role;

-- L'azienda di un'esecuzione, per la regola di lettura: definer, perché chi
-- legge potrebbe non vedere il piano (e allora la riga resta comunque nascosta
-- dalla regola nativa, che passa dal piano).
CREATE FUNCTION public.authorization_manutenzione_piano_azienda(_piano uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT p.company_id FROM public.piani_manutenzione p WHERE p.id=_piano
 AND EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.company_id=p.company_id AND s.user_id=private.authorization_request_actor()) $fn$;
REVOKE ALL ON FUNCTION public.authorization_manutenzione_piano_azienda(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_manutenzione_piano_azienda(uuid) TO authenticated,service_role;

DO $agganci$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['piani_manutenzione','esecuzioni_manutenzione'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN RAISE EXCEPTION 'Manutenzione: tabella % assente',t USING ERRCODE='55000';END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_manutenzione ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_authorization_manutenzione BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_manutenzione_guard()',t);
  EXECUTE format('DROP POLICY IF EXISTS authorization_manutenzione_read ON public.%I',t);
 END LOOP;
 CREATE POLICY authorization_manutenzione_read ON public.piani_manutenzione AS RESTRICTIVE FOR SELECT TO authenticated
  USING((SELECT public.authorization_manutenzione_read_context()) IS NULL
   OR public.authorization_manutenzione_read_allowed((SELECT public.authorization_manutenzione_read_context()),company_id));
 CREATE POLICY authorization_manutenzione_read ON public.esecuzioni_manutenzione AS RESTRICTIVE FOR SELECT TO authenticated
  USING((SELECT public.authorization_manutenzione_read_context()) IS NULL
   OR public.authorization_manutenzione_read_allowed((SELECT public.authorization_manutenzione_read_context()),public.authorization_manutenzione_piano_azienda(piano_id)));
END $agganci$;
COMMIT;
