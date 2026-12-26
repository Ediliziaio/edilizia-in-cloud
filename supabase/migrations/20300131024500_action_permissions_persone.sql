-- Impostazioni → Persone: tre azioni.
--
-- Fonte nativa: can_view/can_edit_settings_people (e, per le squadre, l'essere
-- amministratore), che restano il tetto.
--   teams, team_members (scritture)                         → .2 gestire team
--     il solo round_robin_index (il turno dei lead) non è una gestione: esente.
--   user_notification_preferences di un ALTRO utente:
--     scritture → .3 gestire notifiche dei colleghi; lettura → .1 consultare.
--   Le proprie preferenze restano sempre a ognuno.
-- La consultazione negata ferma anche le altre due. Le squadre restano leggibili:
-- servono ad assegnare lead e attività, che hanno i loro permessi.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_persone_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_persone_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_persone_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_settings_people.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_people.%' AND grant_check IS NOT NULL)<>3 THEN
  RAISE EXCEPTION 'Persone: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 3 azioni.
CREATE FUNCTION private.authorization_persone_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,3)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_settings_people.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_persone_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_persone_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_view_settings_people.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_view_settings_people.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_persone_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_persone_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_persone_denied(private.authorization_persone_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sulle persone non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_persone_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_persone_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE attore constant uuid:=private.authorization_request_actor();
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='user_notification_preferences' THEN
  -- Le proprie preferenze sono di ognuno.
  IF TG_OP<>'INSERT' AND OLD.user_id IS DISTINCT FROM attore THEN PERFORM private.authorization_persone_assert(OLD.company_id,3);END IF;
  IF TG_OP<>'DELETE' AND NEW.user_id IS DISTINCT FROM attore THEN PERFORM private.authorization_persone_assert(NEW.company_id,3);END IF;
  RETURN coalesce(NEW,OLD);
 END IF;
 IF TG_TABLE_NAME='teams' AND TG_OP='UPDATE'
  AND (to_jsonb(NEW)-'round_robin_index'-'updated_at')=(to_jsonb(OLD)-'round_robin_index'-'updated_at') THEN RETURN NEW;END IF;
 IF TG_OP<>'INSERT' THEN PERFORM private.authorization_persone_assert(OLD.company_id,2);END IF;
 IF TG_OP<>'DELETE' THEN PERFORM private.authorization_persone_assert(NEW.company_id,2);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_persone_guard() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.authorization_persone_read_allowed(_company uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_persone_denied(private.authorization_persone_policy(private.authorization_request_actor(),_company),1); $fn$;
REVOKE ALL ON FUNCTION public.authorization_persone_read_allowed(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_persone_read_allowed(uuid) TO authenticated,service_role;

CREATE FUNCTION public.authorization_persone_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_persone_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_persone_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_persone_has_rules() TO authenticated,service_role;

DROP POLICY IF EXISTS authorization_persone_read ON public.user_notification_preferences;
CREATE POLICY authorization_persone_read ON public.user_notification_preferences AS RESTRICTIVE FOR SELECT TO authenticated
 USING(user_id=(SELECT auth.uid()) OR NOT (SELECT public.authorization_persone_has_rules())
  OR public.authorization_persone_read_allowed(company_id));
DROP TRIGGER IF EXISTS zz_authorization_persone ON public.teams;
CREATE TRIGGER zz_authorization_persone BEFORE INSERT OR UPDATE OR DELETE ON public.teams
 FOR EACH ROW EXECUTE FUNCTION private.authorization_persone_guard();
DROP TRIGGER IF EXISTS zz_authorization_persone ON public.team_members;
CREATE TRIGGER zz_authorization_persone BEFORE INSERT OR UPDATE OR DELETE ON public.team_members
 FOR EACH ROW EXECUTE FUNCTION private.authorization_persone_guard();
DROP TRIGGER IF EXISTS zz_authorization_persone ON public.user_notification_preferences;
CREATE TRIGGER zz_authorization_persone BEFORE INSERT OR UPDATE OR DELETE ON public.user_notification_preferences
 FOR EACH ROW EXECUTE FUNCTION private.authorization_persone_guard();
COMMIT;
