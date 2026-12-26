-- Ticket assistenza: le cinque azioni sulle scritture e sulle letture.
--
-- Scritture: guardia per riga, valida per ogni strada (pagina, RPC definer
-- della fabbrica, funzioni dirette). Chi non ha regole esplicite sui ticket
-- (oggi: tutti, e sempre i clienti esterni del portale) esce al primo controllo.
--   tickets              insert → .2 aprire; status verso o da chiuso/risolto
--                        → .5 chiudere; assigned_to, squadra_id → .4 assegnare;
--                        il resto e la cancellazione → .3 modificare.
--                        last_message_at e updated_at seguono i messaggi.
--   ticket_messages, assistenza_articoli, assistenza_lavorazioni → .3
-- Le conseguenze dentro altri trigger (ultimo messaggio, programmazione che
-- scrive sul ticket, appuntamento sincronizzato) seguono il comando che le
-- ha causate.
--
-- Letture: regola restrittiva «consultare» (.1) su tickets, assistenza_articoli
-- e assistenza_lavorazioni. I messaggi si leggono già solo attraverso un ticket
-- visibile (EXISTS su tickets nella loro regola nativa), quindi seguono da sé.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_tickets_assert(_company uuid,_action text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE actor uuid:=private.authorization_request_actor();policy jsonb;
BEGIN
 IF actor IS NULL OR _company IS NULL OR private.authorization_target_is_administrator(_company,actor) THEN RETURN;END IF;
 SELECT s.action_permissions->'actions' INTO policy FROM public.staff_permissions s WHERE s.company_id=_company AND s.user_id=actor;
 IF coalesce(policy->_action->>'decision','inherit')='inherit'
  AND coalesce(policy->'can_view_tickets.1'->>'decision','inherit')<>'deny' THEN RETURN;END IF;
 IF NOT private.authorization_tickets_allowed(private.authorization_tickets_context(actor,_company),_company,_action) THEN
  RAISE EXCEPTION 'Questa operazione sui ticket non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_tickets_assert(uuid,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_tickets_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE prima jsonb;dopo jsonb;azienda uuid;
 seguono constant text[]:=ARRAY['last_message_at','updated_at'];
 assegnazione constant text[]:=ARRAY['assigned_to','squadra_id'];
 chiusi constant text[]:=ARRAY['chiuso','risolto'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='tickets' THEN
  IF TG_OP='INSERT' THEN PERFORM private.authorization_tickets_assert(NEW.company_id,'can_view_tickets.2');RETURN NEW;END IF;
  IF TG_OP='DELETE' THEN PERFORM private.authorization_tickets_assert(OLD.company_id,'can_view_tickets.3');RETURN OLD;END IF;
  prima:=to_jsonb(OLD)-seguono;dopo:=to_jsonb(NEW)-seguono;
  IF prima=dopo THEN RETURN NEW;END IF;
  IF prima->'status' IS DISTINCT FROM dopo->'status' AND (OLD.status::text=ANY(chiusi) OR NEW.status::text=ANY(chiusi)) THEN
   PERFORM private.authorization_tickets_assert(NEW.company_id,'can_view_tickets.5');
   prima:=prima-'status';dopo:=dopo-'status';END IF;
  IF EXISTS(SELECT 1 FROM unnest(assegnazione)k WHERE prima->k IS DISTINCT FROM dopo->k) THEN
   PERFORM private.authorization_tickets_assert(NEW.company_id,'can_view_tickets.4');
   prima:=prima-assegnazione;dopo:=dopo-assegnazione;END IF;
  IF prima IS DISTINCT FROM dopo THEN PERFORM private.authorization_tickets_assert(NEW.company_id,'can_view_tickets.3');END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='ticket_messages' THEN
  SELECT t.company_id INTO azienda FROM public.tickets t WHERE t.id=coalesce(NEW.ticket_id,OLD.ticket_id);
 ELSE azienda:=coalesce(NEW.company_id,OLD.company_id);END IF;
 PERFORM private.authorization_tickets_assert(azienda,'can_view_tickets.3');
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_tickets_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_tickets_read_allowed(_context jsonb,_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF _context IS NULL OR _company IS NULL
  OR coalesce(_context->'companies'->_company::text->'policy'->'can_view_tickets.1'->>'decision','inherit')='inherit' THEN RETURN true;END IF;
 RETURN private.authorization_tickets_allowed(_context,_company,'can_view_tickets.1');
END $fn$;
REVOKE ALL ON FUNCTION public.authorization_tickets_read_allowed(jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_tickets_read_allowed(jsonb,uuid) TO authenticated,service_role;

DO $agganci$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['tickets','ticket_messages','assistenza_articoli','assistenza_lavorazioni'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN RAISE EXCEPTION 'Ticket: tabella % assente',t USING ERRCODE='55000';END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_tickets ON public.%I',t);
  EXECUTE format('CREATE TRIGGER zz_authorization_tickets BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.authorization_tickets_guard()',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['tickets','assistenza_articoli','assistenza_lavorazioni'] LOOP
  EXECUTE format('DROP POLICY IF EXISTS authorization_tickets_read ON public.%I',t);
  EXECUTE format('CREATE POLICY authorization_tickets_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING((SELECT public.authorization_tickets_read_context()) IS NULL
    OR public.authorization_tickets_read_allowed((SELECT public.authorization_tickets_read_context()),company_id))',t);
 END LOOP;
END $agganci$;
COMMIT;
