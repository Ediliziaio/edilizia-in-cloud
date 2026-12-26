-- Interventi: le cinque azioni sulle scritture e sulle letture dei ticket di
-- tipo «intervento» o «emergenza». Le altre righe di tickets non sono toccate.
--
-- Scritture: guardia per riga, valida per ogni strada. Si somma a quella dei
-- ticket (zz_authorization_tickets): qui si controllano solo i campi propri
-- dell'intervento, il resto resta «modificare il ticket».
--   insert, data_intervento_prevista            → .2 programmare
--   assigned_to, squadra_id                      → .3 assegnare
--   status verso in_lavorazione,
--   data_intervento_effettiva                    → .4 eseguire
--   status verso o da chiuso/risolto             → .5 chiudere
-- Un ticket che diventa intervento (o smette di esserlo) è una programmazione.
-- Le conseguenze dentro altri trigger seguono il comando che le ha causate.
--
-- Letture: regola restrittiva «consultare» (.1) sulle sole righe intervento.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_interventi_assert(_company uuid,_action text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL OR private.authorization_target_is_administrator(_company,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor;
 IF coalesce(policy->_action->>'decision','inherit')='inherit'
  AND coalesce(policy->'can_view_interventi.1'->>'decision','inherit')<>'deny' THEN RETURN;END IF;
 IF NOT private.authorization_interventi_allowed(private.authorization_interventi_context(actor,_company),_company,_action) THEN
  RAISE EXCEPTION 'Questa operazione sugli interventi non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_interventi_assert(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_interventi_is(_tipo text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$ SELECT coalesce(_tipo,'')=ANY(ARRAY['intervento','emergenza']) $fn$;
REVOKE ALL ON FUNCTION private.authorization_interventi_is(text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_interventi_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE chiusi constant text[]:=ARRAY['chiuso','risolto'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='INSERT' THEN
  IF private.authorization_interventi_is(NEW.tipo) THEN PERFORM private.authorization_interventi_assert(NEW.company_id,'can_view_interventi.2');END IF;
  RETURN NEW;
 END IF;
 IF TG_OP='DELETE' THEN
  IF private.authorization_interventi_is(OLD.tipo) THEN PERFORM private.authorization_interventi_assert(OLD.company_id,'can_view_interventi.2');END IF;
  RETURN OLD;
 END IF;
 IF NOT private.authorization_interventi_is(OLD.tipo) AND NOT private.authorization_interventi_is(NEW.tipo) THEN RETURN NEW;END IF;
 IF private.authorization_interventi_is(OLD.tipo) IS DISTINCT FROM private.authorization_interventi_is(NEW.tipo)
  OR OLD.data_intervento_prevista IS DISTINCT FROM NEW.data_intervento_prevista THEN
  PERFORM private.authorization_interventi_assert(NEW.company_id,'can_view_interventi.2');END IF;
 IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to OR OLD.squadra_id IS DISTINCT FROM NEW.squadra_id THEN
  PERFORM private.authorization_interventi_assert(NEW.company_id,'can_view_interventi.3');END IF;
 IF OLD.status IS DISTINCT FROM NEW.status AND (OLD.status::text=ANY(chiusi) OR NEW.status::text=ANY(chiusi)) THEN
  PERFORM private.authorization_interventi_assert(NEW.company_id,'can_view_interventi.5');
 ELSIF (OLD.status IS DISTINCT FROM NEW.status AND NEW.status::text='in_lavorazione')
  OR OLD.data_intervento_effettiva IS DISTINCT FROM NEW.data_intervento_effettiva THEN
  PERFORM private.authorization_interventi_assert(NEW.company_id,'can_view_interventi.4');END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_interventi_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_interventi_read_allowed(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF _context IS NULL OR _company IS NULL
  OR coalesce(_context->'companies'->_company::text->'policy'->'can_view_interventi.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 RETURN private.authorization_interventi_allowed(_context,_company,'can_view_interventi.1');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_interventi_read_allowed(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_interventi_read_allowed(jsonb,uuid) TO authenticated,service_role;

DO $agganci$
BEGIN
 IF to_regclass('public.tickets') IS NULL THEN RAISE EXCEPTION 'Interventi: tabella tickets assente' USING ERRCODE='55000';END IF;
 IF (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='tickets'
     AND column_name=ANY(ARRAY['tipo','status','assigned_to','squadra_id','data_intervento_prevista','data_intervento_effettiva']))<>6 THEN
  RAISE EXCEPTION 'Interventi: colonne di tickets inattese' USING ERRCODE='55000';END IF;
 DROP TRIGGER IF EXISTS zz_authorization_interventi ON public.tickets;
 CREATE TRIGGER zz_authorization_interventi BEFORE INSERT OR UPDATE OR DELETE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION private.authorization_interventi_guard();
 DROP POLICY IF EXISTS authorization_interventi_read ON public.tickets;
 CREATE POLICY authorization_interventi_read ON public.tickets AS RESTRICTIVE FOR SELECT TO authenticated
  USING(coalesce(tipo,'')<>ALL(ARRAY['intervento','emergenza'])
   OR (SELECT public.authorization_interventi_read_context()) IS NULL
   OR public.authorization_interventi_read_allowed((SELECT public.authorization_interventi_read_context()),company_id));
END $agganci$;
COMMIT;
