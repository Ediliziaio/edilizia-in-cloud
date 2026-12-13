-- Personale → Portale formativo: cinque azioni, ognuna vale da sé.
--
-- Fonte nativa: can_manage_portal, che resta il tetto.
--   portal_courses: nuovo → .1 creare; titolo, descrizione, area, pubblico,
--     responsabile → .2 modificare; stato verso o da «pubblicato» → .3
--     pubblicare; cancellazione → .5 gestire il portale.
--   portal_course_modules, portal_course_assets (il contenuto) → .2.
--     upsert_portal_course riscrive moduli e materiali a ogni salvataggio:
--     dal builder anche la sola pubblicazione chiede «modificare».
--   portal_course_enrollments: assegnare, togliere, cambiare scadenza → .4;
--     l'avanzamento di chi segue il corso, e il corso cominciato da sé, restano liberi.
-- Contatori (iscritti, completamento) e published_at non contano come modifica.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_portale_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_portale_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_portale_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_manage_portal.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_manage_portal.%' AND grant_check IS NOT NULL)<>5 THEN
  RAISE EXCEPTION 'Portale formativo: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 5 azioni.
CREATE FUNCTION private.authorization_portale_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,5)g
  WHERE coalesce(s.action_permissions->'actions'->('can_manage_portal.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_portale_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata.
CREATE FUNCTION private.authorization_portale_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$ SELECT coalesce(_policy->('can_manage_portal.'||_action)->>'decision','')='deny'; $fn$;
REVOKE ALL ON FUNCTION private.authorization_portale_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_portale_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_portale_denied(private.authorization_portale_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sul portale formativo non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_portale_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_portale_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 azienda uuid:=coalesce(NEW.company_id,OLD.company_id);
 cambiate text[];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='portal_courses' THEN
  IF TG_OP='DELETE' THEN PERFORM private.authorization_portale_assert(azienda,5);RETURN OLD;END IF;
  IF TG_OP='INSERT' THEN
   -- upsert_portal_course salva con INSERT … ON CONFLICT: un corso che c'è già
   -- non è una creazione, lo controlla il trigger dell'UPDATE che segue.
   IF NOT EXISTS(SELECT 1 FROM public.portal_courses c WHERE c.company_id=NEW.company_id AND c.id=NEW.id) THEN
    PERFORM private.authorization_portale_assert(azienda,1);
    IF NEW.status='pubblicato' THEN PERFORM private.authorization_portale_assert(azienda,3);END IF;
   END IF;
   RETURN NEW;
  END IF;
  IF NEW.company_id IS DISTINCT FROM OLD.company_id THEN PERFORM private.authorization_portale_assert(OLD.company_id,5);END IF;
  IF NEW.status IS DISTINCT FROM OLD.status AND 'pubblicato' IN(NEW.status,OLD.status) THEN
   PERFORM private.authorization_portale_assert(azienda,3);END IF;
  cambiate:=ARRAY(SELECT k FROM jsonb_object_keys(to_jsonb(NEW))k
   WHERE to_jsonb(NEW)->k IS DISTINCT FROM to_jsonb(OLD)->k
   AND k NOT IN('updated_at','status','published_at','enrolled_count','completion_percent','company_id'));
  IF cardinality(cambiate)>0 OR (NEW.status IS DISTINCT FROM OLD.status AND 'pubblicato'<>ALL(ARRAY[NEW.status,OLD.status])) THEN
   PERFORM private.authorization_portale_assert(azienda,2);END IF;
  RETURN NEW;
 END IF;
 IF TG_TABLE_NAME='portal_course_enrollments' THEN
  -- L'avanzamento si salva con un upsert: un'iscrizione che c'è già la controlla
  -- il trigger dell'UPDATE; e chi comincia da sé un corso non sta assegnando.
  IF TG_OP='INSERT' AND (NEW.assigned_by IS NULL AND NEW.user_id=private.authorization_request_actor()
   OR EXISTS(SELECT 1 FROM public.portal_course_enrollments e
    WHERE e.company_id=NEW.company_id AND e.course_id=NEW.course_id AND e.user_id=NEW.user_id)) THEN
   RETURN NEW;END IF;
  IF TG_OP<>'UPDATE' OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.course_id IS DISTINCT FROM OLD.course_id
   OR NEW.due_at IS DISTINCT FROM OLD.due_at OR NEW.assigned_by IS DISTINCT FROM OLD.assigned_by OR NEW.company_id IS DISTINCT FROM OLD.company_id THEN
   PERFORM private.authorization_portale_assert(azienda,4);END IF;
  RETURN coalesce(NEW,OLD);
 END IF;
 -- moduli e materiali: il contenuto del corso
 PERFORM private.authorization_portale_assert(azienda,2);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_portale_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_portale ON public.portal_courses;
CREATE TRIGGER zz_authorization_portale BEFORE INSERT OR UPDATE OR DELETE ON public.portal_courses
 FOR EACH ROW EXECUTE FUNCTION private.authorization_portale_guard();
DROP TRIGGER IF EXISTS zz_authorization_portale ON public.portal_course_modules;
CREATE TRIGGER zz_authorization_portale BEFORE INSERT OR UPDATE OR DELETE ON public.portal_course_modules
 FOR EACH ROW EXECUTE FUNCTION private.authorization_portale_guard();
DROP TRIGGER IF EXISTS zz_authorization_portale ON public.portal_course_assets;
CREATE TRIGGER zz_authorization_portale BEFORE INSERT OR UPDATE OR DELETE ON public.portal_course_assets
 FOR EACH ROW EXECUTE FUNCTION private.authorization_portale_guard();
DROP TRIGGER IF EXISTS zz_authorization_portale ON public.portal_course_enrollments;
CREATE TRIGGER zz_authorization_portale BEFORE INSERT OR UPDATE OR DELETE ON public.portal_course_enrollments
 FOR EACH ROW EXECUTE FUNCTION private.authorization_portale_guard();
COMMIT;
