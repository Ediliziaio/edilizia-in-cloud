-- Render AI: tre azioni.
--
-- Fonte nativa: can_view_render_ai, che resta il tetto.
--   .2 generare render: le edge function generate-*-render, planimetria-genera e
--      planimetria-motore chiedono a authorization_render_ai_negata prima di
--      addebitare il credito; una sessione creata dal browser è un inserimento → .2.
--   .3 gestire i propri risultati: modifica e cancellazione dal browser delle
--      sessioni di render e della galleria.
--   .1 consultare negata ferma .2 e .3. Le letture non cambiano: i render finiscono
--      nei preventivi e nei PDF; la consultazione la toglie l'interfaccia.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_render_ai_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_render_ai_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_render_ai_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_view_render_ai.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_view_render_ai.%' AND grant_check IS NOT NULL)<>3 THEN
  RAISE EXCEPTION 'Render AI: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle sue 3 azioni.
CREATE FUNCTION private.authorization_render_ai_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,3)g
  WHERE coalesce(s.action_permissions->'actions'->('can_view_render_ai.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_render_ai_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_render_ai_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT (coalesce(_policy->'can_view_render_ai.1'->>'decision','')='deny')
  OR coalesce(_policy->('can_view_render_ai.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_render_ai_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_render_ai_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_render_ai_denied(private.authorization_render_ai_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione sui render non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_render_ai_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

-- Per le edge function dei render e delle planimetrie (service role): l'utente e
-- l'azienda li hanno già verificati loro (token e canAccessCompany).
CREATE FUNCTION public.authorization_render_ai_negata(_user uuid,_company uuid,_action int)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _company IS NOT NULL AND private.authorization_render_ai_denied(private.authorization_render_ai_policy(_user,_company),_action); $fn$;
REVOKE ALL ON FUNCTION public.authorization_render_ai_negata(uuid,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_render_ai_negata(uuid,uuid,int) TO service_role;

CREATE FUNCTION private.authorization_render_ai_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 PERFORM private.authorization_render_ai_assert(coalesce(NEW.company_id,OLD.company_id),CASE WHEN TG_OP='INSERT' THEN 2 ELSE 3 END);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_render_ai_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Solo le scritture del browser: le edge function (service role) e le funzioni
-- del database lavorano per conto di chi ha già superato il controllo.
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_bagno_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_bagno_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_facciata_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_facciata_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_pavimento_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_pavimento_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_pergole_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_pergole_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_persiane_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_persiane_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_piscine_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_piscine_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_stanza_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_stanza_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_technical_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_technical_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_tetto_sessions;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_tetto_sessions
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
DROP TRIGGER IF EXISTS zz_authorization_render_ai ON public.render_gallery;
CREATE TRIGGER zz_authorization_render_ai BEFORE INSERT OR UPDATE OR DELETE ON public.render_gallery
 FOR EACH ROW WHEN (current_user='authenticated') EXECUTE FUNCTION private.authorization_render_ai_guard();
COMMIT;
