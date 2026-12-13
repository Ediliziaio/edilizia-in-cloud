-- Impostazioni → Personalizzazione: sei azioni, ognuna da sé.
--
-- Fonte nativa: can_edit_settings_customization (le sequenze: lo staff email),
-- che resta il tetto. Il «nega» ferma le scritture:
--   marketing_tags          → .1 gestire tag (anche quelli creati al volo da un contatto)
--   marketing_custom_fields → .2 gestire campi personalizzati
--   lead_forms              → .3 gestire form
--   sequenze                → .4 gestire sequenze
--   .5 calendari CRM: marketing_calendars sta già sotto il recinto commerciale
--      (commercial_resource_fence): qui solo l'interfaccia.
--   .6 personalizzazione AI: set_ai_action_permission è dell'amministratore, che
--      i «nega» non toccano: qui solo l'interfaccia.
-- Nessuna è una consultazione: le letture non cambiano.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_personalizzazione_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_personalizzazione_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_personalizzazione_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_settings_customization.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_settings_customization.%' AND grant_check IS NOT NULL)<>6 THEN
  RAISE EXCEPTION 'Personalizzazione: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 6 azioni.
CREATE FUNCTION private.authorization_personalizzazione_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,6)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_settings_customization.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_personalizzazione_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata.
CREATE FUNCTION private.authorization_personalizzazione_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$ SELECT coalesce(_policy->('can_view_settings_customization.'||_action)->>'decision','')='deny'; $fn$;
REVOKE ALL ON FUNCTION private.authorization_personalizzazione_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_personalizzazione_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_personalizzazione_denied(private.authorization_personalizzazione_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa personalizzazione non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_personalizzazione_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_personalizzazione_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE azione constant int:=CASE TG_TABLE_NAME WHEN 'marketing_tags' THEN 1 WHEN 'marketing_custom_fields' THEN 2
 WHEN 'lead_forms' THEN 3 WHEN 'sequenze' THEN 4 END;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP<>'INSERT' THEN PERFORM private.authorization_personalizzazione_assert(OLD.company_id,azione);END IF;
 IF TG_OP<>'DELETE' THEN PERFORM private.authorization_personalizzazione_assert(NEW.company_id,azione);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_personalizzazione_guard() FROM PUBLIC,anon,authenticated,service_role;

DROP TRIGGER IF EXISTS zz_authorization_personalizzazione ON public.marketing_tags;
CREATE TRIGGER zz_authorization_personalizzazione BEFORE INSERT OR UPDATE OR DELETE ON public.marketing_tags
 FOR EACH ROW EXECUTE FUNCTION private.authorization_personalizzazione_guard();
DROP TRIGGER IF EXISTS zz_authorization_personalizzazione ON public.marketing_custom_fields;
CREATE TRIGGER zz_authorization_personalizzazione BEFORE INSERT OR UPDATE OR DELETE ON public.marketing_custom_fields
 FOR EACH ROW EXECUTE FUNCTION private.authorization_personalizzazione_guard();
DROP TRIGGER IF EXISTS zz_authorization_personalizzazione ON public.lead_forms;
CREATE TRIGGER zz_authorization_personalizzazione BEFORE INSERT OR UPDATE OR DELETE ON public.lead_forms
 FOR EACH ROW EXECUTE FUNCTION private.authorization_personalizzazione_guard();
DROP TRIGGER IF EXISTS zz_authorization_personalizzazione ON public.sequenze;
CREATE TRIGGER zz_authorization_personalizzazione BEFORE INSERT OR UPDATE OR DELETE ON public.sequenze
 FOR EACH ROW EXECUTE FUNCTION private.authorization_personalizzazione_guard();
COMMIT;
