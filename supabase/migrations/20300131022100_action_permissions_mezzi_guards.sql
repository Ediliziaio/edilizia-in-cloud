-- Mezzi e attrezzature: le sei azioni sulle scritture e sulle letture.
--
-- Scritture: una guardia per riga sulle tabelle dell'anagrafica, che vale per
-- ogni strada (pagina, RPC definer della fabbrica, funzioni dirette). Chi non
-- ha regole esplicite sui mezzi (oggi: tutti) esce al primo controllo.
--   mezzi                insert → .2 creare; delete o deleted_at → .6 archiviare;
--                        assegnatario, commessa, mezzo portante → .4 assegnare;
--                        dati dell'anagrafica → .3 modificare.
--                        Contatore e stato cambiano dal campo (letture del
--                        contatore, scansioni, segnalazioni, officina) e non
--                        sono «modificare il mezzo».
--   mezzi_assegnazioni, mezzi_allocazioni → .4 assegnare
--   mezzi_manutenzioni   → .5 registrare manutenzione
--   mezzi_documenti, mezzi_categorie, mezzi_inventari → .3 modificare
-- Foto, segnalazioni e scansioni restano alle regole native del campo.
-- Le conseguenze dentro altri trigger (storico delle assegnazioni, contatore
-- aggiornato dalle letture) seguono il comando che le ha causate.
--
-- Letture: regola restrittiva «consultare» (.1) sulle stesse tabelle; il
-- contesto si calcola una volta per query. Censimento del 07/12/2026: nessuna
-- regola di altre tabelle legge queste, e le due funzioni usate dalle regole
-- del campo (mezzo_in_carico_a_me, mezzo_appena_scansionato_da_me) sono definer.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_mezzi_assert(_company uuid,_action text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL OR private.authorization_target_is_administrator(_company,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor;
 IF coalesce(policy->_action->>'decision','inherit')='inherit'
  AND coalesce(policy->'can_view_mezzi.1'->>'decision','inherit')<>'deny' THEN RETURN;END IF;
 IF NOT private.authorization_mezzi_allowed(private.authorization_mezzi_context(actor,_company),_company,_action) THEN
  RAISE EXCEPTION 'Questa operazione sui mezzi non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_mezzi_assert(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_mezzi_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE prima jsonb;dopo jsonb;azione text;
 seguono constant text[]:=ARRAY['contatore','contatore_unita','contatore_aggiornato_il','stato','updated_at'];
 assegnazione constant text[]:=ARRAY['assegnato_hr_profilo_id','assegnato_order_id','su_mezzo_id'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='mezzi' THEN
  IF TG_OP='INSERT' THEN azione:='can_view_mezzi.2';
  ELSIF TG_OP='DELETE' THEN azione:='can_view_mezzi.6';
  ELSE
   prima:=to_jsonb(OLD)-seguono;dopo:=to_jsonb(NEW)-seguono;
   IF prima=dopo THEN RETURN NEW;END IF;
   IF prima->'deleted_at' IS DISTINCT FROM dopo->'deleted_at' THEN
    PERFORM private.authorization_mezzi_assert(NEW.company_id,'can_view_mezzi.6');
    prima:=prima-'deleted_at';dopo:=dopo-'deleted_at';END IF;
   IF EXISTS(SELECT 1 FROM unnest(assegnazione)k WHERE prima->k IS DISTINCT FROM dopo->k) THEN
    PERFORM private.authorization_mezzi_assert(NEW.company_id,'can_view_mezzi.4');
    prima:=prima-assegnazione;dopo:=dopo-assegnazione;END IF;
   IF prima IS DISTINCT FROM dopo THEN PERFORM private.authorization_mezzi_assert(NEW.company_id,'can_view_mezzi.3');END IF;
   RETURN NEW;
  END IF;
 ELSIF TG_TABLE_NAME IN('mezzi_assegnazioni','mezzi_allocazioni') THEN azione:='can_view_mezzi.4';
 ELSIF TG_TABLE_NAME='mezzi_manutenzioni' THEN azione:='can_view_mezzi.5';
 ELSE azione:='can_view_mezzi.3';
 END IF;
 PERFORM private.authorization_mezzi_assert(coalesce(NEW.company_id,OLD.company_id),azione);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_mezzi_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_mezzi_read_allowed(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF _context IS NULL OR _company IS NULL
  OR coalesce(_context->'companies'->_company::text->'policy'->'can_view_mezzi.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 RETURN private.authorization_mezzi_allowed(_context,_company,'can_view_mezzi.1');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_mezzi_read_allowed(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_mezzi_read_allowed(jsonb,uuid) TO authenticated,service_role;

DO $agganci$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['mezzi','mezzi_assegnazioni','mezzi_allocazioni','mezzi_manutenzioni','mezzi_documenti','mezzi_categorie','mezzi_inventari'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN RAISE EXCEPTION 'Mezzi: tabella % assente',t USING ERRCODE='55000';END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_mezzi ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_authorization_mezzi BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_mezzi_guard()',t);
  EXECUTE format('DROP POLICY IF EXISTS authorization_mezzi_read ON public.%I',t);
  EXECUTE format('CREATE POLICY authorization_mezzi_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING((SELECT public.authorization_mezzi_read_context()) IS NULL
    OR public.authorization_mezzi_read_allowed((SELECT public.authorization_mezzi_read_context()),company_id))',t);
 END LOOP;
END $agganci$;
COMMIT;
